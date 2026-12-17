# Ý 9 — Tiền cọc bảo đảm, giữ tiền chờ khiếu nại, giới hạn bồi thường

Ưu tiên: **P0**. Phase 1. Ước lượng: 4–5 ngày (đụng dòng tiền nên cần test kỹ). Mã use case đề xuất: `PAY-07`.

## 1. Câu hỏi của Hội đồng
Máy ảnh 20 triệu, khách chỉ đóng 1,5 triệu (tiền thuê + cọc), hợp đồng chỉ là checkbox. Chênh lệch bồi thường xử lý thế nào?

## 2. Vấn đề trong code hiện tại
- `Booking.depositAmount` = 30% của **tiền thuê** (`booking-price.util.ts`: `DEPOSIT_RATE = 0.3`). Đó là trả trước, không phải bảo đảm.
- `CommissionService.split` chia 100% `totalAmount` cho Provider/sàn/Staff ngay khi `COMPLETED`. Không còn đồng nào giữ lại cho bồi thường.
- `chargePenalty` trừ ví Traveler, báo lỗi nếu ví không đủ.
- Hợp đồng v2 có chữ ký tay (`travelerSignature`, `contentHash`) nhưng cách gọi trong report vẫn là "checkbox".

## 3. Thiết kế mới

### 3.1 Tách hai khoản
| Khoản | Bản chất | Hiện có? |
|---|---|---|
| Tiền thuê | Chia 30% trả trước + phần còn lại sau khi Provider duyệt. Thuộc về Provider/sàn/Staff | Có. **Giữ nguyên cột**, chỉ đổi nhãn FE thành "Trả trước" |
| **Tiền cọc bảo đảm** | Tính theo giá trị thiết bị, sàn giữ, hoàn lại nếu không khiếu nại | **Mới** |

Không đổi tên cột `depositAmount`. Lý do: nó được dùng ở `payments`, `refund`, `contracts`, `modify-booking`, `vouchers`, FE, báo cáo. Đổi tên rủi ro lớn mà không thêm giá trị demo. Thay vào đó: thêm cột mới `securityDeposit*` và sửa **nhãn hiển thị** "Tiền cọc" thành "Trả trước" ở FE/hợp đồng/thông báo. Ghi chú trong report: cột `depositAmount` giữ tên cũ vì lý do tương thích.

### 3.2 Công thức
```
securityDeposit = marketValue × deposit_rate(tier)      // D3: 15% / 20% / 25%
                  (marketValue null → 3 × giá thuê một ngày, D14)
```
Ví dụ: máy ảnh 20 triệu, mức CAO → cọc 5.000.000đ. Máy 3 triệu mức THẤP → 450.000đ.
Làm tròn lên 1.000đ. Có sàn tối thiểu 100.000đ.

### 3.3 Thời điểm thu
Gộp vào **bước trả nốt** (sau khi Provider duyệt, hạn 24 giờ), một lần thanh toán duy nhất:
```
Số tiền bước 2 = tiền thuê còn lại − voucher + cọc bảo đảm (+ phí kiểm định, xem ý 12)
```
Lý do: đỡ nặng lúc đặt chỗ (khách chưa biết Provider có duyệt không), và tái sử dụng được endpoint `POST /payments/bookings/:id/pay-rental` + job `balance-expiry` + 4 chốt chặn giao hàng đã làm. Provider chưa duyệt mà từ chối thì chưa thu cọc nên không có gì để hoàn.

### 3.4 Vòng đời tiền cọc
```
NONE → HELD (đã thu) → RELEASED (hoàn đủ)
                    → PARTIALLY_DEDUCTED (trừ một phần, hoàn phần còn lại)
                    → FORFEITED (trừ hết)
```
Quy tắc hoàn:
- Trả đồ xong, không ai khiếu nại hết `claim_window_hours` (48 giờ) → tự hoàn toàn bộ vào ví Traveler.
- Có khiếu nại → giữ nguyên tới khi Admin quyết (Phase 2).
- Hủy đơn trước bàn giao → hoàn 100% cọc (theo bảng hoàn tiền hiện có, cọc không bị phạt hủy).
- Hoàn luôn về **ví FlexTrip** (nhất quán với chính sách hiện tại "tiền hoàn về ví").

### 3.5 Giữ tiền Provider chờ hết thời gian khiếu nại
Hiện: `COMPLETED` → chia ngay. Mới:
- Trả đồ xác nhận → Booking vẫn `COMPLETED`, ghi `claimDeadlineAt = checkedOutAt + 48h`.
- `onBookingCompleted` đặt job `COMMISSION_SPLIT` với `delay = claim_window_hours` thay vì chạy ngay.
- Khi job chạy: nếu có Dispute chưa đóng → bỏ qua (không chia). Dispute `resolve()` đã gọi lại `onBookingCompleted` ở `admin-disputes.service.ts`, nên chia tiền chạy sau khi giải quyết (**cần verify** việc job lặp không chia hai lần: `split` đã idempotent theo `existing?.status === SETTLED`).
- Cùng job đó hoàn cọc nếu không có khiếu nại.

