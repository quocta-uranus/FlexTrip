# Ý 12 — Hoa hồng Staff hợp lý, giảm rủi ro cho Staff, vai trò Staff

Ưu tiên: **P1**. Phase 4 (sau Phase 3). Ước lượng: 3 ngày. Mã use case đề xuất: `STAFF-08..10`.

## 1. Câu hỏi của Hội đồng
Staff là nhân viên của sàn hay của Provider? Hoa hồng 7.000đ/đơn có khả thi ở Đà Nẵng không?

Ý Hội đồng (theo giải thích trong biên bản): mức hiện tại, **2% giá trị đơn**, quá thấp so với trách nhiệm. Với máy ảnh 100 triệu mà chỉ nhận 2% tiền thuê thì rủi ro quá lớn so với thu nhập. 7.000đ chỉ là ví dụ minh họa.

## 2. Hiện trạng trong code
- `payments/constants.ts`: `PLATFORM_BASE 0.08`, `STAFF_SHARE 0.02`, `PLATFORM_NO_STAFF 0.10`, `PROVIDER_SHARE 0.90`.
- `CommissionService.split`: `staffFee = totalAmount × 2%`, trả khi đơn `COMPLETED`. Đơn không Staff thì sàn lấy 10%.
- Trả cho Staff chỉ dựa vào `assignedStaffId` có giá trị, **không** kiểm tra Staff thật sự đã bàn giao và nhận lại.
- Admin `05-transactions` có tab "Hoa hồng" đã hiển thị theo Staff.

## 3. Thiết kế mới: ba phần như biên bản đề xuất

```
Thu nhập Staff một đơn = (A) cố định mỗi lượt đi
                       + (B) phần theo giá trị đơn
                       + (C) phụ phí đồ giá trị cao
```
| Phần | Công thức mặc định | Ai chịu | Ghi chú |
|---|---|---|---|
| A. Cố định mỗi lượt | 25.000đ/lượt gặp tại điểm hẹn, 40.000đ/lượt giao tận nơi; mỗi đơn **2 lượt** (bàn giao + nhận lại) | **Khách** (phí kiểm định) | D7. Nhận lại trễ do khách vẫn tính một lượt |
| B. Theo giá trị đơn | 2% tiền thuê | **Sàn** (lấy từ phần sàn, như hiện tại) | Giữ nguyên `STAFF_SHARE`, nên không đụng phần 90% của Provider |
| C. Đồ giá trị cao | 0,3% giá trị thiết bị, trần 300.000đ, chỉ mức CAO | **Khách** (cộng vào phí kiểm định) | D8 |

Provider **không bị trừ thêm**: vẫn nhận 90% tiền thuê. Sàn vẫn giữ 8% tiền thuê (như đơn có Staff hiện nay). Tiền tăng thêm cho Staff đến từ phí kiểm định khách trả (A + C).

### Ví dụ (số liệu đề xuất, cần đối chiếu khảo sát)
| Đơn | A | B | C | Staff nhận | So với hiện tại (2%) |
|---|---|---|---|---|---|
| Thuê 450.000đ, khách mới, gặp tại điểm hẹn | 2 × 25.000 = 50.000 | 9.000 | 0 | **59.000** | 9.000 |
| Thuê 450.000đ, giao tận nơi | 2 × 40.000 = 80.000 | 9.000 | 0 | **89.000** | 9.000 |
| Máy ảnh 100 triệu, thuê 3 ngày × 1,5 triệu = 4,5 triệu, giao tận nơi | 80.000 | 90.000 | 300.000 (trần) | **470.000** | 90.000 |
Phí kiểm định khách trả = A + C. Ở ví dụ cuối là 380.000đ trên khoản cọc bảo đảm 25 triệu và tiền thuê 4,5 triệu, chấp nhận được.

### Giảm rủi ro cho Staff (hướng sửa 2 của biên bản)
1. **Không bồi thường nếu làm đúng quy trình.** `confirmHandover/confirmReturn` đã bắt checklist đầy đủ. Thêm: số ảnh tối thiểu (3 ảnh bàn giao, 3 ảnh nhận lại với mức TRUNG BÌNH trở lên), ảnh gắn timestamp server. Lưu cờ `Booking.staffProcedureOk` (true khi đủ checklist + ảnh).
2. Khi tranh chấp, Admin thấy cờ này. `staffProcedureOk = true` → quy tắc: thiệt hại **không** quy cho Staff (xử lý ở cọc, Phase 1/2). `false` → Admin có thể ghi nhận cảnh cáo; bồi thường từ Staff không tự động, vẫn là quyết định của Admin.
3. Đồ mức CAO đã có hồ sơ cam kết ban đầu (Phase 0) và cọc tương xứng (Phase 1), nên Staff không phải gánh chênh lệch.
4. Staff không bao giờ là bên nhận tiền cọc hoặc tiền thuê. Chỉ bàn giao, không thu hộ tiền (nhắc trong UI Staff).

