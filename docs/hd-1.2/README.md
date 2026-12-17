# Kế hoạch hoàn thiện sản phẩm cho Hội đồng 1.2

Phạm vi: chỉ phần **sản phẩm** (BE + FE + demo), các ý 3, 4, 9, 10, 12 trong `docs/HD-1.1-FEEDBACK-FIX.md`. Các ý chỉ sửa report (1, 2, 5, 6, 7, 8, 11) nằm ngoài kế hoạch này.

Plan này dựa trên việc đọc code hiện tại (ngày 16/12/2026), chưa chạy lại trên môi trường thật. Chỗ nào là suy luận từ code được ghi rõ "cần verify".

## 1. Hiện trạng code, ảnh hưởng đến cả 5 ý

| Điểm | Hiện trạng (đã đọc code) | Hệ quả |
|---|---|---|
| "Tiền cọc" | `Booking.depositAmount` = 30% **tiền thuê** (`DEPOSIT_RATE = 0.3`), trả trước, 70% còn lại trả sau khi Provider duyệt. Lúc hoàn thành, hoa hồng tính trên **100%** (cọc + phần còn lại) rồi chia cho Provider | Đúng như Hội đồng nói: không có khoản nào bảo đảm bồi thường. Ý 9 là thiếu sót lớn nhất |
| Hoàn thành đơn | `COMMISSION_SPLIT` chạy ngay khi `COMPLETED` (`PaymentsService.onBookingCompleted`) | Tiền về ví Provider ngay, không có thời gian khiếu nại |
| Phạt hư hỏng | `AdminDisputesService.chargePenalty` trừ thẳng ví Traveler, báo lỗi nếu ví không đủ | Không có tiền giữ sẵn để trừ |
| Tranh chấp | `Dispute` + `StaffMediation` đã có, nhưng chưa có hạn, chưa có bằng chứng hai phía có cấu trúc, chưa có bảng quy tắc theo tình huống | Ý 4 |
| Staff | Mọi đơn bắt buộc Staff (`throwProviderHandoverBlocked`), Provider không tự bàn giao được | Ý 3 mâu thuẫn với report |
| Hoa hồng Staff | `COMMISSION_RATES.STAFF_SHARE = 0.02` trên tổng đơn | Ý 12 |
| Quá hạn | Đã có: `OverdueService` (quét 8:00), nhãn quá hạn, mở tranh chấp trả trễ từ ngày 3, gợi ý phạt `suggestLateFee`. `AUTO_START` đã bị bỏ qua (chờ Staff) | Ý 10 chỉ còn thiếu ngày đệm, báo khách sau, trừ phạt vào cọc |
| Giá trị cao | `Listing.marketValue`, `isHighValue` (ngưỡng `high_value_threshold` = 2.000.000) đã có, chỉ dùng để đổi mẫu hợp đồng | Dùng lại làm nền cho 3 mức giá trị |

## 2. Thứ tự làm và lý do

```
Phase 0  Chốt quyết định + nền (3 mức giá trị, config)        ─┐
Phase 1  Ý 9   Tiền cọc bảo đảm + giữ tiền chờ khiếu nại       │ P0, làm trước
Phase 2  Ý 4   Quy trình tranh chấp                            ─┘ (dùng tiền cọc của Phase 1)
Phase 3  Ý 3   Chế độ bàn giao (tự bàn giao / có Staff)        ─┐ P1
Phase 4  Ý 12  Hoa hồng Staff mới                              ─┘ (phụ thuộc Phase 3)
Phase 5  Ý 10  Ngày đệm + trả trễ ảnh hưởng đơn sau             P1/P2
Phase 6  Demo, dữ liệu mẫu, kiểm thử toàn luồng
```

Vì sao thứ tự này:
- Phase 1 trước Phase 2: tranh chấp cần có tiền cọc đang giữ để trừ, nếu không quy trình chỉ là thủ tục không có tiền đi kèm.
- Phase 3 trước Phase 4: phí Staff chỉ tính khi đơn thật sự có Staff, mà đơn nào có Staff do Phase 3 quyết định.
- Phase 5 để cuối vì chỉ cần dựa vào cọc (Phase 1) và tranh chấp (Phase 2) đã có, và phần lớn đã làm trong `OVERDUE-proposal.md`.

## 3. Danh sách file

| File | Ý | Phase | Ưu tiên |
|---|---|---|---|
| [00-decisions-and-foundation.md](00-decisions-and-foundation.md) | Chung | 0 | P0 |
| [09-security-deposit.md](09-security-deposit.md) | 9 | 1 | P0 |
| [04-dispute-resolution.md](04-dispute-resolution.md) | 4 | 2 | P0 |
| [03-handover-modes.md](03-handover-modes.md) | 3 | 3 | P1 |
| [12-staff-commission.md](12-staff-commission.md) | 12 | 4 | P1 |
| [10-late-return-buffer.md](10-late-return-buffer.md) | 10 | 5 | P1/P2 |
| [99-demo-and-qa.md](99-demo-and-qa.md) | Tất cả | 6 | P0 |

## 4. Cách gắn thành một câu chuyện khi bảo vệ

Cả 5 ý là **một vòng tiền khép kín**, nên trình bày theo một đơn thuê duy nhất:

1. Đơn được phân mức giá trị (Phase 0) → quyết định cần cọc bao nhiêu (Phase 1) và có cần Staff không (Phase 3).
2. Traveler trả tiền thuê + cọc bảo đảm (+ phí kiểm định nếu có Staff). Tiền nằm trong escrow.
3. Bàn giao có biên bản và ảnh (Phase 3). Staff nhận phí rõ ràng (Phase 4).
4. Trả đồ. Bắt đầu cửa sổ khiếu nại 48 giờ, tiền Provider chưa chia (Phase 1).
5. Có hư hỏng → khiếu nại → hòa giải → Admin → trừ cọc theo bảng quy tắc (Phase 2).
6. Trả trễ → ảnh hưởng đơn sau → có phương án cho khách sau, phạt trừ vào cọc (Phase 5).

Câu trả lời chốt cho Hội đồng: **sàn chỉ bảo đảm trong phạm vi tiền cọc đang giữ; phần vượt quá xử lý theo hợp đồng điện tử đã ký.**

## 5. Rủi ro lớn nhất

- Phase 1 đụng vào dòng tiền (payment, refund, commission, escrow). Phải có test cho từng đường tiền, và không đổi tên cột `depositAmount` để tránh vỡ dây chuyền (xem 09).
- Đang có thay đổi chưa commit trong working tree (`be/env.example`, lockfile, docs). Mỗi phase nên làm trên một nhánh riêng theo quy ước use case (ví dụ `feat/PAY-07`), không gộp vào thay đổi cũ.
- Dữ liệu cũ: listing không có `marketValue` phải có đường xử lý mặc định (xem 00).
