# Báo cáo xử lý feedback UI (vòng 2)

Nguồn: `bug_test.pdf` (11 trang, team test). Nhánh: `fix/BOOK-ui-feedback-round2`. Ảnh "trước" nằm ở `ui-feedback-round2/before/` (trang PDF gốc), ảnh "sau" ở `ui-feedback-round2/after/` (chụp trên localhost sau khi sửa).

Dữ liệu test: tài khoản seed `hd12-*@flextrip.dev` và `admin@flextrip.dev` trên DB local. Một số tranh chấp được tạo trực tiếp bằng script `be/prisma/tmp-ui-dispute.ts` (xem mục "Chưa xác minh").

## Tổng kết

| # | Feedback | Trạng thái |
|---|---|---|
| 1 | Form hợp đồng lỗi font/số/dấu (Windows, macOS) | Đã sửa, đã chụp |
| 2 | Thẻ giá ở trang đặt thuê bị tràn | Đã sửa, đã chụp |
| 3 | Thẻ thanh toán ở chi tiết đơn chật, xấu | Đã sửa, đã chụp |
| 4 | Trang hóa đơn có thanh trắng | Đã sửa, đã chụp |
| 5a | Khung "đã xác nhận, trả nốt" quá dài | Đã sửa, đã chụp |
| 5b | Khung thu nhập Staff có nhãn A+C, B | Đã sửa, đã chụp |
| 5c | Hộp cọc còn câu "tiền thuê được chia" | Đã sửa, đã chụp |
| 6 | Làm lại giao diện khiếu nại hai phía | Đã sửa, đã chụp |
| 7 | Sidebar Admin không có số đếm, tranh chấp mới không lên đầu | Đã sửa, đã chụp |
| 8 | Lịch sử tranh chấp Admin còn tiếng Anh, mã đơn lệch, "Trần bồi thường" khó hiểu | Đã sửa, đã chụp |
| 9a | Đơn tự bàn giao vẫn hiện "Chờ gán nhân viên" | Đã sửa, đã chụp |
| 9b | Ảnh CCCD chỉ 1 ảnh | Đã sửa, đã chụp |
| 9c | Gửi ảnh trả đồ xong vẫn bấm gửi lại được | Đã sửa, **chưa chụp** |
| 10a | Mã giao dịch Admin trùng/không đồng bộ | Đã sửa, đã chụp |
| 10b | Admin không có thông báo | Đã sửa, đã chụp |
| 11 | Banner gián đoạn còn lựa chọn "Hoàn 100%" trơn | Đã sửa, **chưa chụp** |

## 1. Form hợp đồng

![trước](ui-feedback-round2/before/p01.png)

**Nguyên nhân.** Hợp đồng dùng `font-serif` của Tailwind, trên macOS là Georgia nên số bị kiểu cổ điển (old-style) và dấu tiếng Việt chồng sai. Luật toàn cục `h1..h4 { font-family: var(--font-sans) !important; letter-spacing: -0.03em }` làm tiêu đề điều khoản bị dính chữ. Văn bản hợp đồng có thể ở dạng Unicode tổ hợp (NFD) nên dấu hiển thị lệch trên một số máy.

**Cách sửa.**
- Lớp `.contract-doc` trong `fe/src/app/globals.css`: font "Times New Roman" (có sẵn trên Windows và macOS, đủ tiếng Việt), `font-variant-numeric: lining-nums`, tiêu đề không bị ghi đè font và giãn chữ.
- `fe/src/lib/normalize-text.ts` chuẩn hoá NFC toàn bộ nội dung hợp đồng. Áp dụng ở `ContractDocument.tsx`, `ContractViewer.tsx` và `printContract.ts` (bản in PDF).
- Đã thử nạp Noto Serif qua `next/font`, nhưng ở môi trường dev font thật không tải được, nên bỏ và dùng font hệ thống.
- Lỗi phát hiện thêm khi test: thẻ "Người cho thuê" ở trang hợp đồng hiển thị tên sản phẩm. Đã sửa thành tên shop hoặc tên chủ đồ (`bookings/[id]/contract/page.tsx`).

![sau](ui-feedback-round2/after/01-contract.jpg)

## 2. Thẻ giá ở trang đặt thuê

![trước](ui-feedback-round2/before/p02.png)