### 3.6 Giới hạn bồi thường (nói thẳng, ghi vào hợp đồng và UI)
- Sàn **chỉ bảo đảm trong phạm vi tiền cọc đang giữ**.
- Thiệt hại vượt cọc: xử lý theo hợp đồng điện tử đã ký (Traveler cam kết bồi thường theo giá trị thực tế). Hệ thống ghi nhận khoản vượt như "công nợ" (xem Phase 2) và cung cấp bộ hồ sơ để Provider đòi theo pháp luật. Sàn không đứng ra trả thay.
- Đồ mức CAO: UI khuyến nghị Traveler mua bảo hiểm (D13, tùy chọn). `Contract.insuranceOptIn` đã có sẵn trong schema.

### 3.7 Hợp đồng
- Gọi đúng tên: "hợp đồng điện tử có chữ ký tay" (đã có chữ ký chuột + hash nội dung). Rà lại toàn bộ chuỗi UI/thông báo/tài liệu còn chữ "checkbox".
- Thêm điều khoản vào `contract.content.ts` / `contracts.templates.ts`: số tiền cọc, quy tắc trừ cọc, quy tắc vượt cọc, thời hạn khiếu nại.

## 4. Thay đổi kỹ thuật

### 4.1 Schema (`npx prisma migrate dev --name add_security_deposit`)
```prisma
enum SecurityDepositStatus { NONE HELD RELEASED PARTIALLY_DEDUCTED FORFEITED }

model Booking {
  securityDeposit       Decimal               @default(0) @db.Decimal(12, 2)
  securityDepositStatus SecurityDepositStatus @default(NONE)
  securityDepositDeducted Decimal             @default(0) @db.Decimal(12, 2)
  claimDeadlineAt       DateTime?
}
model Payment {
  securityDepositPaid   Decimal @default(0) @db.Decimal(12, 2)   // đã thu thực tế
}
```
Cột tiền dùng `Decimal(12, 2)` vì giá trị thiết bị có thể trên 100 triệu (cột cũ `Decimal(10,2)` chỉ tới ~99,9 triệu, cần kiểm lại với `totalPrice`).

### 4.2 Backend
| File | Việc |
|---|---|
| `booking/booking-price.util.ts` | thêm `securityDepositOf(marketValue, tier, dailyPrice)` |
| `booking/booking.service.ts` `create` | tính và lưu `securityDeposit` lên Booking; trả trong `summary` để FE hiển thị |
| `payments/payments.service.ts` `payRental` | cộng cọc vào số tiền phải trả; ghi `securityDepositPaid`, `securityDepositStatus = HELD`, `claimDeadlineAt` để trống |
| `payments/payments.service.ts` `onBookingCompleted` | đặt `claimDeadlineAt`; đẩy job split/hoàn cọc có `delay` |
| `payments/payment.processor.ts` | job `COMMISSION_SPLIT` kiểm tra Dispute mở; sau split gọi `releaseSecurityDeposit` |
| `payments/refund.service.ts` | thêm `releaseSecurityDeposit(tx, bookingId, amount)` và `deductSecurityDeposit(...)`; tái dùng mẫu `refundDispute` |
| `payments/commission.service.ts` | tính hoa hồng trên **tiền thuê**, không gồm `securityDeposit` (hiện `totalAmount` chỉ gồm tiền thuê nên giữ nguyên, **cần test khẳng định**) |
| `payments/escrow.service.ts` | cọc đi qua escrow khi trả bằng ví; phần trả bằng PayOS ghi nhận để đối soát (xem mục 6) |
| `booking/booking.service.ts` `cancel` + `refund` | hoàn 100% cọc khi hủy trước bàn giao |
| `contracts/*` | thêm điều khoản cọc và đổi nhãn "Trả trước" |

### 4.3 Frontend
| Vị trí | Việc |
|---|---|
| `fe/src/app/(main)/bookings/new` và `[id]/page.tsx` | tách rõ 3 dòng: "Tiền thuê", "Trả trước (30%)", "Cọc bảo đảm (hoàn lại sau 48 giờ nếu không khiếu nại)". Hiện tại cả hai bước đang hiện là "cọc" |
| Trang chi tiết đơn | thẻ "Cọc bảo đảm": trạng thái, số tiền, đếm ngược `claimDeadlineAt`, nút "Khiếu nại" (Phase 2) |
| Trang listing | hiện "Cọc bảo đảm dự kiến: X đ" ngay trên trang listing để khách biết trước |
| Admin `05-transactions` | thêm dòng cọc bảo đảm đang giữ vào tổng quan dòng tiền |
| `fe/src/types/booking.ts`, `lib/api/payments.ts`, `hooks/usePayments.ts` | thêm field |

