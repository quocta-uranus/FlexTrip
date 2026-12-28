// Pure rules: what a change must look like and who may make it. No database here.

export const MAX_MEMBERS = 20;
export const MAX_AMOUNT = 1_000_000_000_000;

export type ChangeKind = 'TRIP' | 'MEMBER' | 'ITEM' | 'BUDGET' | 'EXPENSE' | 'PAYMENT';

export interface Actor {
  userId: string;
  memberId: string;
  isLeader: boolean;
}

export type Data = Record<string, unknown>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isText = (value: unknown, max: number): boolean =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const isAmount = (value: unknown, min = 0): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= MAX_AMOUNT;

const isObject = (value: unknown): value is Data =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Returns why the data cannot be stored, or null when it can. */
export function invalid(kind: ChangeKind, data: Data, members: ReadonlySet<string>): string | null {
  switch (kind) {
    case 'TRIP':
      if (!isText(data.name, 120)) return 'NAME';
      if (typeof data.startDate !== 'string' || !DAY.test(data.startDate)) return 'DATE';
      if (typeof data.endDate !== 'string' || !DAY.test(data.endDate)) return 'DATE';
      if (data.endDate < data.startDate) return 'DATE';
      return isText(data.currency, 3) ? null : 'CURRENCY';
    case 'MEMBER':
      if (!isText(data.name, 60)) return 'NAME';
      return isAmount(data.order) ? null : 'ORDER';
    case 'ITEM':
      if (!isText(data.name, 120)) return 'NAME';
      return typeof data.date === 'string' && data.date.length <= 10 ? null : 'DATE';
    case 'BUDGET':
      return isAmount(data.amount) ? null : 'AMOUNT';
    case 'EXPENSE': {
      if (!isAmount(data.amount, 1)) return 'AMOUNT';
      if (typeof data.payerId !== 'string' || !members.has(data.payerId)) return 'PAYER';
      if (!isObject(data.shares)) return 'SHARES';
      const shares = Object.entries(data.shares);
      if (!shares.length || !shares.every(([id, part]) => members.has(id) && isAmount(part))) return 'SHARES';
      const total = shares.reduce((sum, [, part]) => sum + (part as number), 0);
      return total === data.amount ? null : 'SHARES_SUM';
    }
    case 'PAYMENT': {
      if (!isAmount(data.amount, 1)) return 'AMOUNT';
      const { fromId, toId } = data;
      if (typeof fromId !== 'string' || typeof toId !== 'string') return 'MEMBER';
      return members.has(fromId) && members.has(toId) && fromId !== toId ? null : 'MEMBER';
    }
  }
}

/**
 * The leader may change anything. Others add expenses, change them, delete the ones
 * they recorded, and mark money paid to themselves.
 */
export function allowed(
  actor: Actor,
  kind: ChangeKind,
  data: Data,
  existing: { createdBy: string } | null,
  deleting: boolean,
): boolean {
  if (actor.isLeader) return true;
  if (kind === 'EXPENSE') return !deleting || !existing || existing.createdBy === actor.userId;
  if (kind === 'PAYMENT') return data.toId === actor.memberId;
  return false;
}
