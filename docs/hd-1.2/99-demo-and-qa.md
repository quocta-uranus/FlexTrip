# Phase 6 — Demo, dữ liệu mẫu và kiểm thử toàn luồng

Ưu tiên: **P0** (phải xong trước ngày bảo vệ). Ước lượng: 3 ngày, trong đó 1 ngày dự phòng sửa lỗi. Chỉ bắt đầu khi Phase 1 và Phase 2 đã chạy, các phase sau thêm dần vào kịch bản.

Nguyên tắc: Hội đồng hỏi bằng tình huống thật, nên demo phải **trả lời đúng tình huống họ hỏi** bằng chính hệ thống, không trình bày bằng slide.

## 1. Công cụ phục vụ demo

### 1.1 "Tua thời gian" (bắt buộc)
Cửa sổ khiếu nại 48 giờ, 24 giờ chờ duyệt, quá hạn 3 ngày không thể đợi thật. Thêm endpoint chỉ bật ở môi trường không phải production, ví dụ `POST /dev/bookings/:id/fast-forward { hours }` (chỉ khi `NODE_ENV !== 'production'` **và** bật cờ `DEMO_TOOLS=true`):
- đẩy lùi `claimDeadlineAt`, `balanceDueAt`, `disruptionDeadlineAt`, `slaDueAt`, `checkedOutAt` theo số giờ;
- chạy ngay job tương ứng (`COMMISSION_SPLIT`, quét quá hạn).
Phải tắt ở bản deploy VPS (`docs/VPS-DEPLOYMENT.md`). Ghi vào checklist deploy.

### 1.2 Seed dữ liệu mẫu
Tạo `be/prisma/seed-hd12.ts` (theo mẫu `seed-admin.ts`, `seed-loyalty.ts`; thêm `npm run seed:hd12`), idempotent:
| Dữ liệu | Mục đích |
|---|---|
| Provider P1 với 3 listing: ba lô 450.000đ/ngày (mô tả thiết bị 2 triệu, mức THẤP); GoPro (8 triệu, TRUNG BÌNH); máy ảnh Sony (20 triệu, CAO, đã có hồ sơ cam kết và Admin duyệt) | ba mức giá trị |
| Traveler T1 **đã có 3 đơn hoàn thành** | demo luồng tự bàn giao (SELF) |
| Traveler T2 **mới** (0 đơn) | demo bắt buộc Staff |
| Traveler T3 để làm "khách sau" trong ý 10 | đơn liền kề |
| Staff S1 khu vực Đà Nẵng, 1 Admin, 1 ví đã nạp tiền cho từng Traveler | |
| 1 listing thứ hai cùng danh mục, còn trống | đích của "đổi thiết bị cùng loại" |
Nhớ đặt `marketValue` cho mọi listing mẫu, kể cả các listing đang có (script backfill cho dữ liệu cũ, xem D14).

## 2. Kịch bản demo theo từng câu hỏi của Hội đồng

### K1. "Máy ảnh 20 triệu, khách chỉ đóng 1,5 triệu" (ý 9, ý 4) — kịch bản chính
1. T2 đặt Sony 20 triệu 3 ngày. Màn hình hiện: tiền thuê, trả trước, **cọc bảo đảm 5.000.000**, phí kiểm định.
2. Provider duyệt; T2 trả nốt (ví). Cho thấy ví bị giữ, `HELD`.
3. Staff bàn giao (checklist + ảnh); T2 ký xác nhận.
4. Staff nhận lại, máy bị trầy. Provider mở khiếu nại trong 48 giờ, T2 phản hồi kèm ảnh, Staff hòa giải **không đạt**, escalate.
5. Admin mở tranh chấp: thấy ảnh hai thời điểm, hồ sơ cam kết, **gợi ý theo bảng quy tắc**, quyết định trừ 800.000 vào cọc, hoàn 4.200.000.
6. "Tua" 48 giờ: Provider nhận tiền thuê; xem lịch sử ví cho thấy cọc hoàn.
7. Biến thể "mất máy 20 triệu": cọc trừ hết 5 triệu, còn 15 triệu hiện thành công nợ, T2 bị chặn đặt đơn, bấm "Xuất hồ sơ".
**Câu chốt:** sàn bảo đảm trong phạm vi 5 triệu cọc; phần vượt xử lý theo hợp đồng điện tử đã ký.

