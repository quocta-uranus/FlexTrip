# Ý 10 — Trả trễ ảnh hưởng đơn thuê kế tiếp

Ưu tiên: **P1** (ngày đệm, báo khách sau, phương án cho khách sau), **P2** (tự tính phạt, tự trừ cọc). Phase 5. Ước lượng: 4 ngày. Mã use case đề xuất: `OVD-06..09`.

## 1. Câu hỏi của Hội đồng
Khách trả thiết bị trễ làm ảnh hưởng đơn đặt kế tiếp của khách sau, hệ thống xử lý thế nào?

## 2. Đã có sẵn (đã đọc trong code, không làm lại)
Theo `OVERDUE-proposal.md` và `booking/overdue.*`:
- Quét 8:00 hằng ngày (`OverdueService`), thông báo một lần mỗi mốc cho Traveler, Provider, Staff, Admin.
- Nhãn "Quá hạn" ở màn đơn, mục "Quá hạn" cho Staff, bộ lọc cho Admin.
- Trả trễ từ **ngày thứ 3** thì nhắc Admin mở tranh chấp trả trễ (`LATE_RETURN_DISPUTE_DAYS = 3`).
- Gợi ý phạt `suggestLateFee`: số ngày trễ × giá một ngày, Admin duyệt.
- Chặn bàn giao sau ngày kết thúc thuê; `AUTO_START` đã bỏ qua nên đơn không tự sang "đang thuê" khi chưa bàn giao (**cần verify** bằng test ở nhánh `handleAutoStart`).

Phần còn thiếu, đúng như biên bản: ngày đệm, báo cho khách sau, cho khách sau chọn phương án, ghi mức phạt trong hợp đồng và trừ vào cọc.

## 3. Thiết kế

### 3.1 Ngày đệm giữa hai đơn (P1)
Hai đơn liên tiếp trên cùng thiết bị phải cách nhau ít nhất `rental_buffer_days` (D11, mặc định 1 ngày).

Cách làm đơn giản nhất và ít rủi ro: coi mỗi đơn **chiếm chỗ đến `endDate + buffer`** khi kiểm tra trùng lịch. Không đổi dữ liệu đơn, không đổi cách hiển thị ngày thuê của khách.

| File | Việc |
|---|---|
| `availability/availability.service.ts` | ở hai chỗ gọi `addOccupancy(start, end, qty)` (dòng ~204 và ~297), đổi thành `addOccupancy(start, end + buffer, qty)` cho `overlappingBookings`. Cart hold giữ nguyên hoặc cộng cùng đệm. **Cần verify** cách `end` được đếm (bao gồm hay loại trừ) trước khi cộng |
| Truy vấn `overlappingBookings` cùng file | mở rộng khoảng tìm thêm `buffer` ngày để không bỏ sót đơn sát biên |
| `booking/booking.service.ts` `create` | cùng logic khi tạo đơn (nếu không qua `availability.service`) |
| `modify-booking/*` | cùng logic khi đổi ngày |
| FE lịch chọn ngày | ngày đệm hiển thị "không khả dụng (chuẩn bị thiết bị)" để khách không thắc mắc |

Với số lượng `quantity > 1` thì đệm áp dụng theo công suất còn lại, vì `addOccupancy` đã tính theo `quantity`.

### 3.2 Phát hiện đơn bị ảnh hưởng (P1)
Mở rộng `OverdueService.scan()` (mỗi lần chạy, cho từng đơn `IN_PROGRESS` quá `endDate`):
- Tìm đơn kế tiếp cùng listing, trạng thái `CONFIRMED` hoặc `PENDING_APPROVAL`, có `startDate ≤ hôm nay + 1`.
- Đánh dấu `Booking.disruptionStatus = AFFECTED`, `disruptedByBookingId = đơn trễ`, `disruptionDeadlineAt = bây giờ + 24 giờ`.
- Thông báo ngay cho khách sau: "Thiết bị bạn đặt chưa được trả. Hãy chọn một trong ba phương án".
- Khi thiết bị trả muộn nhưng vẫn kịp trước ngày bắt đầu của khách sau (nhờ ngày đệm) thì **không** làm gì, đó là mục đích của đệm.

