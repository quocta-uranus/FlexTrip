# Phí kiểm định: nghiệp vụ, phương án và cách bảo vệ trước hội đồng

Tài liệu nội bộ cho cả team. Mục đích: ai cũng giải thích được vì sao khách phải trả phí kiểm định, hệ thống xử lý thế nào, và trả lời ra sao khi hội đồng hỏi.

## 1. Vấn đề

Ở kịch bản test, khách thuê máy ảnh phải thanh toán:

| Khoản | Số tiền |
|---|---|
| Tiền thuê | 3.150.000 |
| Cọc bảo đảm (hoàn lại) | 5.000.000 |
| Phí kiểm định | 110.000 |
| **Tổng** | **8.260.000** |

Câu hỏi của team: vì sao bắt khách trả thêm 110.000 khi máy đã trị giá vài chục triệu, và khách có chịu trả không.

> Về con số: 110.000 là kết quả với cấu hình của môi trường test hôm đó. Cấu hình mặc định trong code cho mức thấp hơn: lấy tại nơi 2 × 25.000 = **50.000**, giao tận nơi 2 × 40.000 = **80.000**. Mọi con số phí trong tài liệu này là ví dụ, con số thật phụ thuộc cấu hình `system-config`.

## 2. Nghiệp vụ hiện tại

### 2.1. Phí kiểm định là gì

Là tiền công nhân viên kiểm định (Staff) của FlexTrip, **không phải doanh thu của nền tảng**. Staff có mặt khi giao và khi nhận lại thiết bị, kiểm tra tình trạng và lập biên bản. Staff không thu hộ tiền thuê hay tiền cọc.

Công thức (`be/src/modules/payments/staff-earnings.util.ts`):

```
Phí kiểm định = A + C
A = tiền công mỗi lượt × 2 lượt (bàn giao và nhận lại)
C = phụ phí đồ giá trị cao (chỉ khi thiết bị thuộc nhóm HIGH), có trần
```

- Tiền công mỗi lượt lấy từ cấu hình `staff_fee_per_trip_meet` (gặp trực tiếp, mặc định 25.000) hoặc `staff_fee_per_trip_delivery` (giao tận nơi, mặc định 40.000).
- C = `staff_fee_high_value_pct` (mặc định 0,3%) × giá thị trường, tối đa `staff_fee_high_value_cap` (mặc định 300.000).
- Với đơn ở ví dụ, máy thuộc nhóm MID nên C = 0 và toàn bộ phí là A.

### 2.2. Khi nào phát sinh phí

Phí chỉ phát sinh khi hệ thống quyết định đơn cần Staff. Quyết định này không do khách chọn mà dựa trên rủi ro (`be/src/modules/booking/handover-mode.util.ts`), kiểm tra theo thứ tự:

1. Admin chỉ định Staff cho đơn.
2. Thiết bị thuộc nhóm giá trị MID hoặc HIGH (ngưỡng nằm trong `value_tier_mid`, `value_tier_high`).
3. Khách đang có tranh chấp mở hoặc còn nợ bồi thường.
4. Đơn đầu tiên của khách, **chỉ khi Admin bật** `staff_required_new_traveler`. Mặc định tắt (xem mục 3).
5. Còn lại: hai bên tự bàn giao có ảnh và biên bản. **Phí kiểm định = 0.**

Mỗi trường hợp có một dòng lý do (`handoverReason`) lưu cùng đơn.

### 2.3. Thu và hoàn phí

| Tình huống | Xử lý | Code |
|---|---|---|
| Phí thu cùng lần "trả nốt" sau khi chủ máy duyệt | Nằm ngoài escrow tiền thuê | `payments.service.ts` |
| Staff làm xong | Staff nhận đủ phí | `commission.service.ts` |
| Không có Staff bàn giao | Hoàn đủ cho khách | `commission.service.ts` |
| Đơn bị huỷ | Hoàn đủ, chỉ hoàn một lần nhờ cơ chế claim trên `inspectionFeePaid` | `refund.service.ts` |

## 3. Vấn đề phát hiện khi rà soát và cách đã xử lý

### 3.1. Lỗi nghiệp vụ

Luật cũ: khách chưa có đơn hoàn thành thì luôn phải có Staff, cờ `staff_required_new_traveler` mặc định **bật**.