### K2. "Staff là ai, 7.000đ có khả thi?" (ý 3, ý 12)
1. T1 (khách quen) thuê ba lô 450.000đ → **SELF**, không Staff, không phí kiểm định. Bàn giao hai chiều bằng ảnh.
2. T2 (khách mới) thuê cùng ba lô → **STAFF**, phí kiểm định hiện rõ.
3. Mở Admin `05-transactions` tab Hoa hồng: Staff đơn 450.000đ nhận 59.000đ (A + B), đơn Sony nhận 470.000đ (A + B + C). Provider vẫn 90%.
4. Mở `/staff` thu nhập dự kiến của Staff, chỉ hiện sau khi hoàn tất hai lượt.

### K3. "Trả trễ ảnh hưởng đơn sau" (ý 10)
1. T1 thuê GoPro, ngày kết thúc 10/12. T3 đặt GoPro từ 11/12. Cho thấy hệ thống **từ chối** nếu T3 đặt ngay 10/12 (ngày đệm).
2. "Tua" qua 10/12 mà T1 chưa trả. Chạy quét quá hạn: T3 nhận thông báo, thấy ba phương án.
3. T3 chọn "đổi thiết bị cùng loại": đơn mới tạo, tiền chuyển.
4. Admin mở tranh chấp trả trễ, phạt đúng "số ngày trễ × giá ngày", trừ vào cọc của T1.

### K4. "Hai bên xung đột thì ai xử lý, bao lâu?" (ý 4)
Chạy lại bước 4–5 của K1 nhưng **cho thấy đồng hồ**: hạn khiếu nại 48 giờ, hạn phản hồi 24 giờ, hạn Admin 3 ngày làm việc; tua quá hạn để thấy đỏ + nhắc.

## 3. Kiểm thử

### 3.1 Test tự động (bắt buộc cho phần tiền)
Lưu ý hiện trạng: `npm test` ở BE đang 231 pass / 205 fail do thiếu `TEST_DATABASE_URL` (theo `Payment_Flow_Report.md`). Trước khi bắt đầu Phase 1 cần dựng DB test, nếu không các test mới của phần tiền không chạy được.
- `securityDepositOf`, `valueTierOf`, `decideHandoverMode`, `staffEarnings`, `suggestResolution`, đệm ngày: **thuần hàm, không cần DB**, viết trước.
- Đối soát tiền: với mỗi kịch bản (không khiếu nại, hỏng nhẹ, mất, hủy, trễ), tổng tiền khách đóng = Provider + sàn + Staff + cọc hoàn + phí hoàn. Đây là test quan trọng nhất của đợt này.
- Idempotent: chạy job `COMMISSION_SPLIT` hai lần không chia hai lần; resolve tranh chấp hai lần bị từ chối (đã có `DISPUTE_CLOSED`).

### 3.2 Kiểm thử bằng tay trên trình duyệt
Hiện chưa có bằng chứng giao diện đã được kiểm trên trình duyệt (`Payment_Flow_Report.md`, mục "Chưa kiểm chứng"). Cần chạy K1–K4 từ đầu đến cuối bằng tay ít nhất một lần (có thể nhờ Claude chạy bằng browser tool).

### 3.3 Kiểm thử trước ngày bảo vệ
- [ ] Chạy K1–K4 hai lần liên tiếp trên máy sẽ dùng để demo, bằng dữ liệu seed sạch.
- [ ] Có sẵn script `reset-demo` đưa dữ liệu về trạng thái ban đầu trong dưới 1 phút.
- [ ] Quay video dự phòng cho K1 và K3 phòng khi mạng hoặc PayOS lỗi.
- [ ] Demo dùng ví FlexTrip là chính (không phụ thuộc PayOS); PayOS chỉ cho một lần nạp ví cho thấy cổng thật.
- [ ] Tắt `DEMO_TOOLS` ở bản deploy thật, nhưng bật ở máy demo.

## 4. Đồng bộ với report (không làm trong plan này, chỉ nhắc để không lệch)
Sau khi code xong, các câu sau trong report phải khớp với sản phẩm: mô hình giao nhận (I.6.2, ý 3 và 11), "hợp đồng điện tử có chữ ký" thay "checkbox", số liệu cọc/hoa hồng/thời hạn lấy từ `SystemConfig`. Ghi lại tham số mặc định đã chốt ở `00-decisions-and-foundation.md` để report và hệ thống không lệch nhau.