### 3.3 Ba phương án cho khách sau (P1)
| Phương án | Hành vi | Ghi chú kỹ thuật |
|---|---|---|
| Đổi thiết bị cùng loại | Gợi ý tối đa 3 listing cùng danh mục, cùng khu vực, giá tương đương, còn trống ở các ngày đó. Khách chọn → tạo đơn mới, chuyển phần đã trả sang đơn mới | Dùng `search`/`recommendations` lọc theo `category`, `location`, khoảng giá ±20%. Phần chênh giá: khách trả thêm hoặc được hoàn |
| Hoàn 100% | Hủy đơn, `cancelledBy = SYSTEM`, hoàn mọi khoản kể cả cọc và phí kiểm định, **không** áp phạt hủy | `cancel` + bảng hoàn tiền có sẵn, thêm nhánh `reason = LATE_RETURN_PREVIOUS` hoàn 100% |
| Nhận voucher | Hoàn tiền như trên, cộng voucher bù cho lần sau (ví dụ 10% giá trị đơn) | Dùng `vouchers` (`source`), nguồn tiền từ **khoản phạt của khách trả trễ** hoặc ngân sách `PromoBudget`. Nhóm chọn nguồn |
Hết 24 giờ khách sau chưa chọn: mặc định hoàn 100%, để không giữ chỗ của họ vô thời hạn.

### 3.4 Phạt trả trễ nằm trong hợp đồng và trừ vào cọc (P1 ghi hợp đồng, P2 tự trừ)
- Hợp đồng v2 (`contract.content.ts`): thêm điều khoản "trả trễ bị phạt = số ngày trễ × giá thuê một ngày; trễ quá 3 ngày được coi là vi phạm nghiêm trọng, mở tranh chấp".
- `suggestLateFee` đã đúng công thức; Phase 2 đã làm "trừ cọc". P2: khi Admin bấm "Áp dụng phạt trễ", trừ thẳng vào cọc bảo đảm của đơn trễ và (nếu đơn sau bị hủy) dùng phần phạt đó làm nguồn voucher bù.
- Cọc bảo đảm giữ lại cho đến khi đồ được trả; vì cửa sổ khiếu nại tính từ lúc trả (`claimDeadlineAt`), nên đơn trễ **không** tự hoàn cọc trong lúc chưa trả.

### 3.5 Không cho đơn tự chuyển "đang thuê" (P1, kiểm lại)
Đã bỏ `AUTO_START`. Việc cần làm chỉ là một test ghi lại hành vi này, tránh ai đó vô tình bật lại.

## 4. Schema (`npx prisma migrate dev --name add_booking_disruption`)
```prisma
enum DisruptionStatus { NONE AFFECTED SWAPPED REFUNDED VOUCHERED }
model Booking {
  disruptionStatus      DisruptionStatus @default(NONE)
  disruptedByBookingId  String?
  disruptionDeadlineAt  DateTime?
}
```

## 5. Frontend
| Vị trí | Việc |
|---|---|
| `bookings/[id]/page.tsx` (khách sau) | banner "Thiết bị đang được trả muộn" với ba nút phương án và đếm ngược 24 giờ; danh sách thiết bị thay thế |
| Provider | thấy đơn đang bị trễ ảnh hưởng đơn nào |
| Admin `11-bookings` | bộ lọc "Đơn bị ảnh hưởng"; gợi ý phạt trong tranh chấp (đã có) |
| Lịch chọn ngày | hiển thị ngày đệm |