### Chỉ trả khi Staff thật sự làm xong
Điều kiện trả hoa hồng Staff (đủ cả hai):
- `Booking.checkedInAt` (Staff xác nhận bàn giao) **và** `Booking.checkedOutAt` (Staff xác nhận nhận lại), do chính `assignedStaffId` thực hiện (kiểm tra qua audit log `STAFF_HANDOVER_CONFIRMED` / `STAFF_RETURN_CONFIRMED`).
- Đơn bị admin chuyển trả từ Staff khác: chia theo lượt đã làm (lượt A tính theo từng Staff, B và C tính cho Staff nhận lại).
- Đơn hủy trước bàn giao: không trả gì, hoàn 100% phí kiểm định cho khách. Đơn hủy sau khi Staff đã đi một lượt: Staff nhận phần A của lượt đó, phần còn lại hoàn cho khách (xử lý ở `refund.service`).
Thời điểm trả: cùng lúc chia hoa hồng sau cửa sổ khiếu nại (Phase 1), cho đơn giản và để Staff cũng chịu chung nhịp với Provider. **Phương án phụ** (quyết định của nhóm): trả phần A ngay sau mỗi lượt để Staff có thu nhập sớm. Khuyến nghị làm phương án chính trước.

### Vai trò Staff, một câu trả lời duy nhất
> Staff là **cộng tác viên kiểm định của sàn FlexTrip**. Admin tuyển và phân công, FlexTrip trả công. Provider không giao việc và không trả công cho Staff.

Khách tự đến lấy: đơn SELF (ý 3) không có Staff, không phí. Đơn STAFF thì Staff có mặt tại điểm hẹn, phí A thấp hơn.

## 4. Thay đổi kỹ thuật

### Schema (`npx prisma migrate dev --name add_inspection_fee`)
```prisma
model Booking {
  inspectionFee     Decimal  @default(0) @db.Decimal(10, 2)   // khách trả, = A + C
  staffProcedureOk  Boolean?
}
model Payment {
  inspectionFeePaid Decimal  @default(0) @db.Decimal(10, 2)
}
model CommissionLedger {
  staffFixedFee     Decimal  @default(0) @db.Decimal(10, 2)   // A
  staffValueFee     Decimal  @default(0) @db.Decimal(10, 2)   // B
  staffHighValueFee Decimal  @default(0) @db.Decimal(10, 2)   // C
}
```
`staffFee` cũ giữ nguyên làm tổng, để các màn hình báo cáo hiện có vẫn chạy.

### Backend
| File | Việc |
|---|---|
| `payments/constants.ts` | thêm hàm `staffEarnings({ delivery, rental, marketValue, tier, cfg })` trả `{A, B, C, inspectionFee}`; đọc số từ `SystemConfig` |
| `booking/booking.service.ts` | khi Provider duyệt và `handoverMode = STAFF`: tính và lưu `inspectionFee` |
| `payments/payments.service.ts` `payRental` | cộng `inspectionFee` vào số tiền bước 2 (cùng cọc, xem ý 9) |
| `payments/commission.service.ts` | thay `staffFee = total × 2%` bằng `A + B + C`; B vẫn `rental × 2%` lấy từ phần sàn; kiểm tra điều kiện "đã bàn giao và nhận lại"; ghi 3 cột vào ledger |
| `staff/staff-operations.service.ts` | kiểm số ảnh tối thiểu; set `staffProcedureOk` |
| `payments/refund.service.ts` | hoàn phí kiểm định khi hủy sớm |
| `system-config/config-registry.ts` | các key D7, D8 (Phase 0) |

