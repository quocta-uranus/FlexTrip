# Phase 0 — Quyết định cần chốt và phần nền dùng chung

Ưu tiên: **P0**. Ước lượng: 1 ngày (0,5 ngày chốt số, 0,5 ngày code).

Phần "Việc cần nhóm chốt" trong `HD-1.1-FEEDBACK-FIX.md` chưa có số. Dưới đây là **giá trị đề xuất mặc định** để code chạy được ngay. Tất cả lưu trong `SystemConfig` (`be/src/modules/system-config/config-registry.ts`), nên đổi số sau không cần sửa code. Nhóm chỉ cần xác nhận hoặc sửa số, đặc biệt các số về tiền Staff cần đối chiếu khảo sát thực tế ở Đà Nẵng.

## 1. Bảng quyết định

| # | Quyết định | Đề xuất | Cần khảo sát? | Key config |
|---|---|---|---|---|
| D1 | Ngưỡng mức TRUNG BÌNH | từ 5.000.000đ giá trị thiết bị | Không | `value_tier_mid` |
| D2 | Ngưỡng mức CAO | từ 10.000.000đ | Không | `value_tier_high` |
| D3 | Tiền cọc bảo đảm (% giá trị thiết bị) | THẤP 15%, TRUNG BÌNH 20%, CAO 25% | Không (khoảng 15–25% đã có trong biên bản) | `deposit_rate_low/mid/high` |
| D4 | Thời gian khiếu nại sau khi trả đồ | 48 giờ | Không | `claim_window_hours` |
| D5 | Admin xử lý tranh chấp | 3 ngày làm việc | Không | `dispute_sla_working_days` |
| D6 | Khi nào bắt buộc Staff | mức TRUNG BÌNH trở lên, hoặc khách đang có tranh chấp/nợ, hoặc Admin ép. Khách mới chỉ bắt buộc khi Admin bật cờ (mặc định tắt) | Không | `staff_required_new_traveler` (bật/tắt, mặc định tắt) |
| D7 | Phí kiểm định mỗi lượt (khách trả) | 25.000đ nếu gặp tại điểm hẹn, 40.000đ nếu giao tận nơi | **Có** | `staff_fee_per_trip_meet`, `staff_fee_per_trip_delivery` |
| D8 | Phụ phí đồ giá trị cao | 0,3% giá trị thiết bị, trần 300.000đ, chỉ mức CAO | **Có** | `staff_fee_high_value_pct`, `staff_fee_high_value_cap` |
| D9 | Phần Staff theo giá trị đơn | giữ 2% tiền thuê, lấy từ phần của sàn (như hiện tại) | Không | dùng `COMMISSION_RATES.STAFF_SHARE` |
| D10 | Ai chịu khoản tăng | Khách trả phí kiểm định (D7, D8). Provider không bị trừ thêm | Không | — |
| D11 | Ngày đệm giữa hai đơn | 1 ngày | Không | `rental_buffer_days` |
| D12 | Mức phạt trả trễ | số ngày trễ × giá thuê một ngày (đã chốt trong `OVERDUE-proposal.md`) | Không | — |
| D13 | Bên thứ ba xác nhận đồ giá trị cao | hóa đơn mua + ảnh có tem/serial; xác nhận bởi cửa hàng bán hoặc trung tâm bảo hành. Bảo hiểm: **tùy chọn** ở bản 1.2 | Không | — |
| D14 | Đồ chưa có `marketValue` (dữ liệu cũ) | coi là mức THẤP, cọc = 3 × giá thuê một ngày | Không | — |

Lưu ý về D1/D2 (đã đọc lại code khi làm Phase 0): ngưỡng thực sự đang dùng là hằng số `HIGH_VALUE_THRESHOLD = 5_000_000` cứng trong `listings.service.ts`. Key `high_value_threshold` (2 triệu) trong registry **không được code nào đọc**. Phase 0 xóa hằng số và key đó, thay bằng `value_tier_mid`/`value_tier_high`. Hệ quả: đồ từ 5 đến dưới 10 triệu không còn được đánh dấu `isHighValue` (mẫu hợp đồng giá trị cao) và không cần hồ sơ cam kết, chỉ thành mức TRUNG BÌNH.