## 5. Trạng thái thực hiện (16/12/2026)

Đã làm:
- **Seed demo** `be/prisma/seed-hd12.ts` (`npm run seed:hd12`, cũng là `npm run reset:demo`): chạy lại nhiều lần được, mỗi lần đưa dữ liệu về trạng thái ban đầu (xoá mọi đơn trên 4 thiết bị demo, kể cả đơn tạo lúc diễn thử). Tạo Provider P1, Traveler T1 (đã có 3 đơn hoàn thành), T2 (mới), T3, Staff S1; mỗi Traveler có ví 50.000.000đ. Thiết bị: ba lô 450.000đ (2 triệu, THẤP), GoPro (8 triệu, TRUNG BÌNH), Sony A7 IV (20 triệu, CAO, đã có hồ sơ cam kết và đã duyệt), Action cam thứ hai cùng danh mục và khu vực làm đích "đổi thiết bị". Mật khẩu chung `Demo@123456` (đổi bằng `SEED_DEMO_PASSWORD`). Admin dùng `npm run seed:admin`. Đã chạy hai lần liên tiếp trên DB dev, không lỗi.
- **Tua thời gian** `POST /dev/bookings/:id/fast-forward { hours?, days? }` (Admin, chỉ khi `DEMO_TOOLS=true` và `NODE_ENV` khác production). Đẩy lùi hạn khiếu nại, trả nốt, chọn phương án, phản hồi và SLA tranh chấp theo `hours`; đẩy lùi ngày thuê theo `days` để giả lập quá hạn trả. Sau đó chạy ngay quét quá hạn, quét SLA tranh chấp, tự hoàn đơn bị ảnh hưởng nếu hết hạn, và chia hoa hồng cùng hoàn cọc nếu đơn đã hoàn thành, hết cửa sổ khiếu nại và không còn tranh chấp. Mặc định `DEMO_TOOLS=false` trong `env.example`.
- Test: `dev-tools.service.spec.ts` (3, cờ bật tắt). Đối soát tiền nằm trong `payments/__tests__/staff-commission.spec.ts`, `security-deposit.spec.ts`, `deduct-deposit.spec.ts`.

Checklist deploy: KHÔNG đặt `DEMO_TOOLS=true` trên VPS (`docs/VPS-DEPLOYMENT.md`). Chỉ bật ở máy demo.

Cách chạy từng kịch bản (đã khớp với code hiện có):
- **K1**: T2 đặt Sony 3 ngày, Provider duyệt, T2 trả nốt (cọc + phí kiểm định), Admin gán S1, S1 bàn giao và nhận lại; Provider mở khiếu nại trong 48 giờ, T2 phản hồi, Admin xem gợi ý, trừ cọc. Gọi `fast-forward {hours:48}` để Provider nhận tiền và xem ví hoàn cọc. Biến thể mất máy: Admin chọn "mất", phần vượt cọc thành công nợ, T2 bị chặn đặt đơn.
- **K2**: T1 thuê ba lô cho ra SELF (không phí), T2 thuê cho ra STAFF (phí 50.000đ). Sau khi chia, tab Hoa hồng ở Admin `05-transactions` tách A/B/C.
- **K3**: T1 thuê GoPro đến ngày D; T3 đặt thử ngày D thì bị từ chối (ngày đệm), đặt D+2 thì được. Gọi `fast-forward {days}` để T1 quá hạn; T3 nhận thông báo và chọn phương án.
- **K4**: lặp K1 và mở hồ sơ tranh chấp Admin để xem hạn phản hồi 24 giờ và hạn 3 ngày làm việc; `fast-forward {hours:25}` để thấy tự lên Admin.

Chưa làm:
- Chưa chạy K1–K4 trên trình duyệt (chưa có bằng chứng giao diện, chưa quay video dự phòng).
- Chưa có test đối soát tổng tiền cho toàn chuỗi (không khiếu nại, hư nhẹ, mất, hủy, trễ) chạy trên DB thật vì thiếu `TEST_DATABASE_URL`.
- Endpoint tua thời gian chưa được thử khi chạy app thật: cổng 3001 đang do một tiến trình khác của bạn dùng (`dist/main` đã build trước đó, không có module mới), nên tôi không khởi động lại. Cần build lại và chạy với `DEMO_TOOLS=true`.