Do MID và HIGH đã bị bắt buộc Staff từ bước 2, luật "khách mới" thực tế chỉ còn tác động lên **đồ giá trị thấp**. Hậu quả: khách mới thuê một món đồ 50.000 đồng/ngày vẫn phải trả phí kiểm định (mặc định 50.000 nếu lấy tại nơi, 80.000 nếu giao tận nơi), bằng hoặc nhiều hơn cả tiền thuê một ngày. Đây là ca hội đồng dễ bắt nhất.

### 3.2. Các phương án đã cân nhắc

| | Nội dung | Ưu điểm | Nhược điểm | Quyết định |
|---|---|---|---|---|
| A | Giữ nguyên luật, chỉ hiển thị rõ lý do và phí | Làm nhanh | Ca đồ rẻ vẫn bị thu phí | Làm, kết hợp với B |
| B | Khách mới không còn bị ép Staff khi đồ giá trị thấp | Loại bỏ ca vô lý, đổi rất ít code | Mất một lớp kiểm soát khách mới ở đồ rẻ | **Đã làm** |
| C | Với đơn MID, khách chọn: dùng Staff hoặc tự bàn giao với cọc cao hơn | Giải quyết quyền tự quyết của khách | Đụng luồng booking, hợp đồng, hoàn tiền, test; rủi ro hồi quy sát ngày bảo vệ | Chưa làm, ghi vào hướng phát triển |

### 3.3. Đã sửa gì trong code (B + A)

**B: luật bàn giao**
- `be/src/modules/system-config/config-registry.ts`: mặc định `staff_required_new_traveler` đổi từ 1 sang 0, mô tả cập nhật. Công tắc vẫn giữ để Admin bật lại khi cần siết chặt.
- Vì `readConfig` rơi về giá trị mặc định khi DB chưa có dòng cấu hình, môi trường nào chưa từng chỉnh cờ này sẽ áp dụng luật mới ngay.
- **Lưu ý khi deploy:** nếu môi trường nào đã lưu giá trị 1 trong bảng `system_config` thì phải vào trang cấu hình Admin để đặt lại về 0.
- Lưu ý: đơn đã duyệt trước khi sửa giữ nguyên `handoverMode` và `inspectionFee` đã chốt, không bị đổi.

**A: hiển thị**
- `fe/src/app/(main)/bookings/[id]/page.tsx`:
  - Dưới dòng "Phí kiểm định" trong bảng chi phí có thêm lý do cần nhân viên và câu "hoàn lại nếu đơn bị huỷ hoặc không có nhân viên bàn giao".
  - Ở khung nhắc "trả nốt" cũng hiện lý do và điều kiện hoàn phí.
  - Chỉ hiển thị khi phí kiểm định lớn hơn 0 và đơn có `handoverReason`.

**Test**
- `be/src/modules/booking/__tests__/handover-mode.util.spec.ts`: thêm các ca
  - khách mới + đồ giá trị thấp: tự bàn giao;
  - khách mới + MID: vẫn có Staff;
  - Admin bật cờ: đồ giá trị thấp cũng có Staff.
- Đã chạy: 7/7 test pass, `tsc` FE không lỗi. Kết quả chạy thật trên giao diện ở mục 3.4.

**Tài liệu cũ đã chỉnh cho khớp:** `docs/hd-1.2/03-handover-modes.md`, `docs/hd-1.2/00-decisions-and-foundation.md`.

### 3.4. Kết quả chạy thử trên localhost (18/12/2026)

Dùng dữ liệu demo `be/prisma/seed-hd12.ts`: khách mới T2 (chưa có đơn hoàn thành), chủ máy P1, ví demo. Cờ `staff_required_new_traveler` ở mặc định mới (0).

| Ca | Thiết bị | Kết quả |
|---|---|---|
| 1. Khách mới + đồ giá trị thấp | Ba lô 2.000.000 (LOW) | Tự bàn giao. Lý do: "Thiết bị giá trị thấp, hai bên tự bàn giao có ảnh và biên bản". **Không có phí kiểm định.** |
| 2. Khách mới + đồ giá trị trung bình | GoPro 8.000.000 (MID), lấy tại nơi | Có Staff. Phí kiểm định **50.000** (2 × 25.000, C = 0). Hiện dòng "Lý do cần nhân viên: Thiết bị có giá trị cao. Hoàn lại nếu đơn bị huỷ hoặc không có nhân viên bàn giao." |

