# FlexTrip — Những gì đã sửa cho Hội đồng 1.2 và cách test

Tài liệu cho thành viên trong team. Đọc **Phần 1** để hiểu đã sửa gì, làm **Phần 2** để chạy được máy, rồi test theo **Phần 3**.

Mục lục:
1. [Đã sửa gì, sửa như thế nào](#phần-1--đã-sửa-gì-sửa-như-thế-nào)
2. [Chuẩn bị trước khi test](#phần-2--chuẩn-bị-trước-khi-test)
3. [Các kịch bản test](#phần-3--các-kịch-bản-test)
4. [Những phần chưa làm](#phần-4--những-phần-chưa-làm-đừng-báo-bug)
5. [Gặp lỗi thì xem ở đây](#phần-5--gặp-lỗi-thì-xem-ở-đây)

---

# Phần 1 — Đã sửa gì, sửa như thế nào

## Tóm tắt 1 phút

| Hội đồng hỏi | Trước đây | Bây giờ |
|---|---|---|
| Máy ảnh 20 triệu mà khách chỉ đóng vài triệu, hỏng thì ai đền? | Không có khoản tiền nào giữ lại để đền | Khách đóng thêm **cọc bảo đảm 15–25% giá trị máy**, sàn giữ, hỏng thì trừ vào cọc |
| Trả đồ xong tiền chia thế nào? | Chia cho Provider **ngay lập tức** | Giữ **48 giờ** để còn khiếu nại, hết hạn và không có tranh chấp mới chia |
| Hai bên cãi nhau thì ai xử, bao lâu? | Không có hạn, không có quy tắc, bằng chứng một phía | Hai bên tự nộp lời khai + ảnh, có hạn 24 giờ / 3 ngày làm việc, Admin có **gợi ý theo bảng quy tắc** |
| Không có đội giao nhận sao đơn nào cũng cần Staff? | **Mọi đơn** bắt buộc Staff | Đơn rủi ro thấp **hai bên tự bàn giao**, chỉ đơn rủi ro cao mới có Staff |
| Staff được trả bao nhiêu, có đủ sống không? | Chỉ 2% tiền thuê (đơn nhỏ được vài nghìn) | **Phí cố định mỗi lượt + 2% tiền thuê + phụ phí đồ giá trị cao** |
| Khách trước trả trễ thì khách sau làm sao? | Khách sau không được báo gì | Có **1 ngày đệm** giữa hai đơn. Nếu vẫn trễ, khách sau được báo và chọn **3 phương án** |

## 1.1. Cọc bảo đảm (ý 9)

**Vấn đề:** "Tiền cọc" cũ thực ra chỉ là 30% tiền thuê trả trước. Máy hỏng thì không có gì để trừ.

**Sửa như sau:**

- Tách làm hai khoản khác nhau:
  - **Trả trước** = 30% tiền thuê (như cũ, là một phần tiền thuê).
  - **Cọc bảo đảm** = khoản mới, tính theo giá trị thiết bị, **hoàn lại cho khách** nếu không có vấn đề.
- Thiết bị được chia 3 mức:

| Mức | Giá trị thiết bị | Cọc | Ví dụ trong data demo |
|---|---|---|---|
| Thấp | Dưới 5 triệu | 15% | Ba lô 2 triệu → cọc 300.000 |
| Trung bình | 5 đến dưới 10 triệu | 20% | GoPro 8 triệu → cọc 1.600.000 |
| Cao | Từ 10 triệu | 25% | Sony 20 triệu → cọc 5.000.000 |

- Khách thấy tiền cọc **ngay ở trang sản phẩm**, trước khi bấm thuê.
- Khách đóng cọc cùng lúc với 70% tiền thuê còn lại. Chưa đóng thì không được nhận đồ.
- Trả đồ xong, sàn giữ cọc và tiền thuê **48 giờ**. Hết 48 giờ và không có tranh chấp: hoàn cọc cho khách, chia tiền cho Provider và Staff.
- Đồ từ 10 triệu phải có hồ sơ cam kết tình trạng và được Admin duyệt mới được đăng.

## 1.2. Giải quyết tranh chấp (ý 4)

**Vấn đề:** Không có hạn khiếu nại, không có hạn xử lý, Admin quyết theo cảm tính.

**Sửa như sau:**

1. **Mở khiếu nại:** trong vòng 48 giờ sau khi trả đồ. Phải chọn tình huống, ghi mô tả, kèm ảnh, ghi số tiền yêu cầu.
2. **Bên kia phản hồi:** trong 24 giờ, kèm ảnh. Phản hồi xong (hoặc quá 24 giờ không trả lời) thì chuyển lên Admin.
3. **Admin quyết định:** trong 3 ngày làm việc. Hệ thống nhắc Admin khi sắp quá hạn và khi đã quá hạn. Admin thấy ảnh hai bên và **số tiền gợi ý theo bảng quy tắc**, nhưng Admin là người quyết cuối.
4. **Tiền bồi thường trừ vào cọc**, phần cọc còn lại hoàn cho khách.
5. **Thiệt hại lớn hơn cọc:** phần vượt ghi thành công nợ, khách bị chặn đặt đơn mới. Sàn không thu hộ, hai bên xử lý theo hợp đồng đã ký.

Đang có tranh chấp chưa giải quyết thì hệ thống **không chia tiền**, kể cả khi đã qua 48 giờ.

## 1.3. Hai cách bàn giao (ý 3)

**Vấn đề:** Báo cáo nói không có đội giao nhận, nhưng hệ thống lại bắt mọi đơn phải có Staff.

**Sửa như sau:** lúc Provider duyệt đơn, hệ thống tự chọn một trong hai:

| | **Tự bàn giao** | **Có nhân viên kiểm định** |
|---|---|---|
| Khi nào | Đồ dưới 5 triệu **và** khách đã từng hoàn thành đơn **và** khách không có tranh chấp/nợ | Đồ từ 5 triệu, **hoặc** khách thuê lần đầu, **hoặc** khách đang tranh chấp/nợ, **hoặc** Admin ép |
| Giao đồ | Provider gửi ≥3 ảnh → khách bấm xác nhận đã nhận | Staff làm checklist + chụp ảnh |
| Trả đồ | Khách gửi ảnh → Provider bấm xác nhận nhận lại | Staff kiểm tra + chụp ảnh |
| Phí kiểm định | Không | Có, khách trả |
| Admin cần gán Staff | Không | Có |

Điều 6(c) trong hợp đồng điện tử cũng đã sửa lời cho khớp với cả hai cách.

## 1.4. Tiền cho Staff (ý 12)

**Vấn đề:** Staff chỉ nhận 2% tiền thuê, đơn nhỏ được quá ít so với công đi lại.

**Sửa như sau:** Staff nhận 3 khoản.

| Khoản | Cách tính | Ai trả | Ví dụ đơn Sony thuê 4,5 triệu |
|---|---|---|---|
| **A** — Công đi lại | 25.000/lượt nếu gặp tại điểm hẹn, 40.000/lượt nếu giao tận nơi. Một đơn 2 lượt | Khách | 50.000 |
| **B** — Theo giá trị đơn | 2% tiền thuê | Sàn (trích từ phí sàn) | 90.000 |
| **C** — Phụ phí đồ giá trị cao | 0,3% giá trị đồ, tối đa 300.000, chỉ đồ từ 10 triệu | Khách | 60.000 |
| **Tổng Staff nhận** | | | **200.000** |

"Phí kiểm định" khách nhìn thấy = A + C = **110.000**. Provider không bị trừ thêm vì có Staff.

## 1.5. Trả trễ ảnh hưởng khách sau (ý 10)

**Sửa như sau:**

- **Ngày đệm:** sau mỗi đơn, thiết bị bị khoá thêm 1 ngày. Ví dụ đơn A kết thúc ngày 19 thì ngày 20 không ai đặt được, ngày 21 mới đặt được.
- **Khách trước vẫn chưa trả** mà đơn sau bắt đầu chậm nhất là ngày mai: khách sau nhận thông báo và thấy banner ở đầu trang đơn, có 24 giờ để chọn:
  1. **Đổi thiết bị** — hoàn 100%, hệ thống gợi ý thiết bị tương tự để khách tự đặt lại.
  2. **Hoàn 100%** — gồm cả cọc và phí kiểm định, không phạt huỷ.
  3. **Hoàn 100% + voucher bù** 10% giá trị đơn.
- Không chọn trong 24 giờ: hệ thống tự hoàn 100%.
- Tiền phạt người trả trễ (số ngày trễ × giá một ngày) xử lý qua tranh chấp, trừ vào cọc của họ.

## 1.6. Nút "Chuyển tiền ngay" (để demo)

Quy tắc thật vẫn là chia tiền sau 48 giờ. Lúc bảo vệ không thể ngồi chờ 48 giờ nên Admin có nút **"Chuyển tiền ngay"** trong chi tiết đơn (`Quản lý Booking` → bấm vào đơn).

Nút chỉ hiện khi đủ tất cả:
- Máy đang bật `DEMO_TOOLS=true`
- Đơn đã **Hoàn thành**
- Đơn **không còn tranh chấp mở**
- Đơn **còn tiền chưa chia** hoặc **còn cọc chưa hoàn**

## 1.7. Lỗi nhỏ đã sửa kèm theo

- Khách không upload được ảnh lúc trả đồ (API chỉ cho Provider) → đã cho phép cả Traveler.
- Trang sản phẩm không hiện tiền cọc bảo đảm → đã hiện.
- Câu nhắc Provider "Nhân viên chỉ giao hàng sau khi khách đã thanh toán" hiện cả ở đơn tự bàn giao → đã đổi theo từng loại đơn.
- Banner "thiết bị trả muộn" nằm khuất bên cột phải → đã chuyển lên đầu trang.

---

# Phần 2 — Chuẩn bị trước khi test

> Cần lấy đúng code có các thay đổi này (nhánh `feat/PAY-07-hd12-foundation`, sau khi đã được push). Code cũ sẽ không có các tính năng dưới đây.

**1. Bật DB và Redis, cài package** (Node 20)

```bash
nvm use 20
docker compose up -d --force-recreate
cd be && npm install
cd ../fe && npm install
```

**2. Cập nhật database** (đợt này có 6 migration mới)

```bash
cd be
npx prisma migrate dev
```

**3. Bật công cụ demo** — thêm vào file `be/.env`:

```
DEMO_TOOLS=true
```

> ⚠️ Chỉ bật trên máy test/demo. **Tuyệt đối không bật trên VPS.**

**4. Tạo dữ liệu demo**

```bash
cd be
npm run seed:admin     # tài khoản admin
npm run reset:demo     # tài khoản, thiết bị, ví để test
```

`npm run reset:demo` chạy lại được bất cứ lúc nào. Nó **xoá mọi đơn trên 4 thiết bị demo** và đưa ví về ban đầu. Nên chạy trước mỗi lần test lại từ đầu.

**5. Chạy app**

```bash
# terminal 1
cd be && npm run start:dev
# terminal 2
cd fe && npm run dev
```

Mở http://localhost:3000

## Tài khoản

Mật khẩu chung cho các tài khoản `hd12-*`: `Demo@123456`

| Vai | Email | Ghi chú |
|---|---|---|
| Admin | `admin@flextrip.dev` | Mật khẩu xem trong `be/prisma/seed-admin.ts` |
| Provider (chủ đồ) | `hd12-provider@flextrip.dev` | Sở hữu cả 4 thiết bị |
| Khách quen — **T1** | `hd12-traveler1@flextrip.dev` | Đã có 3 đơn hoàn thành → được tự bàn giao |
| Khách mới — **T2** | `hd12-traveler2@flextrip.dev` | Chưa thuê lần nào → bắt buộc Staff |
| Khách đặt sau — **T3** | `hd12-traveler3@flextrip.dev` | Dùng để test trả trễ |
| Staff | `hd12-staff@flextrip.dev` | Khu vực Đà Nẵng |

Mỗi khách có sẵn **50.000.000đ trong ví**. Khi thanh toán luôn chọn **Ví FlexTrip**, không cần PayOS.

## Thiết bị

| Thiết bị | Giá/ngày | Giá trị | Mức | Cọc |
|---|---|---|---|---|
| Ba lô du lịch 60L | 450.000 | 2 triệu | Thấp | 300.000 |
| GoPro Hero 12 | 600.000 | 8 triệu | Trung bình | 1.600.000 |
| Action cam DJI Osmo Action 4 | 580.000 | 7,5 triệu | Trung bình | 1.500.000 |
| Máy ảnh Sony A7 IV | 1.500.000 | 20 triệu | Cao | 5.000.000 |

> 💡 Phải đổi tài khoản liên tục. Dùng nhiều profile Chrome (mỗi vai một profile) sẽ nhanh hơn đăng xuất/đăng nhập.

---

# Phần 3 — Các kịch bản test

| Kịch bản | Test cái gì | Thời gian | Ưu tiên |
|---|---|---|---|
| **A** | Luồng demo chính: thuê → trả → khiếu nại → chia tiền | ~15 phút | 🔴 Bắt buộc, đây là luồng demo Hội đồng |
| **B** | Hai bên tự bàn giao, không có Staff | ~8 phút | 🔴 Bắt buộc |
| **C** | Ngày đệm | ~3 phút | 🟡 Nên test |
| **D** | Trả trễ, khách sau chọn phương án | ~15 phút | 🟡 Nên test |
| **E** | Hạn xử lý tranh chấp | ~5 phút | 🟢 Có thời gian thì test |

---

## Kịch bản A — Luồng demo chính 🔴

**Câu chuyện:** Khách mới thuê máy ảnh Sony 20 triệu trong 3 ngày. Trả máy bị trầy, chủ máy đòi 800.000. Admin phân xử rồi chia tiền.

> Chọn **ngày bắt đầu là hôm nay**, vì hệ thống chỉ cho bàn giao trong khoảng ngày thuê.

### Bước 1 — Khách đặt thuê · đăng nhập **T2**
- [ ] Mở **Máy ảnh Sony A7 IV**
- [ ] 👀 **Phải thấy:** dòng `Cọc bảo đảm (hoàn lại sau khi trả đồ)` = **5.000.000**
- [ ] Chọn 3 ngày, bắt đầu hôm nay → đặt thuê → đọc và ký hợp đồng
- [ ] Trả trước bằng Ví FlexTrip
- [ ] 👀 **Phải thấy:** đã trả trước **1.350.000**

### Bước 2 — Chủ máy duyệt · đăng nhập **Provider**
- [ ] Mở đơn vừa tạo → ký hợp đồng
- [ ] 👀 **Phải thấy:** `Có nhân viên kiểm định — Thiết bị có giá trị cao`
- [ ] 👀 **Phải thấy:** `Phí kiểm định` **110.000**

### Bước 3 — Khách trả nốt + cọc · đăng nhập **T2**
- [ ] Mở đơn → chọn Ví FlexTrip → bấm thanh toán
- [ ] 👀 **Phải thấy:** số tiền **8.260.000** = 3.150.000 tiền thuê còn lại + 5.000.000 cọc + 110.000 phí kiểm định
- [ ] 👀 **Phải thấy sau khi trả:** `Cọc bảo đảm 5.000.000 — Sàn đang giữ khoản này`

### Bước 4 — Gán Staff · đăng nhập **Admin**
- [ ] `Quản lý nhân sự` → tab `Đơn thuê` → gán **Staff Đà Nẵng (S1)** cho đơn Sony

### Bước 5 — Giao máy và nhận lại · đăng nhập **Staff**
- [ ] `Đơn thuê của tôi` → mở đơn Sony
- [ ] 👀 **Phải thấy:** `Thu nhập dự kiến` 110.000 + 90.000
- [ ] Bấm `Giao thiết bị & bắt đầu thuê` → tick đủ checklist → thêm ảnh → xác nhận
- [ ] Bấm kiểm tra & hoàn thành thuê → tick đủ checklist → thêm ảnh → xác nhận
- [ ] 👀 **Phải thấy:** đơn chuyển sang **Hoàn thành** (chưa ai nhận được tiền lúc này)

### Bước 6 — Chủ máy khiếu nại · đăng nhập **Provider**
- [ ] Mở đơn → `Khiếu nại đơn thuê`
- [ ] Tình huống `Hư hỏng nhẹ`, mô tả `Máy bị trầy thân máy`, số tiền `800000`, thêm 1 ảnh → gửi
- [ ] 👀 **Phải thấy:** `Chờ bên kia phản hồi` và hạn phản hồi là 24 giờ nữa

### Bước 7 — Khách phản hồi · đăng nhập **T2**
- [ ] Mở đơn → ghi phản hồi `Vết trầy có sẵn`, thêm 1 ảnh → `Gửi phản hồi, chuyển Admin`
- [ ] 👀 **Phải thấy:** tranh chấp chuyển sang Admin

### Bước 8 — Admin phân xử · đăng nhập **Admin**
- [ ] `Tranh chấp & Hoàn tiền` → mở tranh chấp của đơn Sony
- [ ] 👀 **Phải thấy:** lời khai + ảnh của **cả hai bên**
- [ ] 👀 **Phải thấy:** `Cọc đang giữ: 5.000.000` và khối `Gợi ý theo quy tắc`
- [ ] 👀 **Phải thấy:** dòng quy trình của Staff `Đã kiểm đủ checklist và có ảnh cả hai lượt`
- [ ] Bấm `Dùng số gợi ý: 800.000đ` → ghi nội dung kết luận → `Xác nhận kết luận` → `Xác nhận`

### Bước 9 — Chia tiền ngay · vẫn là **Admin**
- [ ] `Quản lý Booking` → bấm vào đơn Sony
- [ ] 👀 **Phải thấy:** ô vàng ghi hệ thống tự chuyển sau 48 giờ + nút **Chuyển tiền ngay**
- [ ] Bấm **Chuyển tiền ngay**
- [ ] 👀 **Phải thấy:** nút biến mất (đã chia xong)

> 🎤 Câu nói khi demo: *"Bên em chuyển tiền sau 48 giờ để khách và chủ máy còn thời gian khiếu nại. Vì không thể chờ 48 giờ ở đây nên em bấm Chuyển tiền ngay."*

### Bước 10 — Kiểm tra ví
Đăng nhập từng tài khoản, vào `Thanh toán & Ví`. Nếu vừa chạy `npm run reset:demo` và chỉ làm kịch bản A, số dư phải **đúng y** như sau:

| Ai | Số dư phải là | Vì sao |
|---|---|---|
| Provider | **4.850.000** | 4.050.000 tiền thuê sau khi trừ phí + 800.000 bồi thường |
| Staff | **200.000** | 50.000 công đi lại + 90.000 (2% tiền thuê) + 60.000 phụ phí đồ giá trị cao |
| Khách T2 | **44.590.000** | 50 triệu − 9.610.000 đã trả + 4.200.000 cọc hoàn lại (5 triệu − 800.000) |

✅ Ba số này khớp là luồng chính đạt.

---

## Kịch bản B — Hai bên tự bàn giao 🔴

**Câu chuyện:** Khách quen thuê ba lô rẻ tiền. Không cần Staff, hai bên tự giao nhận.

> Chọn ngày bắt đầu là **hôm nay**, thuê 3 ngày.

1. **T1** — [ ] Đặt `Ba lô du lịch 60L`, ký hợp đồng, trả trước bằng ví
2. **Provider** — [ ] Ký hợp đồng
   - 👀 Hình thức phải là **Tự bàn giao**, **không có** phí kiểm định
3. **T1** — [ ] Trả nốt tiền thuê + cọc **300.000** bằng ví
4. **Admin** — [ ] Vào `Quản lý nhân sự` → `Đơn thuê`
   - 👀 Đơn ba lô này **không xuất hiện** trong danh sách cần gán Staff
5. **Provider** — [ ] Mở đơn → gửi biên bản bàn giao kèm **ít nhất 3 ảnh** tình trạng
6. **T1** — [ ] Mở đơn → xem ảnh → xác nhận đã nhận đồ
   - 👀 Đơn chuyển sang **Đang thuê**
7. **Provider** — [ ] Thử xác nhận nhận lại đồ ngay
   - 👀 **Chưa được**, vì khách chưa gửi ảnh trả
8. **T1** — [ ] Gửi ảnh lúc trả đồ
9. **Provider** — [ ] Xác nhận đã nhận lại
   - 👀 Đơn chuyển sang **Hoàn thành**
10. **Admin** — [ ] `Quản lý Booking` → mở đơn → **Chuyển tiền ngay**

**Kết quả đúng:**

| Khoản | Số tiền |
|---|---|
| Provider nhận | 1.215.000 |
| Phí sàn (10% vì không có Staff) | 135.000 |
| Staff nhận | 0 |
| Cọc hoàn cho T1 | 300.000 |

---

## Kịch bản C — Ngày đệm 🟡

**Câu chuyện:** GoPro đã có người thuê đến ngày N. Ngày N+1 phải bị khoá.

Ví dụ hôm nay là ngày 20 (thay bằng ngày thật lúc bạn test):

1. **T1** — [ ] Đặt `GoPro Hero 12` từ **20 đến 21**, hoàn tất ký và trả trước, **Provider** duyệt
2. **T3** — [ ] Thử đặt GoPro từ **22 đến 23**
   - 👀 **Bị từ chối** (ngày 22 là ngày đệm), báo không đủ số lượng
3. **T3** — [ ] Thử đặt GoPro từ **23 đến 24**
   - 👀 **Đặt được**

---

## Kịch bản D — Trả trễ, khách sau chọn phương án 🟡

**Câu chuyện:** T1 thuê GoPro mà không trả. T3 đã đặt chiếc đó và sắp tới ngày nhận.

> Kịch bản này cần **tua thời gian** bằng Swagger. Các bước tua dưới đây viết theo code; các phần thông báo, banner và hoàn tiền + voucher đã được test, nhưng trước đó được dựng bằng cách sửa DB. Nếu bước tua không ra kết quả, báo lại trong group.

**Cách tua thời gian:**
1. Mở http://localhost:3001/api/docs
2. Gọi `POST /auth/login` bằng tài khoản Admin → copy `accessToken` → bấm **Authorize** → dán vào
3. Tìm nhóm **dev-tools** → `POST /dev/bookings/{id}/fast-forward`
4. `id` là mã đơn trên thanh địa chỉ: `localhost:3000/bookings/`**`cmxpy45xw...`**

**Các bước:**

1. [ ] **T1** đặt GoPro từ hôm nay đến ngày mai. Làm như kịch bản A (Provider ký, T1 trả nốt, Admin gán Staff) cho tới khi **Staff bấm giao đồ** → đơn **Đang thuê**. **Đừng trả đồ.** → ghi lại mã đơn T1
2. [ ] **T3** đặt GoPro từ **3 ngày nữa** đến 4 ngày nữa (chừa ngày đệm), ký, trả trước, Provider ký → đơn **Đã xác nhận** → ghi lại mã đơn T3
3. [ ] Tua **đơn T3** trước, body `{ "days": 2 }` → đơn T3 thành bắt đầu vào ngày mai
4. [ ] Tua **đơn T1**, body `{ "days": 2 }` → đơn T1 thành đã quá hạn trả
5. [ ] Đăng nhập **T3**, mở đơn
   - 👀 Có thông báo `Thiết bị bạn đặt đang được trả muộn`
   - 👀 **Đầu trang** có banner với 3 lựa chọn và hạn 24 giờ
6. [ ] Chọn **Hoàn 100% + voucher**
   - 👀 Đơn chuyển sang **Đã huỷ**
   - 👀 Tiền đã trả quay về ví T3
   - 👀 `Voucher của tôi` có voucher mã `LR-...` bằng 10% giá trị đơn

---

## Kịch bản E — Hạn xử lý tranh chấp 🟢

**Câu chuyện:** Có khiếu nại mà bên kia im lặng, rồi Admin cũng để lâu.

1. [ ] Làm kịch bản A đến hết **Bước 6** (Provider đã mở khiếu nại). **Không** làm bước 7.
2. [ ] Swagger → tua đơn đó, body `{ "hours": 25 }`
   - 👀 Tranh chấp tự chuyển sang **Đã chuyển cấp trên**, dù khách chưa trả lời
3. [ ] Tua tiếp từng đợt (ví dụ `{ "hours": 72 }`) cho tới khi gần hạn xử lý
   - 👀 Admin nhận thông báo `Tranh chấp sắp quá hạn`
4. [ ] Tua tiếp qua hạn
   - 👀 Admin nhận thông báo `Tranh chấp quá hạn xử lý`
   - 👀 Mỗi loại thông báo chỉ gửi **một lần**

---

# Phần 4 — Những phần chưa làm (đừng báo bug)

- "Đổi thiết bị" khi khách trước trả trễ: hiện hoàn 100% rồi **gợi ý** thiết bị khác, chưa tự tạo đơn mới.
- Đơn tự bàn giao chưa có **chat trực tiếp** giữa khách và chủ đồ.
- Đơn tự bàn giao mà một bên không xác nhận sau 24 giờ: chưa có nhắc riêng.
- Provider chưa thấy danh sách đơn của mình đang bị ảnh hưởng do trả trễ. Admin chưa có bộ lọc "Đơn bị ảnh hưởng".
- Đơn bị huỷ sau khi Staff đã đi một lượt: Staff chưa được trả công lượt đó.
- Lịch chọn ngày hiện ngày đệm là "đã kín", chưa ghi chú riêng "chuẩn bị thiết bị".

**Có code nhưng chưa được test kỹ trên giao diện** (nếu rảnh thì test thử, lỗi thì báo):
- Mất máy, thiệt hại vượt cọc → ghi công nợ, khách bị chặn đặt đơn mới.
- Đơn tự bàn giao mà khách bấm "có sai lệch" lúc nhận đồ.
- Khách sau không chọn gì trong 24 giờ → tự hoàn 100%.
- Admin ép một đơn tự bàn giao sang có Staff.

---

# Phần 5 — Gặp lỗi thì xem ở đây

| Hiện tượng | Kiểm tra |
|---|---|
| Không thấy nút **Chuyển tiền ngay** | `be/.env` đã có `DEMO_TOOLS=true` chưa, đã restart BE chưa. Đơn đã Hoàn thành chưa, còn tranh chấp mở không, hay đã chia rồi |
| Swagger trả `403 Công cụ demo đang tắt` | Như trên: bật `DEMO_TOOLS=true` rồi restart BE |
| Không bấm giao đồ được | Khách đã trả nốt tiền + cọc chưa. Hôm nay có nằm trong khoảng ngày thuê không |
| Đơn ba lô lại đòi Staff | Phải dùng **T1**. T2 và T3 là khách mới nên luôn cần Staff |
| Provider không xác nhận nhận lại được (đơn tự bàn giao) | Khách phải gửi ảnh trả đồ trước |
| Đặt thuê báo "không đủ số lượng" | Đang dính đơn cũ hoặc ngày đệm. Đổi ngày, hoặc chạy `npm run reset:demo` |
| Số dư ví không khớp tài liệu | Chạy `npm run reset:demo` rồi chỉ làm một kịch bản |
| Lỗi cột/bảng không tồn tại | Chưa chạy `npx prisma migrate dev` |

## Mẫu báo lỗi

```
Kịch bản: A, bước 6
Tài khoản: hd12-provider
Mình làm: bấm "Gửi khiếu nại"
Mong đợi: hiện "Chờ bên kia phản hồi"
Thực tế: ...
Ảnh chụp màn hình: ...
```