## 2. Việc code của Phase 0

### 2.1 Hàm phân mức giá trị (một nguồn duy nhất)
File mới `be/src/modules/listings/value-tier.util.ts`:
- `type ValueTier = 'LOW' | 'MID' | 'HIGH'`
- `valueTierOf(marketValue: number | null, cfg)`: null → `LOW` (D14).
- Mọi nơi cần phân mức (cọc, Staff, hợp đồng, FE) đều gọi hàm này, không tự so sánh ngưỡng.

### 2.2 Cấu hình
Thêm các key ở bảng trên vào `config-registry.ts`, nhóm `policies` (số tiền Staff vào nhóm `commission`). Có validator min/max sẵn trong registry, cứ theo mẫu hiện có.

### 2.3 Schema (một migration gộp cho nhiều phase)
Dùng `npx prisma migrate dev --name hd12_foundation`, không viết migration tay. Phase 0 chỉ thêm:
- `Listing.valueTier` **không cần** thêm cột (tính từ `marketValue`). Chỉ giữ `isHighValue` đồng bộ với `valueTier === 'HIGH'` khi tạo/sửa listing (`listings.service.ts` dòng ~76 và ~420).
- Các cột khác thêm ở từng phase (xem file mỗi ý) để mỗi migration nhỏ và dễ lùi.

### 2.4 `marketValue` bắt buộc khi đăng mới
`listings.dto.ts` (dòng ~238): `marketValue` đang optional. Đổi thành bắt buộc cho listing mới/gửi duyệt, để mọi đơn mới đều có cọc tính được. Listing cũ không bị chặn (D14).

### 2.5 Hồ sơ cam kết đồ giá trị cao (mức CAO)
Biên bản yêu cầu: Provider nộp đơn cam kết tình trạng, có xác nhận bên thứ ba, Admin duyệt rồi mới đăng, hồ sơ gắn vào hợp đồng.
- Thêm trên `Listing`: `conditionCommitmentUrls String[]`, `conditionVerifiedBy String?` (mô tả bên xác nhận), `highValueApprovedAt DateTime?`, `highValueApprovedById String?`.
- BE: listing mức CAO chỉ chuyển sang `ACTIVE` khi có `conditionCommitmentUrls` + Admin duyệt (luồng duyệt listing có sẵn ở `admin/listings`, thêm điều kiện).
- FE: form listing thêm khối "Hồ sơ cam kết tình trạng" hiện khi `marketValue ≥ ngưỡng CAO` (`fe/src/app/(main)/...` listing form của Provider).
- Hợp đồng: `contracts.service.ts` đã có `conditionNote`; đính kèm danh sách URL hồ sơ vào `Contract.productConditionNote` hoặc phụ lục (đã có "Phụ lục" trong `CONTRACT-LEGAL-proposal.md` mục 7.4). Đây là "tình trạng ban đầu" làm căn cứ ở Phase 2.

## 3. Nghiệm thu Phase 0
- [ ] Đổi `value_tier_mid` ở trang `/admin/08-ai-config` hoặc trang config → mức của listing đổi theo, không cần deploy.
- [ ] Tạo listing 3M / 7M / 15M → mức THẤP / TRUNG BÌNH / CAO.
- [ ] Listing 15M không có hồ sơ cam kết → không thể chuyển ACTIVE.
- [ ] Listing cũ không có `marketValue` vẫn đặt được (mức THẤP).
- [ ] `npx tsc --noEmit` sạch ở `be/` và `fe/`.

## 4. Câu hỏi còn mở cho nhóm
1. Số ở D7, D8 chốt sau khảo sát, nhưng nên có **đúng một con số** để demo; có thể ghi rõ trong report là "giá trị khởi tạo, Admin chỉnh được".
2. D6 "khách mới phải có Staff": có làm đa số đơn demo cần Staff không? Nếu demo muốn thấy luồng tự bàn giao thì tài khoản demo phải có sẵn lịch sử (xem `99-demo-and-qa.md`).