## 5. Bảng ví dụ để đưa vào demo và report
Đơn: máy ảnh 20.000.000đ (mức CAO), thuê 3 ngày × 600.000đ = 1.800.000đ.
| Khoản | Số tiền |
|---|---|
| Trả trước 30% tiền thuê | 540.000 |
| Trả nốt tiền thuê | 1.260.000 |
| Cọc bảo đảm (25% × 20 triệu) | 5.000.000 |
| Tổng khách đã đóng | 6.800.000 |
Hỏng nhẹ, Admin quyết bồi thường 800.000 → trừ cọc 800.000, hoàn 4.200.000. Mất máy (20 triệu) → trừ hết 5 triệu, 15 triệu còn lại thành công nợ theo hợp đồng.
Trả lời Hội đồng: số tiền sàn bảo đảm là 5 triệu, không phải 1,5 triệu và cũng không phải 20 triệu.

## 6. Rủi ro
- **Tiền đi qua PayOS không vào escrow** (đã ghi nhận trong `Payment_Flow_Report.md`, mục "số dư đóng băng có thể âm"). Cọc trả bằng PayOS khi hoàn về ví sẽ làm ví tăng mà không có escrow tương ứng. Cách xử lý đề xuất: coi mọi khoản hoàn cọc là nghĩa vụ của sàn, ghi `PlatformEscrow` tăng tương ứng khi thu cọc qua PayOS (một dòng `escrow.credit`). Phải làm trong phase này, nếu không tiền cọc PayOS sẽ lệch sổ.
- Job có `delay` 48 giờ: nếu Redis mất job thì không hoàn cọc/chia tiền. Thêm job quét định kỳ (mẫu `OverdueService`) lấy các đơn `COMPLETED` quá `claimDeadlineAt` mà chưa `SETTLED`.
- Đơn đang chạy (tạo trước khi nâng cấp) không có cọc: để `securityDepositStatus = NONE`, không phát sinh gì.

## 7. Nghiệm thu
- [ ] Tạo đơn máy ảnh 20 triệu: FE hiện đúng 3 khoản, cọc 5.000.000.
- [ ] Trả nốt bằng ví: ví bị trừ đủ (tiền thuê còn lại + cọc), `securityDepositStatus = HELD`.
- [ ] Trả nốt bằng PayOS: số tiền link PayOS đúng; escrow ghi nhận cọc.
- [ ] Trả đồ, không khiếu nại, sau 48 giờ (dùng nút "tua nhanh" ở demo, xem `99-demo-and-qa.md`): cọc về ví, Provider nhận tiền thuê.
- [ ] Trả đồ, có khiếu nại: tiền Provider và cọc **không** chạy.
- [ ] Hủy trước bàn giao: hoàn 100% cọc.
- [ ] Hoa hồng không tính trên cọc (so sánh `CommissionLedger` trước/sau).
- [ ] Test tự động cho `securityDepositOf`, hoàn cọc, split có delay, idempotent.

## 8. Trạng thái thực hiện (16/12/2026)

Đã làm, chưa commit, đã có test tự động chạy bằng mock (không cần DB):
- Schema: `Booking.securityDeposit/Status/Deducted`, `claimDeadlineAt`, `Payment.securityDepositPaid` (migration `add_security_deposit`).
- Công thức cọc (`security-deposit.util.ts`) dùng chung cho đặt đơn, giỏ hàng, đổi đơn. Cọc tính theo số lượng thuê.
- Thu cọc cùng bước trả nốt (`payRental`, ví và PayOS), cọc ghi `HELD`. Voucher phủ hết tiền thuê vẫn thu cọc.
- Chia tiền Provider và hoàn cọc chỉ chạy sau `claim_window_hours`, bị chặn khi còn tranh chấp mở; quét lại mỗi giờ để không mất job.
- Hoàn 100% cọc khi hủy đơn, khi tranh chấp kết thúc bằng hoàn tiền; cọc không đụng `refundedAmount` nên hoa hồng không đổi.
- Hợp đồng v2 có điều khoản cọc (chỉ cho đơn có cọc).
- FE: tách "Trả trước" và "Cọc bảo đảm", thẻ trạng thái cọc, ước tính cọc ở trang đặt đơn.

Khác với thiết kế ban đầu:
- **Không** thêm dòng escrow cho cọc trả bằng PayOS. Giữ đúng quy ước hiện có: chỉ tiền trả bằng ví mới vào escrow; hoàn cọc về ví chỉ trừ escrow khi cọc trả bằng ví. Cần nhóm xác nhận, vì ví khách tăng mà escrow không giảm với tiền PayOS (giống cách hoàn tiền hiện tại).
- `deductSecurityDeposit` (trừ cọc để bồi thường) để sang Phase 2, nơi nó được dùng.
- Dòng cọc ở Admin `05-transactions` chưa làm.
- Chưa sửa bug có sẵn: hoàn tiền khi huỷ đơn (`processCancellationRefund`) không trừ escrow phần tiền thuê trả bằng ví.