**Nguyên nhân.** Các dòng giá dùng `whitespace-nowrap` cho cả nhãn lẫn giá trị, nhãn dài đẩy giá trị ra ngoài khung.

**Cách sửa.** `bookings/new/page.tsx`: mỗi dòng là `flex items-baseline justify-between gap-3`, chỉ giá trị mới `shrink-0 whitespace-nowrap`, nhãn được phép xuống dòng.

![sau](ui-feedback-round2/after/02-new-booking-price.jpg)

## 3. Thẻ thanh toán ở chi tiết đơn

![trước](ui-feedback-round2/before/p03.png)

**Cách sửa.** Cùng cách bố trí như mục 2 trong `bookings/[id]/page.tsx`. Dòng "Phí kiểm định" xuống dòng gọn, giá trị thẳng hàng bên phải, dòng lý do nằm riêng bên dưới.

![sau](ui-feedback-round2/after/03-payment-card.jpg)

## 4. Trang hóa đơn

![trước](ui-feedback-round2/before/p04.png)

**Nguyên nhân.** Thanh thao tác ("Quay lại", "In / Lưu PDF") là một dải trắng rộng toàn màn hình, nằm sát thanh điều hướng.

**Cách sửa.** `bookings/[id]/invoice/page.tsx`: đưa thanh thao tác vào cùng cột `max-w-3xl` với hóa đơn, ẩn khi in. Chừa khoảng cách đúng dưới thanh điều hướng.

![sau](ui-feedback-round2/after/04-invoice.jpg)

## 5a. Khung "trả nốt"

![trước](ui-feedback-round2/before/p05.png)

**Cách sửa.** Thay đoạn văn dài bằng tiêu đề, một câu hạn thanh toán, danh sách 3 dòng (tiền thuê còn lại, cọc được hoàn lại, phí kiểm định) và một dòng lý do cần nhân viên. Số tiền khớp: 8.260.000 = 3.150.000 + 5.000.000 + 110.000.

![sau](ui-feedback-round2/after/05a-pay-remaining-box.jpg)

## 5b. Khung thu nhập của Staff

**Cách sửa.** `staff/bookings/[id]/page.tsx`: bỏ nhãn "A+C" và "B", đổi thành "Tiền công kiểm định (khách trả)", "Thưởng 2% tiền thuê", dòng "Tổng dự kiến" nền xanh, điều kiện "chỉ được trả sau khi…" màu cam.

![sau](ui-feedback-round2/after/05b-staff-earnings.jpg)

## 5c. Hộp cọc bảo đảm

**Cách sửa.** Câu về chia tiền thuê cho chủ đồ đã bị xoá. Khách chỉ thấy: "Cọc sẽ được hoàn vào ví của bạn sau 48 giờ kể từ khi trả đồ." Chủ đồ thấy câu về việc cọc dùng để bảo đảm bồi thường.

![sau](ui-feedback-round2/after/05c-deposit-box.jpg)

## 6. Giao diện khiếu nại hai phía

![trước](ui-feedback-round2/before/p06.png)

**Vấn đề gốc.** Bên bị khiếu nại nhận thông báo nhưng không có chỗ mở khiếu nại để phản hồi.

**Cách sửa.** `components/booking/dispute-panel.tsx` được viết lại:
- Khối có `id="khieu-nai"`, tự cuộn tới khi mở link `/bookings/<id>#khieu-nai`. Thông báo khiếu nại giờ trỏ thẳng tới đây (`notification-bell.tsx`).
- Bên bị khiếu nại thấy thẻ nổi bật "Bạn nhận được một khiếu nại" kèm hạn phản hồi, hai nút "Đồng ý với yêu cầu" và "Không đồng ý, chuyển Admin". Ảnh bằng chứng ở bước phản hồi không bắt buộc.
- Bên khiếu nại thấy trạng thái "Chờ bên kia phản hồi", hạn, và nút "Bổ sung thông tin".
- Lịch sử hiển thị dạng bong bóng theo từng bên, kèm ảnh, nhãn trạng thái có màu.

Phía chủ đồ (người gửi khiếu nại):

![chủ đồ](ui-feedback-round2/after/06-dispute-provider.jpg)

Phía khách (người cần phản hồi):

![khách](ui-feedback-round2/after/06-dispute-traveler.jpg)

