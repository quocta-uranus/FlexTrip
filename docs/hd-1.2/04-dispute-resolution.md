# Ý 4 — Quy trình giải quyết xung đột giữa người thuê và người cho thuê

Ưu tiên: **P0**. Phase 2 (sau Phase 1 vì cần tiền cọc để trừ). Ước lượng: 5–6 ngày. Mã use case đề xuất: `DISP-01..05`.

## 1. Câu hỏi của Hội đồng
Hệ thống chưa đảm bảo nghiệp vụ cho thuê vì chưa giải quyết được xung đột giữa hai bên.

## 2. Hiện trạng trong code
Đã có, dùng lại:
- `StaffMediation` (OPEN → RESOLVED/ESCALATED), có lời khai hai bên (`travelerStatement`, `providerStatement`) và `evidenceUrls`.
- `Dispute` (type, priority, status, `requestedAmount`, `resolution`, `refundAmount`), escalate từ mediation sang Dispute.
- Admin: `/admin/04-disputes-refunds`, `AdminDisputesService.resolve` (hoàn tiền + phạt + chuyển trạng thái đơn), audit log.
- Gợi ý phạt trả trễ `suggestLateFee`.

Còn thiếu so với đề xuất trong biên bản:
| Thiếu | Hệ quả |
|---|---|
| Không có **hạn khiếu nại** sau khi trả đồ | Provider có thể khiếu nại bất cứ lúc nào, hoặc không ai biết khi nào đơn "khép" |
| Không có **hạn xử lý** của Admin | Tranh chấp có thể treo vô thời hạn |
| Bằng chứng **một phía** (mediation do Staff nhập hộ) | Hội đồng yêu cầu cả hai bên nộp ảnh và lời khai |
| Không có **bảng quy tắc** theo tình huống | Admin quyết tùy cảm tính, khó bảo vệ |
| Tiền trừ **ví** Traveler, không có cọc | Xử lý ở Phase 1 |
| Chưa có bước "**cuối cùng ra Tòa**" | Cần nói rõ giới hạn của hệ thống |

## 3. Quy trình mới (ba bước, có hạn)

```
Trả đồ xác nhận
   │  mở cửa sổ khiếu nại 48 giờ (claimDeadlineAt)
   ▼
[Bước 0] Khiếu nại: Provider (hư hỏng, mất, trễ) hoặc Traveler (đồ không đúng mô tả, Provider không giao)
   │  bắt buộc: loại tình huống + lời khai + ≥1 ảnh + số tiền yêu cầu
   ▼
[Bước 1] Staff hòa giải (chỉ khi đơn có Staff)  ── hạn 24 giờ
   │  phía còn lại phải phản hồi: lời khai + ảnh (hạn 24 giờ)
   │  hai bên đồng ý phương án → RESOLVED, trừ cọc theo phương án
   │  không đồng ý hoặc không phản hồi → ESCALATED
   ▼
[Bước 2] Admin quyết định ── hạn 3 ngày làm việc kể từ khi nhận
   │  dựa trên: biên bản bàn giao/trả (ảnh hai thời điểm), hợp đồng, lời khai, bảng quy tắc
   │  quyết định ràng buộc: trừ cọc / hoàn cọc / công nợ vượt cọc
   ▼
[Bước 3] Phần vượt cọc: ngoài hệ thống (xem 3.4)
```

Đơn tự bàn giao (không có Staff, xem ý 3) bỏ Bước 1 và đi thẳng Bước 2.

### 3.1 Bảng quy tắc theo tình huống
Đây là phần chính để "đúng nghiệp vụ" và bảo vệ được. Lưu thành hằng số có kiểm thử (`be/src/modules/admin/disputes/dispute-rules.ts`), Admin thấy **gợi ý** nhưng vẫn là người quyết (giống `suggestLateFee` hiện nay).

| Tình huống | Bằng chứng bắt buộc | Mức xử lý gợi ý | Nguồn tiền |
|---|---|---|---|
| Hư hỏng nhẹ (trầy xước, thiếu phụ kiện nhỏ) | Ảnh bàn giao vs ảnh trả; báo giá sửa | Chi phí sửa chữa/thay thế có hóa đơn, tối đa 30% giá trị | Trừ cọc |
| Hư hỏng nặng hoặc mất | Ảnh, biên bản, báo giá/giá thị trường | Tới 100% giá trị thị trường (khấu hao theo hồ sơ tình trạng ban đầu) | Trừ cọc trước, phần vượt = công nợ theo hợp đồng |
| Trả trễ | Mốc giờ từ biên bản | số ngày trễ × giá thuê một ngày (D12, `suggestLateFee`) | Trừ cọc |
| Khách không đến nhận | Staff/Provider báo vắng mặt | Khách mất **trả trước**, được hoàn phần tiền thuê còn lại (đã chốt trong `OVERDUE-proposal.md`) | Không đụng cọc (chưa thu) hoặc hoàn cọc |
| Chủ đồ không giao / giao sai | Ảnh, tin nhắn, báo cáo Staff | Hoàn 100% mọi khoản cho khách, Provider bị ghi nhận vi phạm (ảnh hưởng điểm uy tín) | Hoàn từ escrow |

