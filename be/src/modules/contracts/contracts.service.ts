import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BookingStatus, ContractStatus, DisputePriority, DisputeScenario, DisputeSide, DisputeStatus, DisputeType,
  HandoverMode, NotificationType, Prisma,
} from '@prisma/client';
import { Queue } from 'bullmq';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { ContractParams, renderContract } from './contracts.templates';
import { AcknowledgeHandoverDto, CheckinDto, CheckoutDto, PenaltyRule, SignContractDto } from './dto/contract.dto';
import {
  buildAppendices, buildContractDocument, ContractDocument, ContractDocumentParams, hashContent, PartyInput,
  publicSignature, renderDocumentText, signatureProblem,
} from './contracts.document';
import {
  BALANCE_DUE_MS, BOOKING_QUEUE, BookingJob, RENTAL_UNPAID_MESSAGE, isBeforeRentalStart, isRentalSettled,
  throwProviderHandoverBlocked,
} from '../booking/booking.constants';
import { daysPast } from '../booking/overdue.util';
import { decideHandoverMode } from '../booking/handover-mode.util';
import { computeInspectionFee } from '../payments/staff-earnings.util';
import { addWorkingDays } from '../disputes/dispute-rules';
import { DEPOSIT_RATE, rentalDaysBetween } from '../booking/booking-price.util';
import { readConfig } from '../system-config/read-config';

// Giá trị mặc định ProvidersService ghi vào ProviderProfile.pickupAddress khi người dùng chưa có địa chỉ.
const NO_ADDRESS_PLACEHOLDER = 'Chưa cập nhật';

export interface SignMeta { ip: string | null; userAgent: string | null }