## 7. Sidebar Admin và thứ tự danh sách

![trước](ui-feedback-round2/before/p07.png)

**Nguyên nhân.** Số đếm chỉ tính tranh chấp `OPEN`, nên tranh chấp đã chuyển lên Admin (`ESCALATED`) không bao giờ có số. Danh sách sắp theo mức ưu tiên trước, nên tranh chấp cao đã giải quyết đứng trên tranh chấp mới mức trung bình.

**Cách sửa.**
- `use-admin-sidebar-counts.ts`: đếm `OPEN + ESCALATED`, và giữ số ngay cả khi đang ở trang tranh chấp.
- `admin-disputes.service.ts`: sắp theo trạng thái (đang xử lý trước), rồi ngày tạo mới nhất, rồi ưu tiên.

Ảnh: badge "2" ở sidebar, hai tranh chấp đang xử lý nằm trên các tranh chấp đã giải quyết.

![sau](ui-feedback-round2/after/07-admin-list-badge.jpg)

## 8. Chi tiết tranh chấp ở Admin

![trước](ui-feedback-round2/before/p08.png)

**Cách sửa.**
- `lib/dispute-labels.ts`: dịch toàn bộ hành động, bên (chủ thiết bị/người thuê), tình huống, các trường và giá trị trong lịch sử. Ví dụ `DISPUTE_OPENED_BY_PARTY` thành "Một bên gửi khiếu nại", `side: PROVIDER` thành "Bên gửi: Chủ thiết bị".
- Mã thống nhất: tranh chấp `#TC-…`, đơn `#…` giống phía khách, giao dịch `GD-…` (`lib/booking-code.ts`). Ô tìm kiếm của Admin tìm được theo các mã này.
- "Trần bồi thường" đổi thành "Mức bồi thường tối đa" kèm giải thích: số tiền lớn nhất có thể yêu cầu theo quy tắc, không vượt giá trị thiết bị.

Đầu trang chi tiết (mã `#TC-…`, "Mức bồi thường tối đa"):

![sau](ui-feedback-round2/after/08-admin-detail.jpg)

Lịch sử xử lý bằng tiếng Việt:

![sau](ui-feedback-round2/after/08-admin-history.jpg)

## 9a và 9b. Đơn tự bàn giao và ảnh CCCD

![trước](ui-feedback-round2/before/p09.png)

**Cách sửa.**
- `dashboard/bookings/page.tsx`: nhãn "Chờ gán nhân viên" chỉ hiện khi đơn không phải tự bàn giao. Đơn tự bàn giao hiện nhãn "Hai bên tự bàn giao".
- Check-in cho tải 1 đến 3 ảnh giấy tờ (`IdCaptureStep.tsx`): CCCD tối thiểu 2 ảnh (mặt trước, mặt sau), hộ chiếu tối thiểu 1, có thể thêm ảnh khách cầm giấy tờ. Các ảnh được nối bằng `\n` trong trường `idDocumentUrl` hiện có nên không cần đổi schema.

Danh sách đơn của chủ đồ: ba lô tự bàn giao hiện "Hai bên tự bàn giao", máy ảnh có Staff vẫn "Chờ gán nhân viên":

![sau](ui-feedback-round2/after/09-provider-list-self.jpg)

Check-in với 2 ảnh CCCD, bộ đếm "2/2 ảnh tối thiểu", còn ô thêm ảnh thứ 3:

![sau](ui-feedback-round2/after/09-checkin-3-photos.jpg)

## 9c. Khoá bước gửi ảnh trả đồ

**Cách sửa (chưa chụp được).**
- FE: sau khi khách đã gửi ảnh trả đồ, trang đơn hiện dòng "Bạn đã gửi ảnh trả đồ. Đang chờ chủ thiết bị xác nhận…" thay cho liên kết gửi; trang `/checkout` hiện trang khoá.
- BE (`contracts.service.ts`, `checkout`): chặn gửi lần hai bằng `ConflictException` mã `RETURN_PHOTOS_ALREADY_SENT`, để không thể vượt qua giao diện bằng cách gọi API.

## 10. Giao dịch và thông báo Admin

![trước](ui-feedback-round2/before/p10.png)