Các số ở cột "Mức xử lý gợi ý" (30%, 100%) là mặc định, nhóm xem lại. Mục đích là có một khung nhất quán để trả lời Hội đồng "ai quyết và quyết dựa trên gì".

### 3.2 Bằng chứng hai bên
Thêm model (qua `npx prisma migrate dev --name add_dispute_evidence`):
```prisma
enum DisputeSide { TRAVELER PROVIDER STAFF }
enum DisputeScenario { DAMAGE_MINOR DAMAGE_MAJOR_OR_LOST LATE_RETURN TRAVELER_NO_SHOW PROVIDER_NO_DELIVERY }

model DisputeSubmission {
  id         String      @id @default(cuid())
  disputeId  String
  userId     String
  side       DisputeSide
  statement  String      @db.Text
  photoUrls  String[]    @default([])
  amount     Decimal?    @db.Decimal(12, 2)   // số tiền bên này đề xuất
  createdAt  DateTime    @default(now())
  dispute    Dispute     @relation(fields: [disputeId], references: [id], onDelete: Cascade)
  @@index([disputeId])
}
```
Và thêm cột vào `Dispute`: `scenario DisputeScenario?`, `respondByAt DateTime?`, `slaDueAt DateTime?`, `deductedFromDeposit Decimal @default(0)`, `excessAmount Decimal @default(0)`, `excessStatus` (NONE / OUTSTANDING / WAIVED / PAID).

Giữ `StaffMediation.travelerStatement/providerStatement` như hiện có (Staff nhập tại chỗ), `DisputeSubmission` là kênh để **chính hai bên** nộp qua app.

### 3.3 Thời hạn
| Mốc | Hạn | Cơ chế |
|---|---|---|
| Khiếu nại sau khi trả đồ | 48 giờ | `claimDeadlineAt` (Phase 1), BE từ chối mở khiếu nại hư hỏng sau hạn |
| Bên còn lại phản hồi | 24 giờ | `respondByAt`; quá hạn coi như không phản hồi, chuyển lên Admin |
| Staff hòa giải | 24 giờ | tự escalate quá hạn |
| Admin xử lý | 3 ngày làm việc | `slaDueAt` (bỏ thứ Bảy, Chủ nhật); thông báo nhắc ở ngày 2; tô đỏ khi quá hạn |
Tất cả quét bằng một job hằng giờ mới theo mẫu `OverdueService` (`upsertJobScheduler`), thông báo gửi một lần dùng `notifyOnce`.

### 3.4 Cuối cùng mới ra Tòa (nói đúng giới hạn)
Hệ thống **không tự thi hành** án. Với phần vượt cọc:
- Ghi `excessAmount` + `excessStatus = OUTSTANDING`; Traveler bị chặn đặt đơn mới tới khi xử lý (kiểm tra ở `BookingService.create`).
- Admin có nút **"Xuất hồ sơ"**: gói PDF/ZIP gồm hợp đồng có chữ ký + hash, biên bản và ảnh bàn giao/trả, toàn bộ lời khai, quyết định của Admin. Đây là thứ Provider mang theo khi khởi kiện hoặc nhờ cơ quan có thẩm quyền.
- Provider thấy trạng thái "Đang chờ thu hồi ngoài hệ thống", sàn không cam kết thu hộ.

### 3.5 Staff không phải tự bồi thường
Nếu Staff làm đúng quy trình (checklist đủ, ≥ số ảnh quy định) thì không chịu trách nhiệm tài chính. Hệ thống ghi nhận cờ `staffFollowedProcedure` từ dữ liệu biên bản (đã có checklist bắt buộc ở `confirmHandover`). Đây là phần của ý 12, ghi ở đó.

## 4. Thay đổi kỹ thuật