## 6. Nghiệm thu
- [ ] Đặt hai đơn liên tiếp sát nhau: đơn thứ hai bị từ chối ở ngày đầu tiên nằm trong đệm.
- [ ] Hai đơn cách nhau đúng 1 ngày đệm: được chấp nhận.
- [ ] Đơn A trễ 2 ngày, đơn B bắt đầu trong ngày mai: B nhận thông báo, thấy 3 phương án.
- [ ] B chọn đổi thiết bị: đơn mới được tạo, tiền chuyển đúng.
- [ ] B chọn hoàn 100%: hoàn đủ mọi khoản, không phạt hủy.
- [ ] B không chọn trong 24 giờ: hoàn 100% tự động.
- [ ] Phạt trễ của A trừ vào cọc của A, có dòng trong audit log.
- [ ] Test: `AUTO_START` không chuyển trạng thái.
- [ ] Đơn A trễ nhưng B bắt đầu muộn hơn, không ảnh hưởng: không có thông báo thừa.

## 8. Trạng thái thực hiện (16/12/2026)

Đã làm (migration `add_booking_disruption`):
- **Ngày đệm** (`rental_buffer_days`, mặc định 1): `availability.service` coi mỗi đơn chiếm thêm các ngày đệm sau `endDate`, và đơn mới cũng phải chừa đệm trước đơn kế. Áp ở lịch công khai (ngày đệm hiện là "đã kín"), `checkAvailability`, `checkAvailabilityExcludingBooking` (đổi ngày) và truy vấn tìm kiếm trong `listings.service`. Giữ chỗ giỏ hàng không cộng đệm.
- **Phát hiện đơn bị ảnh hưởng**: `OverdueService.scan` gọi `DisruptionService.detect` cho đơn đang thuê quá ngày trả. Đơn kế tiếp cùng thiết bị (CONFIRMED hoặc PENDING_APPROVAL) bắt đầu muộn nhất vào ngày mai được đánh dấu AFFECTED, hạn 24 giờ, khách nhận thông báo. Đơn bắt đầu xa hơn không bị động đến.
- **Ba phương án** (`GET/POST /bookings/:id/disruption`): hoàn 100%, hoàn 100% kèm voucher 10% giá trị đơn (nguồn `PromoBudget` `late-return-compensation`, tăng đúng bằng voucher cấp), hoặc đổi thiết bị. Huỷ bằng `cancelledBy = SYSTEM` nên hoàn đủ mọi khoản kể cả cọc và phí kiểm định, không phạt huỷ. Nếu người thuê trước trả kịp thì đơn sau tự trở lại bình thường.
- **Hết 24 giờ chưa chọn**: job `disruption-expiry` tự hoàn 100%.
- **Phạt trễ**: hợp đồng v2 thêm điều khoản trả trễ. Phần trừ cọc đi qua tranh chấp `LATE_RETURN` của Phase 2 (Admin duyệt, trừ thẳng vào cọc).
- **Test**: `booking/__tests__/disruption.service.spec.ts` (12, gồm `AUTO_START` không đổi trạng thái), 6 test ngày đệm trong `availability-day-level.spec.ts`.
- **FE**: `DisruptionBanner` ở trang đơn của khách (đếm ngược, ba nút, danh sách thiết bị thay thế).

Chưa làm / khác plan:
- "Đổi thiết bị" hiện hoàn 100% rồi gợi ý tối đa 3 thiết bị cùng danh mục, khu vực, giá ±20%, còn trống; khách tự đặt lại. Chưa tự tạo đơn mới và chuyển tiền sang.
- Provider chưa thấy đơn đang bị ảnh hưởng, Admin `11-bookings` chưa có bộ lọc "Đơn bị ảnh hưởng".
- Chưa tự trừ phạt trễ khi Admin bấm "Áp dụng phạt trễ" ngoài luồng tranh chấp (P2).
- Ngày đệm chưa có chú thích riêng "chuẩn bị thiết bị" trên lịch.
