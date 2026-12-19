# Ý 3 — Thống nhất mô hình giao nhận: tự bàn giao hoặc có Staff

Ưu tiên: **P1**. Phase 3. Ước lượng: 4 ngày. Mã use case đề xuất: `HAND-01..03`.

## 1. Câu hỏi của Hội đồng
Mục I.6.2 nói không có đội giao nhận nội bộ, nhưng toàn hệ thống xoay quanh Staff đi bàn giao và nhận trả đồ.

## 2. Hiện trạng trong code
- `booking.constants.ts`: `throwProviderHandoverBlocked` chặn **mọi** bàn giao/nhận lại của Provider, kể cả khi chưa gán Staff. Mọi đơn bắt buộc Staff.
- `contracts.service.ts` (checkin dòng ~570, checkout dòng ~598): toàn bộ luồng check-in/check-out của Provider vẫn còn, chỉ bị chặn bằng hàm trên. Trang FE `bookings/[id]/checkin` và `checkout` cũng còn. **Đây là lợi thế**: chế độ tự bàn giao chủ yếu là mở lại đường đã có, thêm xác nhận hai chiều.
- `staff-operations.service.ts`: `confirmHandover/confirmReturn` có checklist bắt buộc, ảnh, kiểm tra chưa trả nốt, kiểm tra ngày.
- `AUTO_START` đã bỏ qua: đơn không tự sang IN_PROGRESS khi chưa bàn giao (một nửa của ý 10 đã xong).

## 3. Thiết kế mới

### 3.1 Cách nói thống nhất (dùng cho cả report, UI, demo)
> FlexTrip **không có đội xe giao hàng riêng**. Staff là **cộng tác viên kiểm định của sàn**: kiểm tra, chụp biên bản khi giao nhận các đơn có rủi ro cao. Provider không giao việc và không trả công cho Staff. Đơn rủi ro thấp được hai bên tự bàn giao có ảnh và biên bản.

### 3.2 Quy tắc chọn chế độ
`HandoverMode = SELF | STAFF`, quyết định **một lần** khi Provider duyệt đơn (lúc đó đã biết hết các dữ kiện), lưu vào `Booking.handoverMode`.

```
STAFF nếu thỏa BẤT KỲ điều kiện:
  - mức giá trị của thiết bị từ TRUNG BÌNH trở lên     (D1: ≥ 5 triệu)
  - Traveler chưa có đơn hoàn thành nào                  (D6, có thể tắt bằng config)
  - Traveler đang có tranh chấp mở hoặc công nợ          (Phase 2)
  - Admin đánh dấu thủ công "bắt buộc kiểm định"
Ngược lại: SELF
```
Hàm `decideHandoverMode(booking, traveler, listing, cfg)` đặt ở `be/src/modules/booking/handover-mode.util.ts`, có test cho từng nhánh. Phải quyết **trước** khi thu phí kiểm định (ý 12), vì phí chỉ có ở chế độ STAFF.

Khi khách tự đến lấy (`deliveryMethod = PICKUP`): SELF thì tự bàn giao tại chỗ, không phí Staff. STAFF thì Staff có mặt tại điểm hẹn, phí thấp hơn đi giao tận nơi (D7).

### 3.3 Luồng SELF (hai chiều, để biên bản đủ giá trị làm bằng chứng)
Bàn giao:
1. Provider upload ≥3 ảnh tình trạng + tick checklist (dùng lại `checkIn` của `contracts.service`).
2. Traveler xác nhận đã nhận trong app, xem được ảnh và checklist, tick "đúng như mô tả" hoặc "có sai lệch" (kèm ảnh).
3. Cả hai xác nhận → `IN_PROGRESS`, `checkedInAt`. Một bên không xác nhận sau 24 giờ → nhắc, sau đó Admin xử lý (vào danh sách "quá hạn bàn giao" đã có).
Trả đồ:
1. Traveler upload ≥1 ảnh lúc trả.
2. Provider xác nhận đã nhận lại, ghi tình trạng.
3. Hai bên xác nhận → `COMPLETED` và mở cửa sổ khiếu nại 48 giờ (Phase 1).
Nếu hai bên không thống nhất ở bước xác nhận: không chuyển trạng thái, mở khiếu nại ngay, đi thẳng Bước 2 (Admin).

### 3.4 Luồng STAFF
Giữ nguyên hiện tại (Admin gán Staff, `confirmHandover/confirmReturn`). Chỉ đổi: Admin chỉ phải gán Staff cho đơn có `handoverMode = STAFF`, và danh sách gán chỉ liệt kê các đơn đó.

### 3.5 Quy tắc giữ nguyên trong mọi chế độ
- Chưa trả nốt tiền (kể cả cọc bảo đảm từ Phase 1) thì không bàn giao.
- Chỉ bàn giao trong khoảng ngày thuê.
- Mọi ảnh gắn timestamp phía server, không sửa được sau khi lưu.
- Cọc bảo đảm vẫn thu như nhau ở cả hai chế độ.

## 4. Thay đổi kỹ thuật

### Schema (`npx prisma migrate dev --name add_handover_mode`)
```prisma
enum HandoverMode { SELF STAFF }
model Booking {
  handoverMode         HandoverMode?       // null tới khi Provider duyệt
  handoverTravelerAckAt DateTime?
  returnProviderAckAt  DateTime?
  requireStaffOverride Boolean @default(false)   // Admin ép Staff
}
```

