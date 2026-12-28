import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus,
  Inject, Injectable, NotFoundException,
} from '@nestjs/common';
import { Prisma, TripRecordKind } from '@prisma/client';
import { createHash, randomInt, randomUUID } from 'crypto';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../../common/redis/redis.module';
import { PrismaService } from '../../prisma/prisma.service';
import { Actor, allowed, Data, invalid, MAX_MEMBERS } from './trip.rules';
import { AcceptInviteDto, ChangeDto, ChangesDto, CreateTripDto, FindInviteDto } from './trips.dto';

type Tx = Prisma.TransactionClient;

export interface Rejected {
  id: string;
  reason: string;
}

// No 0/O or 1/I/L: the code is read out and typed by hand.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;
const INVITE_DAYS = 7;
const MAX_WRONG_CODES = 10;

const hash = (code: string) =>
  createHash('sha256').update(code.toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex');

/** Only what the app shares; files stay on the phone that took them. */
function cleaned(data: Data): Data {
  const { photoFile: _photo, coverFile: _cover, ...rest } = data;
  return rest;
}

@Injectable()
export class TripsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  /** Uploads a trip made on a phone. Sending it again changes nothing. */
  async create(userId: string, dto: CreateTripDto) {
    const existing = await this.prisma.trip.findUnique({ where: { id: dto.id } });
    if (existing) {
      await this.actor(this.prisma, userId, dto.id);
      return { id: dto.id, seq: existing.seq, rejected: [] as Rejected[] };
    }
    const trip = dto.changes.find((change) => change.kind === 'TRIP' && change.id === dto.id);
    const members = dto.changes.filter((change) => change.kind === 'MEMBER' && !change.deleted);
    if (!trip || invalid('TRIP', trip.data, new Set())) throw new BadRequestException({ code: 'TRIP_INVALID' });
    if (!members.some((member) => member.id === dto.selfMemberId))
      throw new BadRequestException({ code: 'SELF_MEMBER_MISSING' });

    return this.prisma.$transaction(async (tx) => {
      await tx.trip.create({
        data: {
          id: dto.id,
          name: trip.data.name as string,
          startDate: trip.data.startDate as string,
          endDate: trip.data.endDate as string,
          currency: trip.data.currency as string,
          place: typeof trip.data.place === 'string' ? trip.data.place : null,
        },
      });
      // The uploader is the leader first, so the rest passes the permission check.
      const self = members.find((member) => member.id === dto.selfMemberId)!;
      await tx.tripMember.create({
        data: {
          id: self.id, tripId: dto.id, userId, isLeader: true, joinedAt: new Date(), seq: 1,
          name: String(self.data.name).slice(0, 60), order: Number(self.data.order) || 0,
        },
      });
      const rest = dto.changes.filter((change) => change !== trip && change !== self);
      return this.apply(tx, dto.id, { userId, memberId: self.id, isLeader: true }, rest);
    });
  }

  async list(userId: string) {
    const mine = await this.prisma.tripMember.findMany({
      where: { userId, deletedAt: null, trip: { deletedAt: null } },
      include: { trip: true },
    });
    return mine.map(({ trip, id, isLeader }) => ({
      id: trip.id, name: trip.name, startDate: trip.startDate, endDate: trip.endDate,
      currency: trip.currency, place: trip.place, seq: trip.seq, memberId: id, isLeader,
    }));
  }

  async changes(userId: string, tripId: string, since = 0) {
    await this.actor(this.prisma, userId, tripId);
    const trip = await this.prisma.trip.findUniqueOrThrow({ where: { id: tripId } });
    const [members, records] = await Promise.all([
      this.prisma.tripMember.findMany({ where: { tripId, seq: { gt: since } } }),
      this.prisma.tripRecord.findMany({ where: { tripId, seq: { gt: since } }, orderBy: { seq: 'asc' } }),
    ]);
    return {
      seq: trip.seq,
      trip: {
        id: trip.id, name: trip.name, startDate: trip.startDate, endDate: trip.endDate,
        currency: trip.currency, place: trip.place,
      },
      members: members.map((m) => ({
        id: m.id, name: m.name, order: m.order, isLeader: m.isLeader,
        hasAccount: m.userId !== null, isMe: m.userId === userId, deleted: m.deletedAt !== null,
      })),
      records: records.map((r) => ({
        id: r.id, kind: r.kind, data: r.data, mine: r.createdBy === userId, deleted: r.deletedAt !== null,
      })),
    };
  }

  async push(userId: string, tripId: string, dto: ChangesDto) {
    return this.prisma.$transaction(async (tx) => {
      const actor = await this.actor(tx, userId, tripId);
      return this.apply(tx, tripId, actor, dto.changes);
    });
  }

  private async apply(tx: Tx, tripId: string, actor: Actor, changes: ChangeDto[]) {
    // Taking the next seq first locks the trip row, so two phones are applied one after the other.
    const { seq } = await tx.trip.update({ where: { id: tripId }, data: { seq: { increment: 1 } } });
    const rejected: Rejected[] = [];
    const all = await tx.tripMember.findMany({ where: { tripId } });
    const known = new Set(all.map((member) => member.id));
    let active = all.filter((member) => !member.deletedAt).length;
    // Members first: expenses of the same batch may name them.
    const ordered = [...changes].sort((a, b) => Number(b.kind === 'MEMBER') - Number(a.kind === 'MEMBER'));

    for (const change of ordered) {
      const { id, kind, deleted = false, restore = false } = change;
      const data = cleaned(change.data);
      const refuse = (reason: string) => rejected.push({ id, reason });
      const problem = deleted ? null : invalid(kind, data, known);
      if (problem) { refuse(problem); continue; }

      if (kind === 'TRIP') {
        if (id !== tripId || deleted) { refuse('TRIP_ID'); continue; }
        if (!actor.isLeader) { refuse('FORBIDDEN'); continue; }
        await tx.trip.update({
          where: { id: tripId },
          data: {
            name: data.name as string, startDate: data.startDate as string, endDate: data.endDate as string,
            currency: data.currency as string, place: typeof data.place === 'string' ? data.place : null,
          },
        });
        continue;
      }

      if (kind === 'MEMBER') {
        const found = await tx.tripMember.findUnique({ where: { id } });
        if (found && found.tripId !== tripId) { refuse('ID_TAKEN'); continue; }
        if (!allowed(actor, kind, data, null, deleted)) { refuse('FORBIDDEN'); continue; }
        // A person with an account leaves through the members endpoint, not by a sync.
        if (deleted) {
          if (found && !found.userId) await tx.tripMember.update({ where: { id }, data: { deletedAt: new Date(), seq } });
          else if (found) refuse('HAS_ACCOUNT');
          continue;
        }
        const fields = { name: (data.name as string).trim(), order: data.order as number, seq };
        if (found) {
          await tx.tripMember.update({ where: { id }, data: fields });
        } else {
          if (active >= MAX_MEMBERS) { refuse('MEMBER_LIMIT'); continue; }
          await tx.tripMember.create({ data: { id, tripId, ...fields } });
          known.add(id);
          active += 1;
        }
        continue;
      }

      const existing = await tx.tripRecord.findUnique({ where: { id } });
      if (existing && (existing.tripId !== tripId || existing.kind !== kind)) { refuse('ID_TAKEN'); continue; }
      const rule = kind === 'PAYMENT' && deleted && existing ? (existing.data as Data) : data;
      if (!allowed(actor, kind, rule, existing, deleted)) { refuse('FORBIDDEN'); continue; }
      if (existing?.deletedAt && !deleted) {
        if (!restore || !(actor.isLeader || existing.createdBy === actor.userId)) { refuse('DELETED'); continue; }
      }
      const json = data as Prisma.InputJsonValue;
      const same = existing && (deleted ? existing.deletedAt !== null
        : existing.deletedAt === null && stable(existing.data) === stable(data));
      if (same) continue;
      if (!existing) {
        if (deleted) continue;
        await tx.tripRecord.create({
          data: { id, tripId, kind: kind as TripRecordKind, data: json, createdBy: actor.userId, seq },
        });
      } else {
        await tx.tripRecord.update({
          where: { id },
          data: deleted ? { deletedAt: new Date(), seq } : { data: json, deletedAt: null, seq },
        });
      }
      if (kind === 'EXPENSE') {
        await tx.tripHistory.create({
          data: {
            tripId, recordId: id, userId: actor.userId,
            before: (existing?.data ?? Prisma.JsonNull) as Prisma.InputJsonValue,
            after: (deleted ? { deleted: true } : data) as Prisma.InputJsonValue,
          },
        });
      }
    }
    return { id: tripId, seq, rejected };
  }

  async history(userId: string, tripId: string) {
    await this.actor(this.prisma, userId, tripId);
    return this.prisma.tripHistory.findMany({ where: { tripId }, orderBy: { at: 'desc' }, take: 200 });
  }

  async remove(userId: string, tripId: string) {
    await this.leader(userId, tripId);
    await this.prisma.trip.update({ where: { id: tripId }, data: { deletedAt: new Date() } });
  }

  /** The leader removes someone, or a person leaves. The name and its expenses stay. */
  async removeMember(userId: string, tripId: string, memberId: string) {
    await this.prisma.$transaction(async (tx) => {
      const actor = await this.actor(tx, userId, tripId);
      const target = await tx.tripMember.findFirst({ where: { id: memberId, tripId, deletedAt: null } });
      if (!target) throw new NotFoundException();
      if (!actor.isLeader && target.userId !== userId) throw new ForbiddenException();
      const { seq } = await tx.trip.update({ where: { id: tripId }, data: { seq: { increment: 1 } } });
      await tx.tripMember.update({
        where: { id: memberId },
        data: { userId: null, isLeader: false, joinedAt: null, seq },
      });
      if (!target.isLeader) return;
      const next = await tx.tripMember.findFirst({
        where: { tripId, userId: { not: null }, deletedAt: null },
        orderBy: { joinedAt: 'asc' },
      });
      if (next) await tx.tripMember.update({ where: { id: next.id }, data: { isLeader: true, seq } });
      else await tx.trip.update({ where: { id: tripId }, data: { deletedAt: new Date() } });
    });
  }

  // ─── Invitations ──────────────────────────────────────────────

  /**
   * A code anyone can type, or an invitation for one email. The email reply never
   * says whether an account exists, so addresses cannot be probed.
   */
  async invite(userId: string, tripId: string, email?: string) {
    await this.leader(userId, tripId);
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    if (email) {
      const address = email.trim().toLowerCase();
      await this.prisma.tripInvite.updateMany({
        where: { tripId, email: address, revokedAt: null, acceptedAt: null }, data: { revokedAt: new Date() },
      });
      await this.prisma.tripInvite.create({ data: { tripId, email: address, createdBy: userId, expiresAt } });
      return { code: null, expiresAt };
    }
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    // One code at a time: a new one closes the old.
    await this.prisma.tripInvite.updateMany({
      where: { tripId, codeHash: { not: null }, revokedAt: null }, data: { revokedAt: new Date() },
    });
    await this.prisma.tripInvite.create({ data: { tripId, codeHash: hash(code), createdBy: userId, expiresAt } });
    return { code, expiresAt };
  }

  async invites(userId: string, tripId: string) {
    await this.leader(userId, tripId);
    const open = await this.prisma.tripInvite.findMany({
      where: { tripId, revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() } },
    });
    return open.map((i) => ({ id: i.id, email: i.email, hasCode: i.codeHash !== null, expiresAt: i.expiresAt }));
  }

  async revoke(userId: string, tripId: string, inviteId: string) {
    await this.leader(userId, tripId);
    await this.prisma.tripInvite.updateMany({ where: { id: inviteId, tripId }, data: { revokedAt: new Date() } });
  }

  /** Invitations sent to my email. */
  async mine(userId: string) {
    const email = await this.email(userId);
    const open = await this.prisma.tripInvite.findMany({
      where: { email, revokedAt: null, acceptedAt: null, expiresAt: { gt: new Date() }, trip: { deletedAt: null } },
      include: { trip: true },
    });
    return open.map((i) => ({ id: i.id, tripName: i.trip.name, startDate: i.trip.startDate, endDate: i.trip.endDate }));
  }

  async decline(userId: string, inviteId: string) {
    const email = await this.email(userId);
    await this.prisma.tripInvite.updateMany({ where: { id: inviteId, email }, data: { revokedAt: new Date() } });
  }

  async preview(userId: string, dto: FindInviteDto) {
    const invite = await this.find(userId, dto);
    const members = await this.prisma.tripMember.findMany({
      where: { tripId: invite.tripId, deletedAt: null }, orderBy: { order: 'asc' },
    });
    return {
      tripId: invite.tripId, tripName: invite.trip.name,
      startDate: invite.trip.startDate, endDate: invite.trip.endDate,
      alreadyMember: members.some((m) => m.userId === userId),
      members: members.map((m) => ({ id: m.id, name: m.name, taken: m.userId !== null })),
    };
  }

  async accept(userId: string, dto: AcceptInviteDto) {
    const invite = await this.find(userId, dto);
    const tripId = invite.tripId;
    return this.prisma.$transaction(async (tx) => {
      const { seq } = await tx.trip.update({ where: { id: tripId }, data: { seq: { increment: 1 } } });
      const already = await tx.tripMember.findFirst({ where: { tripId, userId } });
      if (already && !already.deletedAt) return { tripId, memberId: already.id };
      let memberId: string;
      if (dto.memberId) {
        const taken = await tx.tripMember.updateMany({
          where: { id: dto.memberId, tripId, userId: null, deletedAt: null },
          data: { userId, joinedAt: new Date(), seq },
        });
        if (!taken.count) throw new ConflictException({ code: 'NAME_TAKEN' });
        memberId = dto.memberId;
      } else {
        const name = dto.name?.trim();
        if (!name) throw new BadRequestException({ code: 'NAME_REQUIRED' });
        const count = await tx.tripMember.count({ where: { tripId, deletedAt: null } });
        if (count >= MAX_MEMBERS) throw new ConflictException({ code: 'MEMBER_LIMIT' });
        memberId = randomUUID();
        await tx.tripMember.create({
          data: { id: memberId, tripId, userId, name, order: count, joinedAt: new Date(), seq },
        });
      }
      if (invite.email) await tx.tripInvite.update({ where: { id: invite.id }, data: { acceptedAt: new Date() } });
      return { tripId, memberId };
    });
  }

  private async find(userId: string, dto: FindInviteDto) {
    const open = { revokedAt: null, expiresAt: { gt: new Date() }, trip: { deletedAt: null } };
    if (dto.inviteId) {
      const invite = await this.prisma.tripInvite.findFirst({
        where: { ...open, id: dto.inviteId, email: await this.email(userId), acceptedAt: null },
        include: { trip: true },
      });
      if (!invite) throw new NotFoundException({ code: 'INVITE_INVALID' });
      return invite;
    }
    if (!dto.code) throw new BadRequestException({ code: 'INVITE_INVALID' });
    const key = `trip:wrong-code:${userId}`;
    if (Number(await this.redis.get(key)) >= MAX_WRONG_CODES)
      throw new HttpException({ code: 'TOO_MANY_ATTEMPTS' }, HttpStatus.TOO_MANY_REQUESTS);
    const invite = await this.prisma.tripInvite.findFirst({
      where: { ...open, codeHash: hash(dto.code) }, include: { trip: true },
    });
    if (!invite) {
      if ((await this.redis.incr(key)) === 1) await this.redis.expire(key, 15 * 60);
      throw new NotFoundException({ code: 'INVITE_INVALID' });
    }
    return invite;
  }

  private async email(userId: string): Promise<string> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true } });
    return user.email.toLowerCase();
  }

  /** Someone outside the trip gets the same answer as for a trip that does not exist. */
  private async actor(tx: Tx, userId: string, tripId: string): Promise<Actor> {
    const member = await tx.tripMember.findFirst({
      where: { tripId, userId, deletedAt: null, trip: { deletedAt: null } },
    });
    if (!member) throw new NotFoundException({ code: 'TRIP_NOT_FOUND' });
    return { userId, memberId: member.id, isLeader: member.isLeader };
  }

  private async leader(userId: string, tripId: string): Promise<void> {
    const actor = await this.actor(this.prisma, userId, tripId);
    if (!actor.isLeader) throw new ForbiddenException({ code: 'LEADER_ONLY' });
  }
}

/** JSON with sorted keys: the database does not keep their order. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner as Data).sort(([a], [b]) => a.localeCompare(b)))
      : inner);
}