**Nguyên nhân.** Cột "Mã giao dịch" hiển thị đầu của cuid nên các giao dịch gần nhau trông giống nhau. Layout Admin không có chuông thông báo, dù BE đã gửi thông báo "Tranh chấp sắp quá hạn" cho Admin; thông báo loại BOOKING còn bị điều hướng sang `/bookings`.

**Cách sửa.**
- Mã giao dịch dạng `GD-` + 8 ký tự cuối (khác nhau giữa các giao dịch), mã đơn dùng cùng quy tắc với phía khách. Mã cổng thanh toán, nếu có, hiện thành dòng phụ.
- `admin/layout.tsx`: thêm header có chuông thông báo. `getNotificationHref` trả về trang chi tiết tranh chấp của Admin khi người dùng là Admin.

Bảng giao dịch (cột mã giao dịch và mã đơn khác nhau, đúng định dạng):

![sau](ui-feedback-round2/after/10-admin-transactions.jpg)

Chuông thông báo của Admin ("Tranh chấp sắp quá hạn"). Bấm vào thông báo này mở đúng `/admin/04-disputes-refunds/<id>`:

![sau](ui-feedback-round2/after/10-admin-bell.jpg)

## 11. Banner gián đoạn

![trước](ui-feedback-round2/before/p11.png)

**Cách sửa (chưa chụp được).** `components/booking/disruption-banner.tsx`: bỏ nút "Hoàn 100%" trơn khỏi giao diện, vì khách nào cũng chọn "hoàn 100% và nhận voucher". Giao diện mới là một thẻ có câu "Nếu không chọn, FlexTrip sẽ hoàn 100% tiền cho bạn", cùng các lựa chọn: "Đổi sang thiết bị khác (hoàn 100%)", chỉ hiện khi có thiết bị thay thế, và "Huỷ đơn và nhận voucher". BE vẫn giữ `REFUND` làm phương án tự động khi hết hạn.

## Kiểm tra tự động

- `tsc --noEmit` ở `fe/` và `be/`: không lỗi.
- `fe`: test đếm số sidebar Admin pass 5/5.
- `be`: test luật bàn giao pass 7/7.

## Chưa xác minh và lưu ý

1. **Mục 9c và 11 chưa chụp ảnh.** Cần một đơn tự bàn giao đang thuê đã có ảnh trả đồ (9c) và một đơn bị gián đoạn thiết bị (11). Dữ liệu seed hiện tại không có hai trạng thái này và tôi chưa dựng được. Đề nghị team tự bấm thử hai ca này.
2. **Chưa test được tải ảnh bằng chứng khiếu nại.** Gọi `POST /disputes/upload-evidence` trên localhost trả lỗi 500. Hàm này đẩy ảnh lên Supabase Storage, nhiều khả năng môi trường local chưa cấu hình thông tin lưu trữ. Đây là cấu hình môi trường, không nằm trong phần code sửa lần này, nhưng tôi chưa xác nhận nguyên nhân. Vì vậy hai tranh chấp trong ảnh mục 6, 7, 8 được tạo trực tiếp vào DB bằng `be/prisma/tmp-ui-dispute.ts` (xoá file này sau khi dùng). Luồng nút "Đồng ý" và "Không đồng ý" chưa được bấm thử từ đầu đến cuối.
3. **Lịch sử xử lý mục 8** được kiểm tra trên một tranh chấp thật đã có nhật ký thao tác. Hai tranh chấp seed không có nhật ký nên không có mục lịch sử.
4. **Hai bộ jest** `contracts.self-handover.spec.ts` và `__tests__/contracts.v2.spec.ts` không chạy được vì lỗi parse ESM, kể cả khi tạm bỏ các thay đổi của tôi. Vì vậy chốt chặn gửi ảnh trả đồ ở BE chưa có unit test được chạy.
5. **Chưa kiểm tra trên Windows thật.** Cách sửa mục 1 dựa vào font có sẵn trên Windows (Times New Roman), nhưng ảnh chụp chỉ từ macOS.
6. **Dữ liệu test còn trong DB local**: một số đơn và hai tranh chấp tạm. Chạy lại `npm run seed:hd12` trong `be/` sẽ đưa dữ liệu hd12 về ban đầu, nhưng không xoá hai tranh chấp tạm. Hai tranh chấp này cần xoá riêng nếu muốn sạch.