### Frontend
| Vị trí | Việc |
|---|---|
| Trang tạo đơn/bước trả nốt | dòng "Phí kiểm định" kèm tooltip giải thích Staff làm gì, **chỉ hiện khi đơn STAFF** |
| `staff` portal | trang "Thu nhập" dự kiến cho từng đơn (A + B + C), trạng thái "chờ sau cửa sổ khiếu nại" |
| Admin `05-transactions` tab Hoa hồng | tách cột A / B / C của Staff; thẻ tổng kết "phí kiểm định thu" và "đã trả Staff" |
| Admin config | nhập số D7, D8 |

## 5. Rủi ro
- Hiện `CommissionService.split` giả định `staffFee ⊂ totalAmount`. Phí kiểm định là tiền **ngoài** `totalAmount`, nên cần xử lý `escrowOut` riêng cho khoản này (nếu tính nhầm, escrow lệch). Phải có test đối soát: tổng tiền vào = tổng chia (Provider + sàn + Staff) + cọc hoàn.
- Báo cáo doanh thu (`admin/19-revenue`) có thể đang cộng `staffFee`; phải kiểm lại sau khi đổi.
- Con số D7, D8 chưa khảo sát. Mặc định là để chạy được, trong report ghi "tham số cấu hình, sẽ hiệu chỉnh theo khảo sát".

## 6. Nghiệm thu
- [ ] Đơn 450.000đ có Staff, gặp tại điểm hẹn: Staff nhận đúng 59.000đ; Provider vẫn 90%; khách thấy phí kiểm định 50.000đ.
- [ ] Đơn máy ảnh 100 triệu: Staff nhận đúng 470.000đ (hoặc số tương ứng khi đổi config).
- [ ] Đơn SELF: không phí kiểm định, không khoản Staff, sàn 10%.
- [ ] Staff chưa xác nhận nhận lại: chưa nhận hoa hồng.
- [ ] Hủy trước bàn giao: hoàn đủ phí kiểm định.
- [ ] Đổi số trong config: đơn mới tính theo số mới, đơn cũ không đổi (đã snapshot vào ledger).
- [ ] Test đối soát tổng tiền vào/ra bằng nhau.

## 7. Trạng thái thực hiện (16/12/2026)

Đã làm (migration `add_inspection_fee`):
- Schema: `Booking.inspectionFee/staffProcedureOk`, `Payment.inspectionFeePaid`, `CommissionLedger.staffFixedFee/staffValueFee/staffHighValueFee`.
- `payments/staff-earnings.util.ts`: `staffEarnings` (A, B, C) và `computeInspectionFee` đọc cấu hình D7/D8.
- Phí kiểm định (A + C) chốt khi Provider ký duyệt và đơn là STAFF, hoặc khi Admin ép có Staff (chỉ khi khách chưa trả nốt). Thu cùng lần `payRental` với tiền thuê và cọc, vào escrow nếu trả bằng ví.
- `CommissionService.split`: Staff chỉ được trả khi có đủ `checkedInAt` và `checkedOutAt`; nhận A + B + C, B vẫn lấy từ phần sàn (8% khi có Staff, 10% khi không). Thiếu một lượt thì tính như đơn không Staff và hoàn phí kiểm định cho khách. Đơn cũ chưa có phí: Staff nhận 2% như trước.
- Quyết định kỹ thuật: cột `staffFee` giữ nguyên nghĩa là phần B, để `platformFee + staffFee + providerNet` vẫn bằng tiền thuê và các báo cáo doanh thu cũ không lệch. A và C nằm ở hai cột mới. Thu nhập Staff = A + B + C.
- Hủy đơn: `RefundService.refundInspectionFee` hoàn đủ phí một lần.
- `staffProcedureOk` ghi khi Staff nhận lại: checklist đủ, có ảnh ở cả hai lượt. Admin thấy trong hồ sơ tranh chấp.
- FE: dòng "Phí kiểm định" ở trang đơn và bước trả nốt; thẻ "Thu nhập dự kiến" ở trang Staff; Admin `05-transactions` tách A/B/C theo đơn và theo Staff.
- Test: `payments/__tests__/staff-commission.spec.ts` (10), gồm đối soát escrow.

Chưa làm / ghi chú:
- Số ảnh tối thiểu 3 chưa áp: Staff vẫn gửi một ảnh mỗi lượt (đổi DTO nhiều ảnh là việc riêng).
- Hủy sau khi Staff đã đi một lượt: hiện hoàn đủ phí, chưa trả phần A của lượt đó.
- Chưa có phương án phụ trả phần A ngay sau mỗi lượt.
- Admin config D7/D8 đã có trong registry (nhóm `commission`); chưa kiểm trên giao diện.