Ca 2, khung "trả nốt" của khách: tổng 2.490.000 = 840.000 (tiền thuê còn lại) + 1.600.000 (cọc bảo đảm) + 50.000 (phí kiểm định), kèm câu giải thích lý do và điều kiện hoàn phí.

Chưa chạy trên giao diện: huỷ đơn để xem hoàn phí, bật cờ khách mới, và đồ nhóm HIGH có phụ phí C. Ba ca này mới có unit test (hoàn phí, luật bàn giao), chưa có kiểm tra bằng tay.

## 4. Câu trả lời mẫu (30 giây)

> "Hệ thống phân loại rủi ro của từng đơn. Đồ giá trị thấp thì hai bên tự bàn giao có ảnh và biên bản, phí kiểm định bằng 0. Chỉ khi đồ có giá trị từ mức trung bình trở lên, hoặc khách có tranh chấp hoặc công nợ, hoặc Admin chỉ định, hệ thống mới bắt buộc nhân viên kiểm định. Khách thấy rõ lý do ngay lúc thanh toán. Phí này là tiền công của nhân viên, không phải doanh thu của nền tảng. Nếu không có nhân viên bàn giao hoặc đơn bị huỷ thì hoàn đủ."

Ba ý cốt lõi cần nhớ: **rủi ro cao mới tốn phí, phí minh bạch, phí hoàn lại được.**

## 5. Câu hỏi hội đồng có thể hỏi và hướng trả lời

**Q1. Tại sao bắt khách trả phí kiểm định (ví dụ 110.000)?**
Đây là chi phí dịch vụ kiểm định, chỉ kích hoạt khi rủi ro đủ cao. Với đơn 8.260.000 thì khoản 110.000 chiếm khoảng 1,3%; với cấu hình mặc định (50.000) còn thấp hơn. Khách được lợi trực tiếp vì có biên bản tình trạng máy lúc nhận và lúc trả, giảm nguy cơ bị trừ cọc oan.

**Q2. Máy vài chục triệu mà chỉ thu một khoản phí nhỏ, có đủ bảo vệ không?**
Phí này không phải bảo hiểm. Nó trả công cho việc kiểm định và lập biên bản. Bảo vệ tài chính nằm ở khoản cọc bảo đảm và quy trình tranh chấp. Biên bản của Staff là bằng chứng để xử lý cọc đúng.

**Q3. Sao không để chủ máy hoặc nền tảng chịu phí?**
- Trừ vào chủ máy thì họ tăng giá hoặc rời nền tảng.
- Nền tảng chịu thì lỗ ở chính các đơn rủi ro cao nhất, vì tiền công Staff cố định theo lượt còn hoa hồng thì theo tiền thuê.
- Hai bên đều hưởng lợi từ biên bản khách quan, nên chi phí thu từ người thuê và hoàn lại khi không có dịch vụ là hợp lý.

**Q4. Khách thuê món đồ rẻ có bị thu phí kiểm định không?**
Không. Đồ giá trị thấp luôn tự bàn giao, kể cả khách mới. Trước đây có lỗi này (mục 3.1) và nhóm đã sửa.

**Q5. Nếu Staff không đến thì tiền khách đi đâu?**
Hoàn tự động. Phí nằm ngoài escrow nên hoàn đúng số đã thu. Có cơ chế claim để không hoàn trùng. Đơn huỷ cũng hoàn đủ.

**Q6. Vì sao tách phí khỏi tiền thuê?**
Để minh bạch và hoàn chính xác. Nếu gộp vào tiền thuê thì khi đơn lệch phải chia tỉ lệ và khó đối soát.

**Q7. Khách có được từ chối nhân viên không?**
Hiện chưa. Đây là điều kiện thuê đồ rủi ro cao, giống đặt cọc bắt buộc, và khách thấy lý do ngay khi thanh toán. Hướng phát triển là Phương án C: với đơn MID, khách chọn dùng Staff hoặc tự bàn giao với cọc cao hơn.

**Q8. Mức phí và các ngưỡng giá trị lấy đâu ra?**
Đây là điểm yếu nhất, **không nói như thể đã đo đạc**. Trả lời trung thực: đây là giá trị khởi tạo (mặc định 25.000 mỗi lượt gặp trực tiếp, 40.000 mỗi lượt giao tận nơi, ngưỡng MID từ 5.000.000 và HIGH từ 10.000.000) nằm trong cấu hình hệ thống (`staff_fee_per_trip_*`, `value_tier_*`), Admin chỉnh được mà không cần deploy, sẽ hiệu chỉnh theo dữ liệu vận hành. Nếu có cơ sở tham chiếu như giá một chuyến giao hàng tại địa phương thì nêu thêm.