@Injectable()
export class ContractsService {
  private readonly encKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @InjectQueue(BOOKING_QUEUE) private readonly bookingQueue: Queue,
    @Optional() private readonly paymentsSvc?: PaymentsService,
  ) {
    const secret = this.config.get<string>('CONTRACT_ID_KEY') ?? 'default-contract-id-key-32bytes!!';
    this.encKey = scryptSync(secret, 'flextrip-contract-salt', 32);
  }

  // ─── CONTR-01: Auto-generate khi traveler thanh toán ────────────────────────

  async generate(bookingId: string): Promise<void> {
    const existing = await this.prisma.contract.findUnique({ where: { bookingId } });
    if (existing) return; // idempotent

    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        traveler: { select: { id: true, name: true, email: true } },
        listing: {
          select: {
            id: true, title: true, category: true, location: true,
            price: true, depositRate: true, penaltyRules: true,
            conditionNote: true, isHighValue: true, marketValue: true,
            provider: { select: { id: true, name: true, providerProfile: { select: { shopName: true } } } },
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Đơn thuê không tồn tại');

    const rentalDays = rentalDaysBetween(booking.startDate, booking.endDate);

    const penaltyRules = ((booking.listing.penaltyRules ?? []) as unknown) as PenaltyRule[];
    const isHighValue = booking.listing.isHighValue;
    const marketValue = booking.listing.marketValue
      ? Number(booking.listing.marketValue)
      : undefined;

    const params: ContractParams = {
      contractId: bookingId,
      bookingId,
      travelerName: booking.traveler.name,
      travelerEmail: booking.traveler.email,
      providerName: booking.listing.provider.name,
      providerShopName:
        booking.listing.provider.providerProfile?.shopName ?? booking.listing.provider.name,
      listingTitle: booking.listing.title,
      listingCategory: booking.listing.category,
      listingLocation: booking.listing.location,
      quantity: booking.quantity,
      startDate: new Date(booking.startDate),
      endDate: new Date(booking.endDate),
      rentalDays,
      unitPrice: Number(booking.listing.price),
      totalPrice: Number(booking.totalPrice),
      depositAmount: Number(booking.depositAmount),
      discountAmount: Number(booking.discountAmount),
      depositRate: DEPOSIT_RATE,
      deliveryMethod: booking.deliveryMethod,
      deliveryAddress: booking.deliveryAddress ?? undefined,
      penaltyRules,
      productConditionNote: booking.listing.conditionNote ?? undefined,
      isHighValue,
      marketValue,
    };

    const templateType = isHighValue ? 'HIGH_VALUE' : 'STANDARD';

    await this.prisma.contract.create({
      data: {
        bookingId,
        templateType,
        terms: renderContract(params),
        penaltyRules: (penaltyRules as unknown) as Prisma.InputJsonValue,
        productConditionNote: booking.listing.conditionNote,
        status: ContractStatus.TRAVELER_SIGNED,
        travelerSignedAt: new Date(),
        insuranceOptIn: isHighValue,
      },
    });

    // Nhắc provider ký sau 24h nếu chưa sign
    await this.bookingQueue.add(
      BookingJob.CONTRACT_SIGN_REMINDER,
      { bookingId },
      {
        delay: 24 * 60 * 60 * 1000,
        jobId: `contract-reminder-${bookingId}`,
        removeOnComplete: true,
      },
    );
  }

  // ─── Hợp đồng v2 (theo mẫu pháp lý) ────────────────────────────────────────

  // Công tắc tắt nhanh: CONTRACT_V2=false quay về hợp đồng text cũ.
  private v2Enabled(): boolean {
    return this.config.get<string>('CONTRACT_V2') !== 'false';
  }

  private async kycOf(userId: string): Promise<Pick<PartyInput, 'idType' | 'idLast4'>> {
    const kyc = await this.prisma.kycApplication.findFirst({
      where: { userId, status: 'APPROVED' },
      orderBy: { reviewedAt: 'desc' },
      select: { documentType: true, documentNumberLast4: true },
    });
    return kyc ? { idType: kyc.documentType, idLast4: kyc.documentNumberLast4 } : {};
  }

  /** Chỉ dùng dữ liệu hệ thống đang có; thiếu thì bỏ, không điền chỗ trống. */
  private async loadDocumentParams(bookingId: string): Promise<{
    params: ContractDocumentParams; travelerId: string; penaltyRules: PenaltyRule[];
    isHighValue: boolean; conditionNote: string | null;
  }> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        traveler: { select: { id: true, name: true, email: true, phone: true, address: true } },
        listing: {
          select: {
            title: true, category: true, location: true, price: true, penaltyRules: true, conditionNote: true,
            isHighValue: true, marketValue: true,
            provider: {
              select: {
                id: true, name: true, email: true, phone: true,
                providerProfile: { select: { shopName: true, pickupAddress: true, bankAccount: true } },
              },
            },
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Đơn thuê không tồn tại');

    const l = booking.listing;
    const profile = l.provider.providerProfile;
    const penaltyRules = ((l.penaltyRules ?? []) as unknown) as PenaltyRule[];
    // Hồ sơ Provider mới tạo lưu sẵn "Chưa cập nhật"; coi như chưa có địa chỉ và lấy nơi cho thuê của sản phẩm.
    const savedAddress = (profile?.pickupAddress ?? '').trim();
    const providerAddress = savedAddress && savedAddress !== NO_ADDRESS_PLACEHOLDER ? savedAddress : l.location;
    const [providerKyc, travelerKyc] = await Promise.all([this.kycOf(l.provider.id), this.kycOf(booking.traveler.id)]);

    const params: ContractDocumentParams = {
      number: null,
      issuedAt: new Date(),
      provider: {
        name: l.provider.name,
        displayName: profile?.shopName && profile.shopName !== l.provider.name ? profile.shopName : undefined,
        email: l.provider.email,
        phone: l.provider.phone,
        address: providerAddress,
        bankAccount: profile?.bankAccount,
        ...providerKyc,
      },
      traveler: {
        name: booking.traveler.name, email: booking.traveler.email, phone: booking.traveler.phone,
        address: booking.traveler.address, ...travelerKyc,
      },
      listing: {
        title: l.title, category: l.category, location: l.location,
        marketValue: l.marketValue ? Number(l.marketValue) : null,
        conditionNote: l.conditionNote, penaltyRules,
      },
      booking: {
        quantity: booking.quantity,
        startDate: new Date(booking.startDate),
        endDate: new Date(booking.endDate),
        rentalDays: rentalDaysBetween(booking.startDate, booking.endDate),
        unitPrice: Number(l.price),
        totalPrice: Number(booking.totalPrice),
        depositAmount: Number(booking.depositAmount),
        discountAmount: Number(booking.discountAmount),
        depositPercent: Math.round(DEPOSIT_RATE * 100),
        securityDeposit: Number(booking.securityDeposit),
        claimWindowHours: (await readConfig(this.prisma, ['claim_window_hours'] as const)).claim_window_hours,
        deliveryMethod: booking.deliveryMethod,
        deliveryAddress: booking.deliveryAddress,
      },
    };
    return { params, travelerId: booking.traveler.id, penaltyRules, isHighValue: l.isHighValue, conditionNote: l.conditionNote };
  }

  private async nextContractNumber(tx: Prisma.TransactionClient, year: number): Promise<string> {
    const counter = await tx.contractCounter.upsert({
      where: { year },
      create: { year, last: 1 },
      update: { last: { increment: 1 } },
    });
    return `${String(counter.last).padStart(6, '0')}/${year}-HĐTB`;
  }

  private async generateV2(bookingId: string, image: string, userId: string, meta: SignMeta): Promise<void> {
    if (await this.prisma.contract.findUnique({ where: { bookingId }, select: { id: true } })) return; // idempotent

    const { params, penaltyRules, isHighValue, conditionNote } = await this.loadDocumentParams(bookingId);
    const now = new Date();

    // Hai người cùng xin số đầu tiên của năm có thể va nhau ở khoá chính của bảng đếm: thử lại một lần.
    for (let attempt = 0; ; attempt++) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const number = await this.nextContractNumber(tx, now.getUTCFullYear());
          const doc = buildContractDocument({ ...params, number, issuedAt: now });
          const hash = hashContent(doc);
          await tx.contract.create({
            data: {
              bookingId,
              templateType: isHighValue ? 'HIGH_VALUE' : 'STANDARD',
              templateVersion: 2,
              contractNo: number,
              content: doc as unknown as Prisma.InputJsonValue,
              contentHash: hash,
              terms: renderDocumentText(doc),
              penaltyRules: penaltyRules as unknown as Prisma.InputJsonValue,
              productConditionNote: conditionNote,
              status: ContractStatus.TRAVELER_SIGNED,
              travelerSignedAt: now,
              travelerSignature: { image, signedAt: now.toISOString(), hash, userId, ip: meta.ip, userAgent: meta.userAgent },
              insuranceOptIn: isHighValue,
            },
          });
        });
        break;
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code !== 'P2002') throw e;
        // Đã có hợp đồng cho booking này (ký đồng thời): coi như xong.
        if (await this.prisma.contract.findUnique({ where: { bookingId }, select: { id: true } })) return;
        if (attempt >= 1) throw e;
      }
    }

    await this.bookingQueue.add(
      BookingJob.CONTRACT_SIGN_REMINDER,
      { bookingId },
      { delay: 24 * 60 * 60 * 1000, jobId: `contract-reminder-${bookingId}`, removeOnComplete: true },
    );
  }

  // ─── CONTR-01: Traveler ký hợp đồng trước khi thanh toán ───────────────────

  async travelerSign(bookingId: string, travelerId: string, dto?: SignContractDto, meta?: SignMeta): Promise<void> {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, travelerId: true, status: true },
    });
    if (!booking) throw new NotFoundException('Đơn thuê không tồn tại');
    if (booking.travelerId !== travelerId) throw new ForbiddenException();
    if (booking.status !== 'PENDING_PAYMENT') {
      throw new BadRequestException('Chỉ có thể ký hợp đồng khi booking ở trạng thái chờ thanh toán');
    }
    // Có chữ ký tay thì tạo hợp đồng v2; không có (client cũ, hoặc đường thanh toán tự tạo) thì giữ hợp đồng text cũ.
    if (this.v2Enabled() && dto?.signatureImage) {
      const problem = signatureProblem(dto.signatureImage);
      if (problem) throw new BadRequestException(problem);
      await this.generateV2(bookingId, dto.signatureImage, travelerId, meta ?? { ip: null, userAgent: null });
      return;
    }
    await this.generate(bookingId);
  }

  // ─── CONTR-01: Lấy hợp đồng ─────────────────────────────────────────────────

  async getByBooking(bookingId: string, userId: string) {
    const contract = await this.prisma.contract.findUnique({
      where: { bookingId },
      include: {
        booking: {
          select: {
            travelerId: true,
            checkedInAt: true, checkedOutAt: true, handoverCondition: true, returnCondition: true,
            assignedStaff: { select: { name: true } },
            payment: { select: { refundedAmount: true } },
            listing: { select: { providerId: true } },
          },
        },
      },
    });
    if (!contract) throw new NotFoundException('Hợp đồng chưa được tạo');

    const isParty =
      contract.booking.travelerId === userId ||
      contract.booking.listing.providerId === userId;
    if (!isParty) throw new ForbiddenException();

    const { booking, travelerSignature, providerSignature, ...rest } = contract;
    return {
      ...rest,
      travelerSignature: publicSignature(travelerSignature),
      providerSignature: publicSignature(providerSignature),
      appendices: contract.templateVersion === 2
        ? buildAppendices({
          checkedInAt: booking.checkedInAt, handoverCondition: booking.handoverCondition, checkInPhotos: contract.checkInPhotos,
          checkedOutAt: booking.checkedOutAt, returnCondition: booking.returnCondition, checkOutPhotos: contract.checkOutPhotos,
          staffName: booking.assignedStaff?.name ?? null, refundedAmount: Number(booking.payment?.refundedAmount ?? 0),
        })
        : [],
    };
  }

  // ─── Preview template trước khi thanh toán ───────────────────────────────────

  async preview(bookingId: string, userId: string) {
    if (this.v2Enabled()) {
      const { params, travelerId, penaltyRules, isHighValue, conditionNote } = await this.loadDocumentParams(bookingId);
      if (travelerId !== userId) throw new ForbiddenException();
      const content: ContractDocument = buildContractDocument(params);
      return {
        templateVersion: 2,
        terms: renderDocumentText(content),
        content,
        penaltyRules,
        isHighValue,
        productConditionNote: conditionNote,
      };
    }

    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        traveler: { select: { id: true, name: true, email: true } },
        listing: {
          select: {
            id: true, title: true, category: true, location: true,
            price: true, depositRate: true, penaltyRules: true,
            conditionNote: true, isHighValue: true, marketValue: true,
            provider: { select: { name: true, providerProfile: { select: { shopName: true } } } },
          },
        },
      },
    });
    if (!booking) throw new NotFoundException('Đơn thuê không tồn tại');
    if (booking.travelerId !== userId) throw new ForbiddenException();

    const rentalDays = rentalDaysBetween(booking.startDate, booking.endDate);

    const penaltyRules = ((booking.listing.penaltyRules ?? []) as unknown) as PenaltyRule[];
    const isHighValue = booking.listing.isHighValue;

    const params: ContractParams = {
      contractId: bookingId,
      bookingId,
      travelerName: booking.traveler.name,
      travelerEmail: booking.traveler.email,
      providerName: booking.listing.provider.name,
      providerShopName:
        booking.listing.provider.providerProfile?.shopName ?? booking.listing.provider.name,
      listingTitle: booking.listing.title,
      listingCategory: booking.listing.category,
      listingLocation: booking.listing.location,
      quantity: booking.quantity,
      startDate: new Date(booking.startDate),
      endDate: new Date(booking.endDate),
      rentalDays,
      unitPrice: Number(booking.listing.price),
      totalPrice: Number(booking.totalPrice),
      depositAmount: Number(booking.depositAmount),
      discountAmount: Number(booking.discountAmount),
      depositRate: DEPOSIT_RATE,
      deliveryMethod: booking.deliveryMethod,
      deliveryAddress: booking.deliveryAddress ?? undefined,
      penaltyRules,
      productConditionNote: booking.listing.conditionNote ?? undefined,
      isHighValue,
      marketValue: booking.listing.marketValue ? Number(booking.listing.marketValue) : undefined,
    };

    return {
      terms: renderContract(params),
      penaltyRules,
      isHighValue,
      productConditionNote: booking.listing.conditionNote,
    };
  }

  // ─── CONTR-01: Provider ký hợp đồng → Contract SIGNED + Booking CONFIRMED ──

  async providerSign(bookingId: string, providerId: string, dto?: SignContractDto, meta?: SignMeta): Promise<void> {
    const contract = await this.prisma.contract.findUnique({
      where: { bookingId },
      include: {
        booking: {
          select: {
            status: true,
            listingId: true,
            requireStaffOverride: true,
            travelerId: true,
            startDate: true,
            deliveryMethod: true,
            discountAmount: true,
            listing: { select: { providerId: true, title: true } },
            payment: { select: { rentalAmount: true, rentalPaidAt: true } },
          },
        },
      },
    });

    if (!contract) throw new NotFoundException('Hợp đồng chưa được tạo');
    if (contract.booking.listing.providerId !== providerId) throw new ForbiddenException();
    if (contract.status !== ContractStatus.TRAVELER_SIGNED)
      throw new BadRequestException('Hợp đồng chưa được traveler ký hoặc đã ký rồi');

    let providerSignature: Prisma.InputJsonValue | undefined;
    if (contract.templateVersion === 2) {
      if (!dto?.signatureImage) throw new BadRequestException('Hợp đồng cần chữ ký tay của bạn. Vui lòng mở hợp đồng để ký.');
      const problem = signatureProblem(dto.signatureImage);
      if (problem) throw new BadRequestException(problem);
      // Hai bên phải ký cùng một nội dung: nội dung hiện tại phải trùng mã băm Traveler đã ký.
      const travelerHash = (contract.travelerSignature as { hash?: string } | null)?.hash;
      const currentHash = hashContent(contract.content);
      if (!travelerHash || currentHash !== contract.contentHash || currentHash !== travelerHash) {
        throw new ConflictException('Nội dung hợp đồng không khớp với bản Traveler đã ký. Vui lòng liên hệ hỗ trợ.');
      }
      providerSignature = {
        image: dto.signatureImage, signedAt: new Date().toISOString(), hash: currentHash,
        userId: providerId, ip: meta?.ip ?? null, userAgent: meta?.userAgent ?? null,
      };
    }

    const now = new Date();
    const pay = contract.booking.payment;
    const needsBalance = !!pay && !pay.rentalPaidAt && Number(pay.rentalAmount) > 0;
    const balanceDueAt = needsBalance ? new Date(now.getTime() + BALANCE_DUE_MS) : null;
    const handover = decideHandoverMode({
      deliveryMethod: contract.booking.deliveryMethod,
      adminOverride: contract.booking.requireStaffOverride,
    });

    // Phí kiểm định thu cùng lần trả nốt, nên chỉ tính khi khách chưa trả nốt
    const inspectionFee =
      handover.mode === HandoverMode.STAFF && pay && !pay.rentalPaidAt
        ? (await computeInspectionFee(this.prisma, {
            listingId: contract.booking.listingId,
            deliveryMethod: contract.booking.deliveryMethod,
            rental: Number(pay.rentalAmount),
          })).inspectionFee
        : 0;

    await this.prisma.$transaction([
      this.prisma.contract.update({
        where: { bookingId },
        data: { status: ContractStatus.SIGNED, providerSignedAt: now, ...(providerSignature ? { providerSignature } : {}) },
      }),
      this.prisma.booking.update({
        where: { id: bookingId },
        data: { status: 'CONFIRMED', balanceDueAt, handoverMode: handover.mode, handoverReason: handover.reason, inspectionFee },
      }),
      this.notify(
        contract.booking.travelerId,
        NotificationType.BOOKING,
        'Đặt chỗ đã được xác nhận!',
        needsBalance
          ? `Provider đã xác nhận đơn thuê "${contract.booking.listing.title}". Vui lòng thanh toán tiền thuê còn lại và cọc bảo đảm trong 24 giờ, nếu không đơn sẽ bị huỷ. ${this.handoverNote(handover.mode)}`
          : `Provider đã ký hợp đồng và xác nhận đơn thuê "${contract.booking.listing.title}". ${this.handoverNote(handover.mode)}`,
        { bookingId },
      ),
    ]);

    await this.bookingQueue.remove(`approval-${bookingId}`).catch(() => null);

    // Chỉ đơn cần kiểm định mới phải gán Staff; đơn tự bàn giao không vào hàng chờ của Admin
    const admins = handover.mode !== HandoverMode.STAFF ? [] : await this.prisma.user.findMany({
      where: { roles: { some: { role: 'ADMIN' } }, status: 'ACTIVE' },
      select: { id: true },
    });
    if (admins.length) {
      await this.prisma.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          type: NotificationType.BOOKING,
          title: 'Đơn cần gán nhân viên',
          body: `Provider đã xác nhận đơn "${contract.booking.listing.title}". Vui lòng gán nhân viên vận hành.`,
          data: { bookingId },
        })),
      });
    }

    // Voucher giảm hết tiền thuê thì không có bước trả nốt, nên chốt luôn tại đây để ngân sách khuyến mãi và escrow khớp
    if (!needsBalance && pay && !pay.rentalPaidAt && Number(contract.booking.discountAmount) > 0) {
      await this.paymentsSvc?.settleDiscountedRental(bookingId);
    }

    if (needsBalance) {
      await this.bookingQueue.add(
        BookingJob.BALANCE_EXPIRY,
        { bookingId },
        { delay: BALANCE_DUE_MS, jobId: `balance-${bookingId}`, removeOnComplete: true },
      );
    }

    // Hủy job nhắc ký (không còn cần)
    await this.bookingQueue.remove(`contract-reminder-${bookingId}`).catch(() => null);

    // Schedule nhắc nhở trước startDate 3 ngày
    const msUntilStart = new Date(contract.booking.startDate).getTime() - Date.now();
    const msUntilReminder = msUntilStart - 3 * 86_400_000;
    if (msUntilReminder > 0) {
      await this.bookingQueue.add(
        BookingJob.REMINDER,
        { bookingId },
        { delay: msUntilReminder, jobId: `reminder-${bookingId}`, removeOnComplete: true },
      );
    }
  }

  async getStatusOnly(bookingId: string) {
    return this.prisma.contract.findUnique({
      where: { bookingId },
      select: { status: true },
    });
  }

  // ─── Activate contract khi checkin ──────────────────────────────────────────

  async activate(bookingId: string): Promise<void> {
    await this.prisma.contract.update({
      where: { bookingId },
      data: { status: ContractStatus.ACTIVE },
    });
  }

  // ─── Close contract khi checkout ────────────────────────────────────────────

  async close(bookingId: string): Promise<void> {
    await this.prisma.contract.update({
      where: { bookingId },
      data: { status: ContractStatus.CLOSED },
    });
  }

  // ─── CONTR-03+04: Provider checkin → CCCD + ảnh + IN_PROGRESS ───────────────

  async checkin(bookingId: string, providerId: string, dto: CheckinDto): Promise<void> {
    if (dto.checkInPhotos.length < 3)
      throw new BadRequestException('Cần tải lên ít nhất 3 ảnh tình trạng sản phẩm trước khi giao');

    const contract = await this.prisma.contract.findUnique({
      where: { bookingId },
      include: { booking: { select: this.handoverSelect() } },
    });
    if (!contract) throw new NotFoundException('Hợp đồng không tồn tại');
    const b = contract.booking;
    if (b.listing.providerId !== providerId) throw new ForbiddenException();
    if (b.status !== BookingStatus.CONFIRMED)
      throw new BadRequestException('Chỉ có thể checkin khi booking đã xác nhận (CONFIRMED)');
    // Đơn cần kiểm định (và đơn cũ chưa có chế độ) do Staff bàn giao, Provider không tự làm.
    if (b.handoverMode !== HandoverMode.SELF) throwProviderHandoverBlocked(b.assignedStaffId);
    this.assertHandoverAllowed(b);

    await this.prisma.$transaction([
      this.prisma.contract.update({
        where: { bookingId },
        data: {
          checkInPhotos: dto.checkInPhotos,
          ...(dto.idDocumentUrl ? { idDocumentUrl: this.encrypt(dto.idDocumentUrl), idDocumentType: dto.idDocumentType } : {}),
        },
      }),
      this.prisma.booking.update({
        where: { id: bookingId },
        data: { handoverSubmittedAt: new Date(), ...(dto.note ? { handoverCondition: dto.note } : {}) },
      }),
    ]);
    await this.notify(
      b.travelerId, NotificationType.BOOKING, 'Chủ thiết bị đã gửi biên bản bàn giao',
      `Vui lòng kiểm tra ảnh và xác nhận đã nhận "${b.listing.title}" trong 24 giờ.`, { bookingId },
    );
  }

  // ─── Traveler xác nhận đã nhận đồ (chế độ tự bàn giao) ───────────────────────

  async acknowledgeHandover(bookingId: string, travelerId: string, dto: AcknowledgeHandoverDto): Promise<{ disputeId?: string }> {
    const contract = await this.prisma.contract.findUnique({
      where: { bookingId },
      include: { booking: { select: this.handoverSelect() } },
    });
    if (!contract) throw new NotFoundException('Hợp đồng không tồn tại');
    const b = contract.booking;
    if (b.travelerId !== travelerId) throw new ForbiddenException();
    if (b.handoverMode !== HandoverMode.SELF)
      throw new ConflictException({ code: 'NOT_SELF_HANDOVER', message: 'Đơn này do nhân viên kiểm định bàn giao.' });
    if (b.status !== BookingStatus.CONFIRMED || b.checkedInAt)
      throw new ConflictException({ code: 'INVALID_BOOKING_STATUS', message: 'Đơn không ở bước chờ nhận đồ.' });
    if (!b.handoverSubmittedAt)
      throw new ConflictException({ code: 'HANDOVER_NOT_SUBMITTED', message: 'Chủ thiết bị chưa gửi biên bản bàn giao.' });
    this.assertHandoverAllowed(b);

    if (!dto.matches) {
      if (!dto.photos?.length || !dto.note?.trim())
        throw new BadRequestException({ code: 'DISCREPANCY_EVIDENCE_REQUIRED', message: 'Báo sai lệch cần mô tả và ít nhất 1 ảnh.' });
      return this.openHandoverDiscrepancy(bookingId, travelerId, b, dto);
    }

    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.booking.update({ where: { id: bookingId }, data: { status: BookingStatus.IN_PROGRESS, checkedInAt: now } }),
      this.prisma.contract.update({ where: { bookingId }, data: { status: ContractStatus.ACTIVE } }),
    ]);
    await this.notify(
      b.listing.providerId, NotificationType.BOOKING, 'Người thuê đã xác nhận nhận đồ',
      `Đơn thuê "${b.listing.title}" đã bắt đầu.`, { bookingId },
    );
    return {};
  }

  /** Sai lệch lúc bàn giao: đơn giữ nguyên CONFIRMED, tranh chấp đi thẳng lên Admin. */
  private async openHandoverDiscrepancy(
    bookingId: string, travelerId: string, b: { listing: { providerId: string; title: string } }, dto: AcknowledgeHandoverDto,
  ) {
    const sla = (await readConfig(this.prisma, ['dispute_sla_working_days'] as const)).dispute_sla_working_days;
    const dispute = await this.prisma.$transaction(async (tx) => {
      const open = await tx.dispute.findFirst({
        where: { bookingId, status: { in: [DisputeStatus.OPEN, DisputeStatus.UNDER_REVIEW, DisputeStatus.PENDING_INFO, DisputeStatus.ESCALATED] } },
        select: { id: true },
      });
      if (open) throw new ConflictException({ code: 'DISPUTE_ALREADY_OPEN', message: 'Đơn này đang có tranh chấp chưa xử lý xong.' });
      const d = await tx.dispute.create({
        data: {
          bookingId, openedById: travelerId, type: DisputeType.REFUND_REQUEST, priority: DisputePriority.HIGH,
          status: DisputeStatus.ESCALATED, scenario: DisputeScenario.PROVIDER_NO_DELIVERY,
          reason: `Thiết bị nhận không đúng mô tả: ${dto.note!.trim()}`.slice(0, 500), description: dto.note!.trim(),
          slaDueAt: addWorkingDays(new Date(), sla),
          submissions: { create: { userId: travelerId, side: DisputeSide.TRAVELER, statement: dto.note!.trim(), photoUrls: dto.photos! } },
        },
      });
      await tx.notification.create({
        data: {
          userId: b.listing.providerId, type: NotificationType.BOOKING, title: 'Người thuê báo thiết bị sai lệch',
          body: `Người thuê không xác nhận nhận "${b.listing.title}". Tranh chấp đã chuyển Admin, hãy bổ sung lời khai và ảnh.`,
          data: { bookingId, disputeId: d.id },
        },
      });
      const admins = await tx.user.findMany({ where: { roles: { some: { role: 'ADMIN' } }, status: 'ACTIVE' }, select: { id: true } });
      if (admins.length)
        await tx.notification.createMany({
          data: admins.map((a) => ({
            userId: a.id, type: NotificationType.BOOKING, title: 'Có tranh chấp bàn giao cần xử lý',
            body: `Người thuê báo sai lệch khi nhận "${b.listing.title}".`, data: { bookingId, disputeId: d.id },
          })),
        });
      return d;
    });
    return { disputeId: dispute.id };
  }

  private handoverSelect() {
    return {
      status: true, travelerId: true, assignedStaffId: true, handoverMode: true, handoverSubmittedAt: true, checkedInAt: true,
      startDate: true, endDate: true,
      listing: { select: { providerId: true, title: true } },
      payment: { select: { rentalAmount: true, rentalPaidAt: true } },
    } satisfies Prisma.BookingSelect;
  }

  /** Cùng điều kiện với bàn giao của Staff: đúng khoảng ngày thuê và đã trả nốt tiền. */
  private assertHandoverAllowed(b: { startDate: Date; endDate: Date; payment: { rentalAmount: unknown; rentalPaidAt: Date | null } | null }) {
    if (isBeforeRentalStart(b.startDate))
      throw new ConflictException({ code: 'HANDOVER_TOO_EARLY', message: 'Chưa tới ngày thuê, chưa thể bàn giao.' });
    if (daysPast(b.endDate) > 0)
      throw new ConflictException({ code: 'HANDOVER_TOO_LATE', message: 'Đã qua ngày kết thúc thuê, không thể bàn giao. Vui lòng báo Admin xử lý đơn quá hạn.' });
    if (b.payment && !isRentalSettled(b.payment))
      throw new ConflictException({ code: 'RENTAL_UNPAID', message: RENTAL_UNPAID_MESSAGE });
  }

  private handoverNote(mode: HandoverMode) {
    return mode === HandoverMode.SELF
      ? 'Hai bên sẽ tự bàn giao thiết bị: chủ thiết bị gửi ảnh biên bản, người thuê xác nhận trong ứng dụng.'
      : 'Đơn này có nhân viên kiểm định của FlexTrip tham gia giao nhận.';
  }

  // ─── CONTR-04: Checkout (cả hai bên upload ảnh trả đồ) ───────────────────────

  async checkout(bookingId: string, userId: string, dto: CheckoutDto): Promise<void> {
    if (dto.photos.length < 1)
      throw new BadRequestException('Cần tải lên ít nhất 1 ảnh khi trả đồ');

    const contract = await this.prisma.contract.findUnique({
      where: { bookingId },
      include: {
        booking: {
          select: {
            status: true, travelerId: true, assignedStaffId: true, handoverMode: true,
            listing: { select: { providerId: true, title: true } },
          },
        },
      },
    });
    if (!contract) throw new NotFoundException('Hợp đồng không tồn tại');

    const isProvider = contract.booking.listing.providerId === userId;
    const isTraveler = contract.booking.travelerId === userId;
    if (!isProvider && !isTraveler) throw new ForbiddenException();
    if (contract.booking.status !== 'IN_PROGRESS')
      throw new BadRequestException('Chỉ có thể checkout khi đang trong kỳ thuê');

    const selfMode = contract.booking.handoverMode === HandoverMode.SELF;
    if (isProvider && dto.action === 'complete' && !selfMode) throwProviderHandoverBlocked(contract.booking.assignedStaffId);

    const role = isProvider ? 'PROVIDER' : 'TRAVELER';
    const now = new Date().toISOString();
    const existingPhotos = ((contract.checkOutPhotos ?? []) as Array<{ url: string; uploadedBy: string; uploadedAt: string }>);

    // Người thuê chỉ gửi ảnh trả đồ một lần; gửi lại sẽ làm lẫn bằng chứng mà chủ thiết bị đã xem.
    if (isTraveler && existingPhotos.some((p) => p.uploadedBy === 'TRAVELER'))
      throw new ConflictException({ code: 'RETURN_PHOTOS_ALREADY_SENT', message: 'Bạn đã gửi ảnh trả đồ rồi, đang chờ chủ thiết bị xác nhận.' });

    const newPhotos = [
      ...existingPhotos,
      ...dto.photos.map((url) => ({ url, uploadedBy: role, uploadedAt: now, note: dto.note })),
    ];

    // Tự bàn giao: Provider chỉ xác nhận nhận lại được khi Traveler đã gửi ảnh trả đồ
    const completing = isProvider && dto.action === 'complete' && selfMode;
    if (completing && !existingPhotos.some((p) => p.uploadedBy === 'TRAVELER'))
      throw new ConflictException({ code: 'RETURN_PHOTOS_MISSING', message: 'Người thuê chưa gửi ảnh trả đồ nên chưa thể xác nhận nhận lại.' });

    const completedAt = new Date();
    await this.prisma.$transaction([
      this.prisma.contract.update({
        where: { bookingId },
        data: {
          checkOutPhotos: newPhotos as unknown as Prisma.InputJsonValue,
          ...(completing ? { status: ContractStatus.CLOSED } : {}),
        },
      }),
      ...(completing
        ? [this.prisma.booking.update({
            where: { id: bookingId },
            data: { status: BookingStatus.COMPLETED, checkedOutAt: completedAt, ...(dto.note ? { returnCondition: dto.note } : {}) },
          })]
        : []),
    ]);
    // Cùng hook với Staff: mở cửa sổ khiếu nại và hẹn chia tiền
    if (completing) {
      await this.paymentsSvc?.onBookingCompleted(bookingId);
      await this.notify(
        contract.booking.travelerId, NotificationType.BOOKING, 'Đã xác nhận nhận lại thiết bị',
        `Chủ thiết bị đã xác nhận nhận lại "${contract.booking.listing.title}". Cọc bảo đảm sẽ được hoàn sau thời hạn khiếu nại nếu không có vấn đề.`, { bookingId },
      );
    }
    if (isTraveler) {
      await this.notify(
        contract.booking.listing.providerId,
        NotificationType.BOOKING,
        'Khách đã trả đồ',
        `Khách đã gửi ảnh trả đồ cho "${contract.booking.listing.title}". Vui lòng kiểm tra và xác nhận nhận lại.`,
        { bookingId },
      );
    }
  }

  private encrypt(value: string): string {
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, iv);
    const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
  }

  /** Trả về URL gốc. Dùng cho admin/staff khi cần xem CCCD để giải quyết dispute. */
  decryptIdDocumentUrl(encrypted: string): string {
    const [ivHex, tagHex, ctHex] = encrypted.split('.');
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const ct = Buffer.from(ctHex, 'hex');
    const decipher = createDecipheriv('aes-256-gcm', this.encKey, iv);
    decipher.setAuthTag(tag);
    return decipher.update(ct) + decipher.final('utf8');
  }

  private notify(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ) {
    return this.prisma.notification.create({
      data: { userId, type, title, body, data: (data ?? null) as Prisma.InputJsonValue },
    });
  }
}