### Backend
| File | Việc |
|---|---|
| `prisma/schema.prisma` | như 3.2 |
| `admin/disputes/dispute-rules.ts` (mới) | bảng quy tắc + hàm `suggestResolution(scenario, booking)` |
| `admin/disputes/admin-disputes.service.ts` | thay `chargePenalty` bằng `settleFromDeposit`: trừ cọc trước (`deductSecurityDeposit`), phần còn lại ghi `excessAmount`, **không** trừ ví nếu không đủ; thêm `detail().suggestion` |
| `disputes/` (module mới cho Traveler/Provider, hiện chỉ có admin và staff) | `POST /bookings/:id/disputes`, `POST /disputes/:id/submissions`, `GET /disputes/mine` |
| `staff/staff-operations.service.ts` `escalate` | gắn `scenario`, `slaDueAt`, đưa các submission vào Dispute |
| `booking/overdue.service.ts` hoặc `disputes/sla.service.ts` (mới) | job quét hạn |
| `booking/booking.service.ts` `create` | chặn khi Traveler còn công nợ |
| `admin/disputes/...` export | endpoint xuất hồ sơ |

### Frontend
| Vị trí | Việc |
|---|---|
| `bookings/[id]/page.tsx` | nút "Khiếu nại" trong 48 giờ, form chọn tình huống + lời khai + ảnh; Provider có form tương tự ở trang đơn của Provider |
| Trang tranh chấp (cả hai bên) | tiến trình 3 bước, đếm ngược từng hạn, danh sách bằng chứng hai phía |
| `admin/04-disputes-refunds` | cột "Hạn xử lý" tô màu; khối "Gợi ý theo bảng quy tắc"; khối "Trừ cọc / vượt cọc"; nút "Xuất hồ sơ" |
| `staff/bookings/[id]` | form hòa giải có sẵn, bổ sung hiển thị submission của hai bên |

## 5. Nghiệm thu (đúng 5 tình huống trong biên bản)
- [ ] Hư hỏng nhẹ: Provider khiếu nại trong 48 giờ, Traveler phản hồi kèm ảnh, Staff hòa giải đạt, cọc bị trừ đúng số, phần còn lại hoàn.
- [ ] Hư hỏng nặng/mất: Admin quyết, cọc trừ hết, phần vượt hiện thành công nợ, Traveler bị chặn đặt mới, xuất được hồ sơ.
- [ ] Trả trễ: gợi ý đúng số ngày × giá ngày, trừ cọc.
- [ ] Khách không đến: tuân theo quy tắc đã chốt, hoàn đúng.
- [ ] Chủ đồ không giao: hoàn 100%, ghi nhận vi phạm.
- [ ] Khiếu nại sau 48 giờ bị từ chối với thông báo rõ.
- [ ] Admin quá 3 ngày làm việc: tô đỏ, có thông báo.
- [ ] Đơn tự bàn giao không đi qua Bước 1.
- [ ] Mọi quyết định có dòng trong audit log (đã có sẵn cơ chế `audit.log`).

## Trạng thái thực hiện (16/12/2026)

Đã làm, chưa commit (BE tsc sạch, FE tsc sạch; test mock pass, test cần DB chưa chạy):
- Schema `add_dispute_resolution`: `Dispute.scenario/respondByAt/slaDueAt/deductedFromDeposit/excessAmount/excessStatus`, bảng `DisputeSubmission`.
- `disputes/dispute-rules.ts`: 5 tình huống, gợi ý xử lý (trần hư hỏng nhẹ 30% giá trị, mất tới 100%, trả trễ theo ngày), `addWorkingDays`.
- Hai bên tự khiếu nại: `POST /bookings/:id/disputes`, nộp lời khai `POST /disputes/:id/submissions`, upload ảnh. Phải có ảnh, đúng giai đoạn, đúng bên, trong cửa sổ khiếu nại. Bên kia phản hồi (hoặc đồng ý) thì lên Admin ngay.
- Job mỗi giờ: quá 24h không phản hồi thì tự chuyển Admin; nhắc Admin khi còn dưới 24h và khi quá hạn 3 ngày làm việc.
- Admin kết luận: bồi thường trừ vào cọc (`deductSecurityDeposit`), phần vượt cọc ghi công nợ `OUTSTANDING` (sàn không thu hộ). Bỏ cách phạt trừ ví traveler. Admin đánh dấu đã trả hoặc miễn. Traveler còn công nợ bị chặn đặt đơn và checkout giỏ.
- Hồ sơ: Admin xem lời khai, ảnh, gợi ý quy tắc, in PDF. FE hai bên có `DisputePanel` ở trang đơn.
- Chưa làm: staff mở tranh chấp vẫn dùng form cũ (chỉ thêm hạn SLA); xuất hồ sơ dạng file riêng (hiện dùng in trình duyệt).