**Q9. Khách mới không có lịch sử thì có rủi ro hơn, sao lại bỏ kiểm soát?**
Rủi ro tiền bạc tăng theo giá trị thiết bị, nên kiểm soát gắn với giá trị chứ không gắn với tư cách khách mới. Đồ giá trị thấp đã có cọc, ảnh và biên bản hai bên. Nếu cần siết, Admin bật `staff_required_new_traveler`, không phải sửa code.

**Q10. Hệ thống quyết định có Staff dựa trên gì, có bị tuỳ tiện không?**
Theo bốn điều kiện cố định ở mục 2.2, kiểm tra theo thứ tự và có test. Mỗi đơn lưu `handoverMode` và `handoverReason`, nên truy vết được vì sao đơn đó cần Staff.

**Q11. Phí có thay đổi giữa chừng không?**
Phí được chốt vào đơn (`booking.inspectionFee`) lúc chủ máy ký duyệt, nên đổi cấu hình sau đó không ảnh hưởng đơn đã duyệt.

## 6. Giới hạn hiện tại (nên chủ động nêu)

- Khách chưa được từ chối Staff (Phương án C).
- Mức phí và ngưỡng giá trị chưa có số liệu vận hành làm căn cứ.
- Đồ giá trị thấp của khách mới không có Staff mặc định. Đây là đánh đổi có chủ đích, có công tắc để siết lại.

Hội đồng thường đánh giá cao việc tự nêu giới hạn kèm hướng khắc phục hơn là phản ứng phòng thủ.

## 7. Cách kiểm tra lại bằng tay

**Chuẩn bị**
- Chạy `npm run seed:hd12` (hoặc `npm run reset:demo`, cùng file `prisma/seed-hd12.ts`) trong `be/`. Seed xoá các đơn trên thiết bị `hd12-*` và đặt ví khách về 50 triệu, nên chạy lại bao nhiêu lần cũng được.
- Tài khoản demo (mật khẩu chung nằm trong file seed, hoặc biến `SEED_DEMO_PASSWORD`): `hd12-traveler2@flextrip.dev` (khách mới), `hd12-provider@flextrip.dev` (chủ máy), `hd12-staff@flextrip.dev` (Staff).
- Thiết bị demo: ba lô 2.000.000 (LOW), GoPro 8.000.000 (MID), Sony A7 IV 20.000.000 (HIGH).
- Cờ `staff_required_new_traveler` phải đang là 0 (xem lưu ý deploy ở mục 3.3).

**Các bước**
1. Đăng nhập khách mới T2, thuê **ba lô**, ký hợp đồng, trả trước bằng ví. Đăng nhập chủ máy P1, ký duyệt. Kỳ vọng: "Hai bên tự bàn giao", không có dòng phí kiểm định.
2. Làm lại với **GoPro**. Kỳ vọng: "Có nhân viên kiểm định", có dòng phí kiểm định kèm "Lý do cần nhân viên: Thiết bị có giá trị cao" và câu về hoàn phí. Số tiền "trả nốt" = tiền thuê còn lại + cọc + phí kiểm định.
3. Làm lại với **Sony**. Kỳ vọng: phí kiểm định có thêm phụ phí C (0,3% giá thị trường, tối đa 300.000 theo mặc định). *Chưa chạy bằng tay.*
4. Huỷ đơn GoPro trước khi bàn giao. Kỳ vọng: phí kiểm định được hoàn đúng một lần. *Chưa chạy bằng tay.*
5. Trong cấu hình Admin đặt `staff_required_new_traveler = 1`, lặp bước 1. Kỳ vọng: có Staff, lý do "Đơn đầu tiên của người thuê trên FlexTrip". Nhớ đặt lại về 0 sau khi thử. *Chưa chạy bằng tay.*

**Lưu ý khi tự động hoá**
- Ô ký tên (`SignaturePad`) chỉ nhận nét có ít nhất 12 điểm di chuyển và độ dài từ 120. Thao tác kéo thả đơn giản của công cụ test sẽ không đủ, cần gửi chuỗi sự kiện pointer. Người dùng thật ký bằng chuột hoặc cảm ứng không bị ảnh hưởng.