### Backend
| File | Việc |
|---|---|
| `booking/handover-mode.util.ts` (mới) | `decideHandoverMode` |
| `booking/booking.service.ts` `approve` | gọi hàm trên, lưu `handoverMode`; mode SELF thì **không** đưa vào hàng chờ gán Staff |
| `booking/booking.constants.ts` | `throwProviderHandoverBlocked` chỉ chặn khi `handoverMode = STAFF`; SELF thì cho qua |
| `contracts/contracts.service.ts` | checkin/checkout: với SELF, Provider upload ảnh nhưng chưa đổi trạng thái; thêm `acknowledgeHandover` (Traveler) và `acknowledgeReturn` (Provider) là bước chuyển trạng thái |
| `admin/staff/admin-staff-bookings.service.ts` | auto-assign và danh sách chỉ lấy `handoverMode = STAFF`; từ chối gán Staff cho đơn SELF (hoặc cho đổi sang STAFF kèm lý do) |
| `staff/staff-operations.service.ts` | không đổi logic, chỉ đảm bảo đơn SELF không xuất hiện |
| `booking/overdue.*` | đơn SELF quá hạn: thông báo hai bên, Admin xử lý như hiện nay |

### Frontend
| Vị trí | Việc |
|---|---|
| `bookings/[id]/page.tsx` + `checkin`, `checkout` | thẻ "Hình thức bàn giao": "Tự bàn giao" hoặc "Có nhân viên kiểm định" kèm lý do ("đồ giá trị trên 5 triệu", "đơn đầu tiên của bạn") |
| Traveler | màn xác nhận nhận đồ (xem ảnh Provider, tick đúng/sai lệch) |
| Provider | màn xác nhận nhận lại đồ |
| Admin `10-staff-management` / `11-bookings` | cột "Hình thức", nút "Bắt buộc kiểm định" |
| Trang tạo đơn | hiển thị trước dự kiến "Có thể cần nhân viên kiểm định, phí X đ" (ý 12) |

## 5. Nghiệm thu
- [ ] Đơn đồ 3 triệu, khách đã có đơn hoàn thành: SELF, hai bên xác nhận, không có Staff nào được gán, không thu phí kiểm định.
- [ ] Đơn đồ 8 triệu: STAFF, Admin gán được, Provider không tự bàn giao được (thông báo đúng).
- [ ] Đơn đồ 3 triệu nhưng khách mới: STAFF (và tắt cấu hình thì thành SELF).
- [ ] SELF mà Traveler báo "sai lệch": không sang IN_PROGRESS, mở khiếu nại.
- [ ] SELF mà một bên không xác nhận 24 giờ: có nhắc, rồi vào danh sách quá hạn.
- [ ] Chưa trả nốt/chưa nộp cọc: cả hai chế độ đều chặn.
- [ ] Tài liệu, UI, thông báo không còn câu nào bảo "mọi đơn đều có Staff" hay "không có Staff".

## Trạng thái thực hiện (16/12/2026)

Đã làm, chưa commit (tsc BE và FE sạch; 18 test mock mới pass):
- Migration `add_handover_mode`: `Booking.handoverMode/handoverReason/handoverSubmittedAt/requireStaffOverride`.
- `decideHandoverMode` quyết định khi Provider duyệt đơn (trong `providerSign`): STAFF nếu giá trị từ mức trung bình, khách đang tranh chấp hoặc nợ, hoặc Admin ép. Khách chưa có đơn hoàn thành chỉ bắt buộc Staff khi Admin bật `staff_required_new_traveler` (mặc định tắt, xem `docs/INSPECTION-FEE-DEFENSE.md`). Còn lại SELF. Đơn cũ không có chế độ vẫn chạy như trước (cần Staff).
- SELF: Provider gửi ≥3 ảnh (`PATCH /contracts/booking/:id/checkin`, CCCD không còn bắt buộc), Traveler xác nhận hoặc báo sai lệch (`PATCH .../handover-ack`). Sai lệch thì đơn giữ CONFIRMED và tranh chấp lên Admin ngay. Trả đồ: Traveler gửi ảnh, Provider bấm xác nhận nhận lại, đơn COMPLETED và chạy cửa sổ khiếu nại 48 giờ. Hư hỏng sau đó khiếu nại qua Phase 2.
- Mọi điều kiện bàn giao giữ nguyên: đúng khoảng ngày, đã trả nốt tiền và cọc.
- Admin: hàng chờ gán Staff chỉ liệt kê đơn STAFF; gán Staff cho đơn SELF bị từ chối; `POST /admin/bookings/:id/require-staff` ép đơn sang STAFF (có lý do, thông báo hai bên). Trang Admin 11-bookings hiện hình thức bàn giao và nút ép.
- Chưa làm: nhắc riêng sau 24 giờ khi một bên chưa xác nhận (hiện chỉ có luồng quá hạn bàn giao sẵn có); chat trực tiếp Traveler với Provider cho đơn SELF (chat hiện chỉ với Staff); chưa rà lại câu chữ "mọi đơn đều có Staff" trong toàn bộ UI và report.
