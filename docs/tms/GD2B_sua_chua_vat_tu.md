# TMS – GĐ2B: SỬA CHỮA, BÁO GIÁ, VẬT TƯ PHỤ TÙNG, CHỐNG KHAI KHỐNG (Trạm BDSC)

> Trạng thái: **ĐÃ DUYỆT và ĐÃ LÀM** — migration 051 + 052 áp 2026-11-10, trang /tms/repairs + /tms/parts, tab hồ sơ xe, thẻ Dashboard, push — v0.48.0
> DDL nháp: [`GD2B_ddl_051.sql`](GD2B_ddl_051.sql) (thêm giá trị ENUM — tách riêng vì giá trị ENUM mới không dùng được trong cùng giao dịch) + [`GD2B_ddl_052.sql`](GD2B_ddl_052.sql) → ca làm chép thành `supabase/migrations/051_tms_repair_enum.sql`, `052_tms_repair.sql`.
> Đã chạy thử DDL + 49 bước trong `BEGIN … ROLLBACK` trên DB thật: **49/49 đạt**, DB không đổi (mục 4.6).
> Nền: GĐ1 (042–043), GĐ2A (044–045), GĐ3 (046), GĐ4 (047–048). Chuẩn chung: [`../TMS_PROMPT.md`](../TMS_PROMPT.md).

---

## 1. Phạm vi, vai trò, ma trận phân quyền

### 1.1 Phạm vi
| Nhóm | Bảng / hàm | Ghi chú |
|---|---|---|
| Phiếu sửa chữa / bảo dưỡng | `repair_orders` | một phiếu = một lần xe vào xưởng; nguồn: sự cố GĐ4, kiểm tra xe lỗi GĐ4, Đội xe đề nghị, BDSC phát hiện, bảo dưỡng định kỳ |
| Báo giá | `repair_quotes` + `repair_quote_items` | nhiều báo giá / phiếu (trạm tự làm hoặc gara ngoài) để so sánh; báo giá **bổ sung** khi phát sinh |
| Duyệt | RPC `tms_repair_submit` / `tms_repair_decide` | cấp duyệt theo **ngưỡng tiền (tham số)**; người duyệt ≠ người lập |
| Thực hiện + nghiệm thu | RPC `tms_repair_start` / `tms_repair_item_done` / `tms_repair_finish` / `tms_repair_accept` | nghiệm thu **2 bên**: BDSC báo xong, Đội xe nhận xe |
| Danh mục phụ tùng / vật tư | `parts` | tuổi thọ km/tháng, có phải thu hồi phụ tùng cũ, theo vị trí (lốp…) |
| Kho phụ tùng Trạm | `part_stock_moves` + RPC `tms_part_stock()` | nhập / xuất (tự động khi nghiệm thu) / trả lại / điều chỉnh; tồn không âm |
| File, ảnh bằng chứng | `repair_files` + bucket `tms-vehicle-docs` (thư mục `<xe>/sua_chua/<phiếu>/`) | ảnh hư hỏng, báo giá scan, **ảnh phụ tùng cũ**, phụ tùng mới, hoá đơn, biên bản; SHA-256 không trùng |
| Nhà cung cấp | `vendors.kinds` (thêm cột) | một nhà cung cấp có thể là nhà xe / **gara** / **bán phụ tùng** |
| Trạng thái kỹ thuật xe | gọi lại cơ chế GĐ2A (`v75.tms_tech_rpc`) | xe nằm xưởng ⇒ `sua_chua` (tự chặn gán xe qua `tms_vehicle_can_assign`); nghiệm thu ⇒ `san_sang` |
| Liên kết | `maintenance_records.work_order_ref` (FK), `trip_incidents.repair_order_id` | phiếu bảo dưỡng ⇒ tự ghi `maintenance_records`; phiếu từ sự cố ⇒ sự cố tự chuyển Đang xử lý / Đã xử lý |
| Cảnh báo | `tms_alerts` loại mới `repair` | xe nằm xưởng quá N ngày, phiếu chờ duyệt quá N ngày |

**Không thuộc GĐ2B:** thanh toán / công nợ gara và nhà cung cấp phụ tùng (**GĐ6** — dữ liệu hoá đơn đã lưu sẵn ở đây); trạm xăng nội bộ (GĐ5); xe thuê ngoài (nhà xe tự sửa — chỉ đổi trạng thái kỹ thuật như GĐ2A).

### 1.2 Vai trò dùng trong GĐ2B
| Vai trò | Cách nhận biết | Ghi chú |
|---|---|---|
| BDSC | `tms_has_role('bdsc')` | cán bộ Trạm Kỹ thuật – Sửa chữa (`TKT_SC`) |
| **Trưởng trạm BDSC** | `tms_has_role('bdsc')` **và** `users.role = 'truong_phong'` | [GIẢ ĐỊNH] duyệt cấp 1; điều chỉnh kho. Hàm `tms_is_bdsc_head()` |
| Đội xe | `tms_has_role('doi_xe', đội của xe)` | lập yêu cầu, **nhận xe (nghiệm thu bên 2)** |
| BGĐ | `tms_has_role('bgd')` | duyệt cấp 2 (trên ngưỡng) |
| KTTC | `tms_has_role('kttc')` | xem chi phí, hoá đơn; xuất Excel |
| KHKD, TCHC | `tms_is_staff()` | chỉ xem |
| admin_he_thong | `is_admin_he_thong()` | toàn quyền (vẫn bị chặn "tự lập tự duyệt") |
| Lái xe | — | không vào màn hình sửa chữa; báo sự cố qua app GĐ4 như cũ |

### 1.3 Ma trận phân quyền (X=Xem, T=Tạo, S=Sửa, D=Duyệt, Xo=Huỷ)
| Đối tượng | BDSC | Trưởng trạm | Đội xe (xe đội mình) | BGĐ | KTTC | KHKD/TCHC |
|---|---|---|---|---|---|---|
| Phiếu sửa chữa — lập yêu cầu | X T | X T | X T | X | X | X |
| Phiếu — tiếp nhận, chẩn đoán | X S | X S | X | X | X | X |
| Báo giá (nháp) | X T S | X T S | X | X | X | X |
| Duyệt báo giá ≤ ngưỡng 1 | – | **D** | – | D | – | – |
| Duyệt báo giá > ngưỡng 1 | – | – | – | **D** | – | – |
| Thực hiện, ghi hạng mục, ảnh phụ tùng cũ | X T S | X T S | X | X | X | X |
| Báo hoàn thành (bên 1) | S | S | – | – | – | – |
| Nghiệm thu nhận xe (bên 2) | – | – | **D** | D | – | – |
| Huỷ phiếu | Xo (chưa duyệt) | Xo | Xo (khi còn "Yêu cầu") | Xo | – | – |
| Danh mục phụ tùng | X T S | X T S | X | X | X | X |
| Nhập kho / trả lại | X T | X T | – | X | X | – |
| Điều chỉnh kho | – | T | – | X | X | – |
| Nhà cung cấp loại gara / phụ tùng | X T S | X T S | X | X | X S | X (KHKD T S như GĐ1) |

RLS: đọc = `tms_is_staff()`; ghi bảng báo giá/hạng mục/kho/danh mục = BDSC; **mọi chuyển trạng thái phiếu chỉ qua RPC** (trigger chặn sửa thẳng cột `status` và các cột duyệt/nghiệm thu — giống cách `tech_status` GĐ2A).

---

## 2. Business Rules

| Mã BR | Mô tả | Điều kiện | Hành động hệ thống | Mức |
|---|---|---|---|---|
| BR-G2B-01 | Chỉ sửa xe V75 | xe `ownership = thue_ngoai` | từ chối lập phiếu (nhà xe tự sửa; dùng "Trạng thái kỹ thuật" GĐ2A) | CHẶN |
| BR-G2B-02 | Đội xe chỉ lập phiếu cho xe đội mình | `doi_xe` khác đội của xe | từ chối | CHẶN |
| BR-G2B-03 | Phiếu từ sự cố | `incident_id` có giá trị | xe của phiếu = xe của sự cố; một sự cố chỉ một phiếu đang mở; sự cố ⇒ "Đang xử lý" | CHẶN |
| BR-G2B-04 | Xe đã có phiếu đang mở | cùng xe, phiếu chưa xong/chưa huỷ | trả cảnh báo kèm mã phiếu (gộp vào phiếu cũ nếu cùng việc) | CẢNH BÁO |
| BR-G2B-05 | Tiếp nhận phải ghi km vào xưởng | `tms_repair_receive` | ghi `odometer_readings` (nguồn `bao_duong`, ghi chú mã phiếu) — km lùi bị chặn theo GĐ2A | CHẶN |
| BR-G2B-06 | Xe nằm xưởng | `off_road = true` khi tiếp nhận | `tech_status = sua_chua` (ghi chú mã phiếu) ⇒ GĐ3 tự chặn gán; trả danh sách lệnh đã gán trùng thời gian để Đội xe đổi xe | CHẶN gán xe |
| BR-G2B-07 | Báo giá phải có ít nhất 1 hạng mục, tổng > 0 | trình duyệt | từ chối | CHẶN |
| BR-G2B-08 | Đủ số báo giá so sánh | sửa ở **gara ngoài** và tổng ≥ `repair_min_quotes.amount` (10.000.000 đ) | phải có ≥ `count` (2) báo giá của **các nhà cung cấp khác nhau** trong cùng lượt, trừ khi ghi lý do "chỉ định" (BGĐ duyệt) | CHẶN |
| BR-G2B-09 | Cấp duyệt theo ngưỡng | tổng **cộng dồn** (đã duyệt + báo giá này) | ≤ ngưỡng 1 (5.000.000 đ): Trưởng trạm hoặc BGĐ; > ngưỡng 1: chỉ BGĐ (tham số `repair_approval_levels`) | CHẶN |
| BR-G2B-10 | Không tự lập tự duyệt | người duyệt = người lập hoặc trình báo giá | từ chối | CHẶN |
| BR-G2B-11 | Thay sớm bất thường | phụ tùng có tuổi thọ; lần thay trước **cùng xe + cùng phụ tùng (+ cùng vị trí)** mới dùng < `part_early_replace_pct` (50%) tuổi thọ km **hoặc** tháng | gắn cờ `thay_som` + nội dung (lần trước: ngày, km, phiếu); **bắt buộc giải trình** mới trình duyệt được; người duyệt thấy cờ đỏ | CẢNH BÁO + bắt giải trình |
| BR-G2B-12 | Còn bảo hành | lần thay trước còn hạn bảo hành (tháng hoặc km) | cờ `con_bao_hanh`: "yêu cầu nhà cung cấp bảo hành"; dòng đó phải ghi giải trình nếu vẫn tính tiền | CẢNH BÁO + bắt giải trình |
| BR-G2B-13 | Giá cao bất thường | đơn giá > trung vị 5 lần duyệt gần nhất của cùng phụ tùng (mọi nhà cung cấp) × (1 + `part_price_alert_pct` 20%) | cờ `gia_cao` + giá trung vị + nhà cung cấp rẻ nhất gần đây | CẢNH BÁO |
| BR-G2B-14 | Thay quá nhiều trong kỳ | cùng xe, cùng phụ tùng, số lần thay trong 12 tháng > `part_max_per_year` của phụ tùng | cờ `lap_lai` | CẢNH BÁO + bắt giải trình |
| BR-G2B-15 | Báo giá đã trình / đã duyệt không sửa | sửa hạng mục khi báo giá ≠ nháp | trigger chặn; phát sinh thì lập **báo giá bổ sung** | CHẶN |
| BR-G2B-16 | Chỉ bắt đầu sửa khi đã duyệt | `tms_repair_start` khi chưa có báo giá duyệt | từ chối (trừ phiếu "khẩn" — xem BR-17) | CHẶN |
| BR-G2B-17 | Sửa khẩn trên đường | `priority = khan` | được bắt đầu trước, nhưng phải trình báo giá **trong 24h** (`repair_urgent_quote_hours`); quá hạn ⇒ cảnh báo Trưởng trạm + BGĐ | CẢNH BÁO |
| BR-G2B-18 | Phát sinh | cần thêm hạng mục khi đang sửa | báo giá bổ sung phải duyệt (cấp theo tổng cộng dồn) trước khi báo hoàn thành | CHẶN |
| BR-G2B-19 | Ghi kết quả từng hạng mục | báo hoàn thành | mọi hạng mục của báo giá đã duyệt phải có `done_qty` (0 = không làm, ghi lý do); `done_qty ≤ qty` duyệt | CHẶN |
| BR-G2B-20 | Thu hồi phụ tùng cũ | phụ tùng có `return_old_required` và `done_qty > 0` | phải có **ảnh phụ tùng cũ** gắn đúng hạng mục + nơi để phụ tùng cũ (nhập kho phế liệu / trả bảo hành / gara giữ …) | CHẶN |
| BR-G2B-21 | Ảnh không dùng lại | SHA-256 trùng file đã có (mọi phiếu) | từ chối tải lên ("ảnh đã dùng ở phiếu …") | CHẶN |
| BR-G2B-22 | Hoá đơn gara ngoài | sửa ở gara ngoài, báo hoàn thành | bắt buộc số hoá đơn, MST người bán, ngày, số tiền, file | CHẶN |
| BR-G2B-23 | Hoá đơn trùng | cùng MST người bán + số hoá đơn đã có ở phiếu khác hoặc phiếu nhập kho | từ chối | CHẶN |
| BR-G2B-24 | Tiền hoá đơn vượt duyệt | số tiền hoá đơn > tổng đã duyệt | từ chối báo hoàn thành (lập báo giá bổ sung) | CHẶN |
| BR-G2B-25 | Nghiệm thu 2 bên | `tms_repair_accept` | người nhận xe = Đội xe của xe (hoặc BGĐ), **khác** người báo hoàn thành; ghi km ra xưởng (không lùi) | CHẶN |
| BR-G2B-26 | Nghiệm thu không đạt | Đội xe từ chối nhận | phiếu về "Đang sửa" + ghi chú lý do; xe vẫn `sua_chua` | GHI NHẬN |
| BR-G2B-27 | Hoàn thành ⇒ xe sẵn sàng | nghiệm thu đạt | `tech_status = san_sang` **nếu** xe không còn phiếu nằm xưởng khác; sự cố ⇒ "Đã xử lý" | GHI NHẬN |
| BR-G2B-28 | Phiếu bảo dưỡng | phiếu có `maintenance_level_id`, nghiệm thu | tự tạo `maintenance_records` (ngày ra xưởng, km ra, chi phí, `work_order_ref`) ⇒ kế hoạch BD cập nhật như GĐ2A | GHI NHẬN |
| BR-G2B-29 | Xuất kho tự động | hạng mục `from_stock` có `done_qty > 0`, nghiệm thu | tạo phiếu xuất kho gắn phiếu sửa; **tồn không đủ ⇒ chặn nghiệm thu** | CHẶN |
| BR-G2B-30 | Tồn kho không âm | xuất / điều chỉnh giảm | trigger kiểm tra tồn | CHẶN |
| BR-G2B-31 | Giá xuất kho | xuất | bình quân gia quyền các lần nhập (tính tại thời điểm xuất) | GHI NHẬN |
| BR-G2B-32 | Điều chỉnh kho | `move_type = dieu_chinh` | chỉ Trưởng trạm, bắt buộc ghi chú | CHẶN |
| BR-G2B-33 | Huỷ phiếu | huỷ | bắt buộc lý do; đã có báo giá duyệt thì chỉ Trưởng trạm/BGĐ huỷ; trả `tech_status` nếu không còn phiếu khác; sự cố về "Mở" | CHẶN |
| BR-G2B-34 | Không sửa thẳng trạng thái | UPDATE cột `status`, duyệt, nghiệm thu, hoá đơn | trigger chặn ngoài RPC | CHẶN |
| BR-G2B-35 | Xe nằm xưởng lâu | `dang_sua`/`tiep_nhan`/`cho_duyet` quá `repair_overdue_days` (7) ngày | cảnh báo `repair` (Dashboard + push Trưởng trạm, Đội xe) | CẢNH BÁO |
| BR-G2B-36 | Chờ duyệt lâu | `cho_duyet` > 2 ngày | cảnh báo người duyệt | CẢNH BÁO |
| BR-G2B-37 | Mọi thay đổi có nhật ký | mọi bảng GĐ2B | trigger `audit_row()` → `activity_logs` | GHI NHẬN |

---

## 3. Data fields

### 3.1 `parts` — danh mục phụ tùng / vật tư
| Trường | Kiểu | BB | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(30) | ✓ | UNIQUE | PT-LOP-215 |
| name | varchar(255) | ✓ | | Lốp 215/70R16 |
| item_type | `repair_item_type` | ✓ | `phu_tung` / `vat_tu` | phu_tung |
| category | varchar(30) | ✓ | lop, phanh, ac_quy, dau_mo, loc, dien, dieu_hoa, gam, dong_co, than_vo, khac | lop |
| unit | varchar(20) | ✓ | | chiếc |
| life_km | integer | | > 0 | 40000 |
| life_months | smallint | | > 0 | 36 |
| max_per_year | smallint | | > 0 (BR-14) | 2 |
| return_old_required | boolean | ✓ | mặc định false | true |
| track_position | boolean | ✓ | lốp, má phanh theo bánh… | true |
| note | text | | | |
| audit + `deleted_at` | | | | |

Seed [GIẢ ĐỊNH] ~15 dòng phổ biến (lốp, má phanh trước/sau, ắc quy, lọc dầu, lọc gió, lọc nhiên liệu, dầu máy, dầu hộp số, nước làm mát, gas điều hoà, bóng đèn pha, gạt mưa, dây curoa, giảm xóc). V75 sửa lại theo thực tế.

### 3.2 `repair_orders` — phiếu sửa chữa / bảo dưỡng
| Trường | Kiểu | BB | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(30) | ✓ | UNIQUE, tự sinh `SC-YYYY-NNNN` | SC-2026-0012 |
| vehicle_id | uuid FK vehicles | ✓ | xe V75 | |
| team_department_id | uuid FK departments | ✓ | chép đội của xe lúc lập (định tuyến quyền/thông báo) | |
| kind | `repair_kind` | ✓ | `sua_chua` / `bao_duong` | sua_chua |
| source | `repair_source` | ✓ | `su_co`, `kiem_tra_xe`, `doi_xe`, `bdsc`, `dinh_ky` | su_co |
| incident_id | uuid FK trip_incidents | | UNIQUE khi phiếu chưa huỷ | |
| maintenance_level_id | uuid FK maintenance_levels | | bắt buộc nếu kind = bao_duong | BD1 |
| priority | `repair_priority` | ✓ | `thuong` / `khan` | thuong |
| description | text | ✓ | tình trạng người lập mô tả | Phanh kêu, lệch lái |
| diagnosis | text | | BDSC chẩn đoán | Má phanh trước mòn hết |
| off_road | boolean | ✓ | xe phải nằm xưởng | true |
| place | `repair_place` | | `tram` / `gara_ngoai` — theo báo giá được duyệt | gara_ngoai |
| vendor_id | uuid FK vendors | | gara được chọn | |
| status | `repair_status` | ✓ | sơ đồ 4.2 | yeu_cau |
| in_at / odometer_in_km | timestamptz / numeric(10,1) | khi tiếp nhận | km không lùi | 125.400 |
| approved_total | numeric(18,0) | ✓ | mặc định 0; cộng dồn các báo giá duyệt | 3.850.000 |
| started_at | timestamptz | | | |
| finished_by / finished_at | uuid / timestamptz | | bên 1 (BDSC) | |
| invoice_no, invoice_seller_tax, invoice_date, invoice_amount | varchar(50), varchar(14), date, numeric(18,0) | gara ngoài | MST 10 hoặc 13 số; UNIQUE (MST, số HĐ) toàn hệ thống (cùng `part_stock_moves`) | 0001234 / 0101234567 |
| invoice_file_id | uuid FK repair_files | gara ngoài | | |
| warranty_months / warranty_km | smallint / integer | | bảo hành chung của lần sửa | 6 / 10.000 |
| accepted_by / accepted_at / odometer_out_km / accept_note | | khi nghiệm thu | bên 2 ≠ bên 1 | |
| out_at | timestamptz | | = accepted_at | |
| actual_total | numeric(18,0) | | tính lúc nghiệm thu = Σ done_qty × đơn giá | 3.850.000 |
| cancel_reason | text | | bắt buộc khi huỷ | |
| audit | created/updated | | | |

### 3.3 `repair_quotes` — báo giá
| Trường | Kiểu | BB | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| order_id | uuid FK | ✓ | | |
| code | varchar(30) | ✓ | UNIQUE, `<mã phiếu>-BGn` | SC-2026-0012-BG2 |
| round | smallint | ✓ | 1 = lượt đầu, 2.. = bổ sung | 1 |
| is_supplement | boolean | ✓ | round > 1 | false |
| place | `repair_place` | ✓ | | gara_ngoai |
| vendor_id | uuid FK vendors | khi gara ngoài | vendor có kind `gara`; NULL khi trạm | |
| quote_date | date | ✓ | | 2026-11-12 |
| total_amount | numeric(18,0) | ✓ | trigger cộng hạng mục (đã gồm VAT) | 3.850.000 |
| file_id | uuid FK repair_files | | scan báo giá (bắt buộc với gara ngoài khi trình) | |
| sole_source_reason | text | | lý do chỉ định khi thiếu báo giá so sánh (BR-08) | |
| status | `repair_quote_status` | ✓ | `nhap`, `trinh`, `duyet`, `tu_choi`, `khong_chon` | nhap |
| submitted_by/at, decided_by/at, decision_note | | | | |
| audit | | | | |

### 3.4 `repair_quote_items` — hạng mục báo giá / thực hiện
| Trường | Kiểu | BB | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| quote_id | uuid FK | ✓ | | |
| line_no | smallint | ✓ | | 1 |
| item_type | `repair_item_type` | ✓ | `phu_tung`, `vat_tu`, `nhan_cong`, `dich_vu_ngoai` | phu_tung |
| part_id | uuid FK parts | phu_tung/vat_tu | (phát sinh ngoài danh mục: thêm danh mục trước) | |
| description | varchar(255) | ✓ | | Má phanh trước |
| position | varchar(30) | khi `track_position` | truoc_trai, truoc_phai, sau_trai, sau_phai, du_phong, … | truoc_trai |
| unit | varchar(20) | ✓ | | bộ |
| qty | numeric(10,2) | ✓ | > 0 | 1 |
| unit_price | numeric(18,0) | ✓ | ≥ 0 | 850.000 |
| amount | numeric(18,0) | sinh | qty × unit_price (làm tròn) | 850.000 |
| from_stock | boolean | ✓ | lấy từ kho Trạm (chỉ khi `place = tram`) | false |
| warranty_months / warranty_km | smallint / integer | | | 6 / 10.000 |
| flags | text[] | sinh | `thay_som`, `con_bao_hanh`, `gia_cao`, `lap_lai` | {thay_som} |
| flag_note | text | sinh | giải thích cờ | Thay lần trước 03/06/2026 ở 118.000 km (SC-2026-0005), mới chạy 7.400/30.000 km |
| justification | text | khi có cờ thay_som/con_bao_hanh/lap_lai | ≥ 10 ký tự | Va chạm làm vỡ |
| done_qty | numeric(10,2) | khi báo xong | 0 ≤ done_qty ≤ qty | 1 |
| done_note | text | khi done_qty < qty | | |
| new_part_serial | varchar(100) | | số seri/DOT lốp, ắc quy | DOT 3524 |
| old_part_disposition | `old_part_disposition` | khi `return_old_required` | `nhap_phe_lieu`, `tra_bao_hanh`, `gara_giu`, `huy_bo` | nhap_phe_lieu |

### 3.5 `repair_files`
| Trường | Kiểu | BB | Ràng buộc |
|---|---|---|---|
| order_id | uuid FK | ✓ | |
| item_id | uuid FK repair_quote_items | ảnh phụ tùng cũ/mới | |
| kind | `repair_file_kind` | ✓ | `hu_hong`, `bao_gia`, `phu_tung_cu`, `phu_tung_moi`, `hoa_don`, `bien_ban`, `sau_sua`, `khac` |
| storage_path | text | ✓ | `<vehicle_id>/sua_chua/<order_id>/<uuid>.<đuôi>` trong bucket `tms-vehicle-docs` |
| sha256 | char(64) | ✓ | UNIQUE toàn bảng (BR-21) |
| taken_at, lat, lng | | | ảnh chụp trong app (dùng lại camera GĐ4) |
| created_by/at | | | |

### 3.6 `part_stock_moves` — sổ kho Trạm
| Trường | Kiểu | BB | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(30) | ✓ | UNIQUE `NK-/XK-/DC-YYYY-NNNN` | NK-2026-0003 |
| part_id | uuid FK parts | ✓ | | |
| move_type | `stock_move_type` | ✓ | `nhap`, `xuat`, `tra_lai`, `dieu_chinh` | nhap |
| qty | numeric(10,2) | ✓ | ≠ 0; nhap/tra_lai > 0; xuat < 0; dieu_chinh ±, tồn sau ≥ 0 | 4 |
| unit_price | numeric(18,0) | nhap | ≥ 0; xuất = bình quân | 1.950.000 |
| vendor_id | uuid FK vendors | nhap | kind `phu_tung` | |
| invoice_no / invoice_seller_tax / invoice_date | | nhap | trùng (MST + số) với HĐ khác ⇒ chặn | |
| repair_order_id / quote_item_id | uuid FK | xuat | | |
| file_id | uuid FK repair_files | | hoá đơn nhập | |
| moved_at | timestamptz | ✓ | | |
| note | text | dieu_chinh | bắt buộc khi điều chỉnh | |
| audit | | | chỉ INSERT (không sửa/xoá — sai thì điều chỉnh) | |

### 3.7 Cột thêm vào bảng có sẵn
| Bảng | Cột | Ghi chú |
|---|---|---|
| `vendors` | `kinds vendor_kind[] NOT NULL DEFAULT '{cho_thue_xe}'` | `cho_thue_xe`, `gara`, `phu_tung`; BDSC được thêm/sửa nhà cung cấp chỉ có `gara`/`phu_tung` |
| `trip_incidents` | `repair_order_id uuid FK repair_orders` | |
| `maintenance_records` | FK `work_order_ref → repair_orders(id)` | cột đã có từ GĐ2A |
| `tms_alerts` | dùng thêm `repair_order_id uuid FK` | ENUM `tms_alert_type` thêm `repair` (migration 051) |

### 3.8 Tham số mới (`tms_settings`)
| Khoá | Giá trị mặc định | Ý nghĩa |
|---|---|---|
| `repair_approval_levels` | `[{"max":5000000,"approver":"bdsc_head"},{"max":null,"approver":"bgd"}]` | [GIẢ ĐỊNH] ngưỡng duyệt theo tổng cộng dồn — theo Quy chế chi tiêu nội bộ |
| `repair_min_quotes` | `{"amount":10000000,"count":2}` | [GIẢ ĐỊNH] gara ngoài từ 10 triệu cần 2 báo giá |
| `part_early_replace_pct` | `50` | thay lại khi mới dùng < 50% tuổi thọ ⇒ cờ |
| `part_price_alert_pct` | `20` | đơn giá > trung vị + 20% ⇒ cờ |
| `repair_overdue_days` | `7` | xe nằm xưởng quá N ngày ⇒ cảnh báo |
| `repair_urgent_quote_hours` | `24` | sửa khẩn phải trình báo giá trong N giờ |

---

## 4. SQL DDL, trạng thái

### 4.1 DDL
- **051_tms_repair_enum.sql** (1 dòng): `alter type public.tms_alert_type add value if not exists 'repair';` — tách riêng vì giá trị ENUM mới không dùng được trong cùng giao dịch.
- **052_tms_repair.sql** — toàn bộ trong [`GD2B_ddl_052.sql`](GD2B_ddl_052.sql): 11 ENUM, 6 bảng mới (`parts`, `repair_orders`, `repair_files`, `repair_quotes`, `repair_quote_items`, `part_stock_moves`), 4 cột/FK trên bảng cũ, 6 tham số, 15 seed phụ tùng [GIẢ ĐỊNH], 16 RPC + 10 hàm nội bộ/trigger, touch + audit, RLS + REVOKE anon, chính sách Storage thêm thư mục `sua_chua/`, `tms_daily_job()` thêm cảnh báo sửa chữa.
- Thay `tms_maintenance_record_apply()` (044): phiếu bảo dưỡng sinh từ phiếu sửa chữa **không ghi thêm km lúc 12:00** (km vào/ra xưởng đã ghi theo giờ thật — tránh xung đột "km lùi" khi xe vào xưởng buổi chiều).
- `tms_generate_alerts()` đóng mọi cảnh báo không nằm trong tập của nó ⇒ `tms_repair_alerts()` chạy **sau** trong cùng `tms_daily_job()` và mở lại cảnh báo sửa chữa còn hiệu lực (không phải sửa hàm 044).
- Edge Function `tms-notify`: ca làm thêm định tuyến loại `repair` → BDSC + Đội xe của xe (+ BGĐ khi "chờ duyệt").

Điểm chính:
- **Cờ chống khai khống tính bằng trigger** trên `repair_quote_items` (trước INSERT/UPDATE) → không phụ thuộc giao diện, người duyệt luôn thấy.
- **Báo giá khoá khi đã trình**: trigger chặn mọi thay đổi hạng mục khi báo giá ≠ `nhap`, trừ các cột thực hiện (`done_qty`, `done_note`, `new_part_serial`, `old_part_disposition`) qua RPC.
- **Trạng thái phiếu chỉ đổi qua RPC** (cờ phiên `v75.tms_repair_rpc`, giống `v75.tms_tech_rpc`).
- **Trạng thái kỹ thuật xe**: RPC sửa chữa gọi lại cơ chế GĐ2A (bật `v75.tms_tech_rpc`), nên `tms_vehicle_can_assign` / `tms_fleet_status` không phải sửa.
- **Kho**: sổ chỉ thêm; tồn = Σ qty; trigger khoá theo phụ tùng (`pg_advisory_xact_lock`) để hai người xuất cùng lúc không làm âm kho.

### 4.2 Sơ đồ trạng thái phiếu

```mermaid
stateDiagram-v2
  direction LR
  [*] --> yeu_cau: Đội xe / BDSC lập (hoặc từ sự cố)
  yeu_cau --> tiep_nhan: BDSC tiếp nhận + km vào (+ xe nằm xưởng)
  tiep_nhan --> cho_duyet: trình báo giá
  cho_duyet --> tiep_nhan: từ chối (làm lại báo giá)
  cho_duyet --> da_duyet: duyệt (đúng cấp)
  da_duyet --> dang_sua: bắt đầu sửa
  tiep_nhan --> dang_sua: phiếu KHẨN (báo giá trong 24h)
  dang_sua --> dang_sua: báo giá bổ sung trình/duyệt
  dang_sua --> cho_nghiem_thu: BDSC báo hoàn thành (bên 1)
  cho_nghiem_thu --> dang_sua: Đội xe không nhận (ghi lý do)
  cho_nghiem_thu --> hoan_thanh: Đội xe nhận xe (bên 2) + km ra
  yeu_cau --> huy
  tiep_nhan --> huy
  cho_duyet --> huy
  da_duyet --> huy: Trưởng trạm / BGĐ
  hoan_thanh --> [*]
  huy --> [*]
```

Báo giá: `nhap → trinh → duyet | tu_choi`; khi một báo giá trong lượt được duyệt, các báo giá `trinh/nhap` khác cùng lượt ⇒ `khong_chon`.

### 4.3 Ai được chuyển trạng thái nào
| Từ → Đến | RPC | Ai | Điều kiện chính |
|---|---|---|---|
| (mới) → yeu_cau | `tms_repair_create` | BDSC, Đội xe (xe đội mình) | xe V75; sự cố đúng xe, chưa có phiếu |
| yeu_cau → tiep_nhan | `tms_repair_receive` | BDSC | km vào; `off_road` ⇒ xe `sua_chua` |
| tiep_nhan → cho_duyet | `tms_repair_submit` | BDSC | BR-07, 08, 11–14 (giải trình), file báo giá gara |
| cho_duyet → da_duyet / tiep_nhan | `tms_repair_decide` | Trưởng trạm (≤ ngưỡng 1) / BGĐ | BR-09, 10 |
| da_duyet → dang_sua | `tms_repair_start` | BDSC | |
| tiep_nhan → dang_sua | `tms_repair_start` | BDSC | `priority = khan` |
| dang_sua (bổ sung) | `tms_repair_submit` / `tms_repair_decide` | như trên | báo giá round > 1 |
| dang_sua → cho_nghiem_thu | `tms_repair_finish` | BDSC | BR-18–24 |
| cho_nghiem_thu → hoan_thanh / dang_sua | `tms_repair_accept` | Đội xe của xe, BGĐ | BR-25, 29; người khác bên 1 |
| * → huy | `tms_repair_cancel` | xem BR-33 | lý do |

### 4.4 Trạng thái xe khi có phiếu
| Sự kiện | `vehicles.tech_status` |
|---|---|
| Tiếp nhận, `off_road = true` | `sua_chua` (ghi chú "SC-2026-0012: …") |
| Tiếp nhận, `off_road = false` (vẫn chạy được, VD chờ phụ tùng điều hoà) | giữ nguyên; phiếu hiện ở hồ sơ xe |
| Nghiệm thu đạt / huỷ | `san_sang` nếu không còn phiếu `off_road` khác đang mở; ngược lại giữ `sua_chua` |
| Phiếu bảo dưỡng (`kind = bao_duong`), nằm xưởng | `bao_duong` [GIẢ ĐỊNH] |

### 4.5 RPC / hàm
Xem mục 8.

### 4.6 Kết quả chạy thử (BEGIN … ROLLBACK, DB thật, 2026-11-10) — **49/49 đạt**, DB không đổi
Dữ liệu thử tạo trong giao dịch: 2 xe (Đội Nghĩa Đô, Đội Ngô Quyền), 2 gara + 1 NCC phụ tùng, 4 vai trò TMS (BDSC, Trưởng trạm, Đội xe, BGĐ) + 1 user không vai trò + anon.
| # | Kiểm tra | Kết quả |
|---|---|---|
| 1, 48 | anon đọc phiếu / gọi `tms_repair_create` | ✓ permission denied |
| 2–3 | User không vai trò lập phiếu; Đội xe lập phiếu xe đội khác | ✓ chặn |
| 4–5 | Đội xe lập phiếu SC-2026-0001; UPDATE thẳng `status` | ✓ / ✓ permission denied |
| 6 | Tiếp nhận km 99.000 < 100.000 | ✓ chặn (km lùi) |
| 7 | Tiếp nhận ⇒ xe `sua_chua`, `tms_vehicle_can_assign` báo "Xe đang sửa chữa (SC-2026-0001: …)" | ✓ |
| 8–10 | Báo giá Trạm 1.000.000 (mã SC-2026-0001-BG1) → trình ⇒ cấp Trưởng trạm; sửa đơn giá sau khi trình | ✓ / ✓ chặn |
| 11–12 | BDSC thường duyệt; Trưởng trạm duyệt ⇒ `da_duyet`, `approved_total` 1.000.000 | ✓ chặn / ✓ |
| 13–14 | Ghi hạng mục; báo xong thiếu ảnh phụ tùng cũ | ✓ / ✓ chặn |
| 15–17 | File chưa có trên bucket; ảnh hợp lệ; dùng lại cùng SHA-256 | ✓ chặn / ✓ / ✓ chặn |
| 18–19 | Báo hoàn thành; người báo xong tự nghiệm thu | ✓ / ✓ chặn |
| 20–22 | Nghiệm thu khi kho 0; nhập kho 2 bộ; BDSC thường điều chỉnh kho | ✓ chặn / ✓ / ✓ chặn |
| 23 | Đội xe nghiệm thu ⇒ hoàn thành, xe sẵn sàng, tồn 1, giá xuất 780.000 (bình quân) | ✓ |
| 24–25 | Phiếu 2 cùng xe ở 105.000 km, báo giá má phanh 1.200.000 ⇒ cờ **thay_som + con_bao_hanh + gia_cao** kèm nội dung | ✓ |
| 26–28 | Trình thiếu scan; cờ chưa giải trình; gara 11,2 tr chỉ 1 báo giá | ✓ chặn ×3 |
| 29–31 | Thêm báo giá gara 2 ⇒ trình được, cần BGĐ; Trưởng trạm duyệt; BGĐ duyệt ⇒ báo giá kia `khong_chon` | ✓ / ✓ chặn / ✓ |
| 32–33 | Hoá đơn trùng phiếu nhập kho; hoá đơn 12 tr > duyệt 11,2 tr | ✓ chặn ×2 |
| 34–36 | Báo xong hợp lệ; Đội xe không nhận không lý do; không nhận có lý do ⇒ `dang_sua` | ✓ / ✓ chặn / ✓ |
| 37–38 | Báo giá bổ sung chờ duyệt ⇒ chặn báo xong; bổ sung lượt 2, cấp theo cộng dồn (BGĐ), tổng 11.850.000 | ✓ chặn / ✓ |
| 39 | Phiếu 2 hoàn thành, xe sẵn sàng | ✓ |
| 40–42 | Phiếu BD1 ⇒ xe `bao_duong`; Trưởng trạm tự duyệt; BGĐ duyệt → nghiệm thu ⇒ `maintenance_records` (km 105.031, chi phí 500.000), xe sẵn sàng | ✓ / ✓ chặn / ✓ |
| 43 | Đội xe huỷ phiếu "Yêu cầu" | ✓ |
| 44–45 | BDSC thêm gara; BDSC thêm nhà xe cho thuê | ✓ / ✓ RLS chặn |
| 46–47 | `tms_part_history` (6 dòng); user không vai trò đọc phiếu = 0 dòng | ✓ |
| 49 | authenticated gọi `tms_repair_alerts` | ✓ permission denied |

Chưa chạy thử được: `tms_repair_alerts()` sinh cảnh báo thật (cần giá trị ENUM `repair` của 051 đã commit — kiểm ở ca làm sau khi áp 051); luồng lập phiếu từ sự cố GĐ4 (DB chưa có lệnh/sự cố — logic có trong `tms_repair_create`, kiểm ở thí điểm).

---

## 5. Luồng chính và luồng ngoại lệ

### 5.1 Luồng chính (sửa ở gara ngoài, có so sánh giá)
1. Lái xe báo sự cố "hỏng xe" trên app (GĐ4) → push tới Đội xe + BDSC.
2. Đội xe mở **Sửa chữa › Sự cố chờ lập phiếu** → "Lập phiếu" (mô tả tự điền từ sự cố, ảnh sự cố hiển thị kèm).
3. BDSC **tiếp nhận**: nhập km vào xưởng, chẩn đoán, đánh dấu "xe nằm xưởng" → xe chuyển "Sửa chữa", hệ thống liệt kê 2 lệnh đã gán sắp tới để Đội xe đổi xe.
4. BDSC nhập **2 báo giá** (gara A, gara B), mỗi báo giá các hạng mục; hệ thống gắn cờ: "Má phanh trước trái — thay lần trước 4 tháng / 7.400 km (SC-2026-0005)"; BDSC ghi giải trình.
5. BDSC **trình** báo giá gara A (rẻ hơn) → tổng 12,4 triệu > ngưỡng 1 ⇒ chờ **BGĐ** duyệt; push tới BGĐ.
6. BGĐ mở phiếu: bảng so sánh 2 báo giá cạnh nhau, cờ đỏ, lịch sử thay phụ tùng của xe → **Duyệt**. Báo giá B ⇒ "không chọn".
7. BDSC **bắt đầu sửa** → gara làm; phát sinh thay thêm dây curoa ⇒ báo giá bổ sung 650.000 đ; tổng cộng dồn 13,05 triệu > ngưỡng 1 ⇒ vẫn BGĐ duyệt bổ sung.
8. BDSC ghi kết quả từng hạng mục, chụp **ảnh má phanh cũ**, nhập hoá đơn gara (số, MST, tiền ≤ duyệt) → **Báo hoàn thành**.
9. Đội xe nhận xe, chạy thử, nhập km ra → **Nghiệm thu đạt** → xe "Sẵn sàng", sự cố "Đã xử lý"; push báo Đội xe/BDSC.
10. KTTC xem danh sách phiếu hoàn thành + hoá đơn (GĐ6 dùng để theo dõi phải trả gara).

### 5.2 Luồng phụ: Trạm tự sửa, dùng phụ tùng trong kho
Báo giá `place = tram`, hạng mục má phanh `from_stock`, nhân công nội bộ đơn giá 0 (hoặc định mức nội bộ). Tổng 1,8 triệu ≤ ngưỡng 1 ⇒ Trưởng trạm duyệt (người duyệt ≠ người lập báo giá). Nghiệm thu ⇒ tự xuất kho 1 bộ má phanh (giá bình quân).

### 5.3 Luồng phụ: Bảo dưỡng định kỳ
Cảnh báo GĐ2A "BD1 sắp tới mốc" → BDSC "Lập phiếu bảo dưỡng" (cấp BD1) → báo giá vật tư (dầu, lọc) → duyệt → làm → nghiệm thu ⇒ tự ghi `maintenance_records` ⇒ kế hoạch BD1 tính lại mốc mới.

### 5.4 Luồng ngoại lệ
| # | Tình huống | Hệ thống xử lý |
|---|---|---|
| E1 | Xe hỏng giữa đường, phải sửa ngay ở gara gần nhất | Phiếu `khan` → bắt đầu sửa không cần duyệt trước; báo giá/hoá đơn chụp tại chỗ trình trong 24h; quá hạn ⇒ cảnh báo Trưởng trạm + BGĐ; vẫn phải duyệt trước khi báo hoàn thành |
| E2 | Người duyệt từ chối vì giá cao | Báo giá ⇒ `tu_choi`, phiếu về `tiep_nhan`; BDSC lấy báo giá khác (lượt mới) |
| E3 | Gara chỉ có 1 nơi làm được (hãng chính hãng) | Ghi `sole_source_reason`; tổng ≥ ngưỡng thì chỉ BGĐ duyệt được |
| E4 | Phát sinh khi đang sửa | Báo giá bổ sung; chưa duyệt thì không báo hoàn thành được |
| E5 | Đội xe nhận xe thấy vẫn lỗi | "Không nhận" + lý do ⇒ phiếu về `dang_sua`; lần từ chối ghi nhật ký |
| E6 | Không thu hồi được phụ tùng cũ (gara giữ để bảo hành hãng) | Chọn `gara_giu` / `tra_bao_hanh` — **vẫn bắt buộc ảnh** phụ tùng cũ tại gara |
| E7 | Hư lại trong thời gian bảo hành | Cờ `con_bao_hanh` khi lập báo giá ⇒ yêu cầu gara bảo hành, đơn giá 0 hoặc ghi giải trình |
| E8 | Huỷ phiếu khi đã duyệt (xe được thanh lý / đổi kế hoạch) | Chỉ Trưởng trạm/BGĐ; xe về `san_sang` nếu không còn phiếu khác |
| E9 | Xe đang có lệnh chạy khi tiếp nhận "nằm xưởng" | Trả danh sách lệnh trùng; Đội xe đổi xe ở trang Điều xe (GĐ3 đã có đổi xe) |
| E10 | Kho không đủ khi nghiệm thu | Chặn; Trưởng trạm nhập kho / điều chỉnh rồi nghiệm thu lại |
| E11 | Hoá đơn gara cao hơn duyệt | Chặn báo hoàn thành; lập báo giá bổ sung phần chênh |

---

## 6. Kiểm soát rủi ro

| Rủi ro | Cách gian lận / sai sót | Cách phát hiện | Cách chặn | Báo cáo / cảnh báo |
|---|---|---|---|---|
| Khai thay phụ tùng không thay | ghi thay má phanh nhưng không làm | ảnh phụ tùng cũ + seri phụ tùng mới; Đội xe (bên thứ 2) nghiệm thu | BR-20 bắt ảnh, BR-21 ảnh không dùng lại, BR-25 hai bên | Báo cáo "phụ tùng thu hồi" theo tháng |
| Thay lặp lại bất thường | cùng xe thay lốp/ắc quy liên tục | so km/tháng với lần thay trước cùng vị trí | BR-11, 14 bắt giải trình; người duyệt thấy cờ | Báo cáo "thay sớm" theo xe / gara / người lập |
| Nâng giá, "cánh" với gara | đơn giá cao hơn thị trường | trung vị giá lịch sử, giá rẻ nhất gần đây | BR-08 hai báo giá; BR-13 cờ giá cao; BR-09 ngưỡng BGĐ | Báo cáo so sánh giá theo phụ tùng × nhà cung cấp |
| Chia nhỏ phiếu để né ngưỡng | tách 1 lần sửa 12 triệu thành 3 phiếu 4 triệu | ngưỡng tính **cộng dồn trong phiếu**; nhiều phiếu cùng xe trong 7 ngày | BR-04 cảnh báo phiếu đang mở; báo cáo gom theo xe | Cảnh báo "≥ 2 phiếu cùng xe trong 7 ngày, tổng > ngưỡng" (báo cáo) |
| Hoá đơn trùng / dùng lại | một hoá đơn thanh toán 2 lần | UNIQUE (MST, số HĐ) giữa phiếu sửa và phiếu nhập kho; SHA-256 file | BR-23, BR-21 | |
| Tự lập tự duyệt | Trưởng trạm lập và duyệt | so người lập/trình với người duyệt | BR-10 | |
| Xe "nằm xưởng" mà vẫn chạy | xe sửa nhưng vẫn được điều đi riêng | `tech_status` chặn gán; km ra/vào; km GPS (GĐ5) | BR-06 | Cảnh báo km tăng khi xe đang `sua_chua` (GĐ5 đối chiếu GPS) |
| Xe nằm xưởng kéo dài | gara/trạm để lâu | ngày vào xưởng | BR-35 | Dashboard, push |
| Thất thoát kho | xuất không gắn phiếu, điều chỉnh tuỳ tiện | sổ kho chỉ thêm, xuất chỉ qua nghiệm thu | BR-29, 30, 32 | Báo cáo nhập–xuất–tồn, danh sách điều chỉnh |
| Sửa dữ liệu sau khi duyệt | sửa giá/hạng mục sau duyệt | trigger khoá; `activity_logs` | BR-15, 34 | Nhật ký |

---

## 7. Wireframe

### 7.1 Danh sách phiếu — `/tms/repairs` (BDSC, Đội xe, BGĐ, KTTC)
```
┌ Sửa chữa & bảo dưỡng ───────────────────────────────── [+ Lập phiếu] ┐
│ [Chờ tôi duyệt (2)] [Sự cố chờ lập phiếu (1)] [Xe nằm xưởng (4)]    │
│ Lọc: Trạng thái [Tất cả ▾] Đội [Tất cả ▾] Xe [______] Tháng [11/2026]│
├──────────────┬──────────┬──────────────┬──────────┬─────────┬────────┤
│ Mã phiếu     │ Xe       │ Việc         │ Trạng thái│ Duyệt   │ Ngày   │
│ SC-2026-0012 │ 29A-123.45│ Phanh kêu ⚑2 │ Chờ duyệt │ 12,4 tr │ 3 ngày │
│ SC-2026-0011 │ 30F-555.66│ BD1          │ Đang sửa  │ 1,8 tr  │ 1 ngày │
└──────────────┴──────────┴──────────────┴──────────┴─────────┴────────┘
⚑ = số cờ chống khai khống; dòng đỏ = nằm xưởng quá 7 ngày
```

### 7.2 Chi tiết phiếu
```
SC-2026-0012 · 29A-123.45 (Ford Transit 16 chỗ · Đội Nghĩa Đô) · [Chờ duyệt]
Nguồn: Sự cố #… (lái Nguyễn Văn A, 10/11 14:20)  · Km vào 125.400 · Nằm xưởng ✓
Tiến trình: Yêu cầu ✓ → Tiếp nhận ✓ → Chờ duyệt ● → Đang sửa → Nghiệm thu → Xong
[Báo giá] [Thực hiện] [Nghiệm thu] [Ảnh & file] [Lịch sử xe] [Nhật ký]

Báo giá — lượt 1 (so sánh)
┌──────────────────────────┬────────────────┬────────────────┐
│ Hạng mục                 │ Gara A ★trình  │ Gara B         │
│ Má phanh trước (trái) ⚑  │ 850.000        │ 1.100.000      │
│ Má phanh trước (phải)    │ 850.000        │ 1.100.000      │
│ Láng đĩa phanh           │ 400.000        │ 350.000        │
│ Nhân công                │ 300.000        │ 500.000        │
│ Tổng (gồm VAT)           │ 12.400.000     │ 13.900.000     │
└──────────────────────────┴────────────────┴────────────────┘
⚑ Thay lần trước 03/06/2026 ở 118.000 km (SC-2026-0005) — mới 7.400/30.000 km
  Giải trình: "Va chạm 02/11, vỡ guốc phanh"
Cần duyệt: BGĐ (tổng > 5.000.000)        [Từ chối…]  [Duyệt]
```

### 7.3 Thực hiện & báo hoàn thành (BDSC — dùng được trên điện thoại)
```
Má phanh trước trái   SL duyệt 1   Đã làm [1]  Seri mới [______]
  Phụ tùng cũ: [📷 Chụp ảnh] ✓ 1 ảnh   Để ở: (•) Nhập phế liệu ( ) Gara giữ ( ) Trả BH
...
Hoá đơn gara: Số [_____] MST [__________] Ngày [__/__/____] Tiền [________] [📷/📄]
Bảo hành: [6] tháng / [10000] km
                                              [Báo hoàn thành]
```

### 7.4 Nghiệm thu (Đội xe)
```
SC-2026-0012 · 29A-123.45 · BDSC báo xong 12/11 16:00 (Trần B)
Hạng mục đã làm: 4/4 · Ảnh phụ tùng cũ: 2 · Hoá đơn 12.350.000 ≤ duyệt 13.050.000
Km ra xưởng [125.412]   Ghi chú [______________]
[Không nhận — còn lỗi]                                   [Nhận xe ✓]
```

### 7.5 Phụ tùng & kho — `/tms/parts` (BDSC)
```
[Danh mục] [Tồn kho] [Nhập kho] [Lịch sử giá]
Tồn kho:  Mã        Tên                    Tồn   Giá BQ      Giá trị
          PT-PHANH  Má phanh trước Transit  3 bộ  820.000    2.460.000
Lịch sử giá "Lốp 215/70R16": Gara A 1.950.000 (09/26) · NCC C 1.780.000 (10/26) · trung vị 1.900.000
```

### 7.6 Hồ sơ kỹ thuật xe (`/tms/fleet` — thêm tab "Sửa chữa & phụ tùng")
```
Lịch sử thay theo vị trí:  Lốp trước trái: 03/2025 (98.000 km) → 06/2026 (118.000) → …
Chi phí sửa chữa 12 tháng: 18.650.000 · 5 phiếu · 2 cờ thay sớm
```

### 7.7 Dashboard
Thẻ "Sửa chữa chờ tôi duyệt (N)" cho Trưởng trạm/BGĐ; "Xe chờ nghiệm thu (N)" cho Đội xe; cảnh báo `repair` hiện trong khối cảnh báo TMS có sẵn.

---

## 8. API chính

### 8.1 RPC (SECURITY DEFINER, grant `authenticated`, không grant `anon`)
| Hàm | Tham số | Kết quả |
|---|---|---|
| `tms_repair_create` | p_vehicle, p_kind, p_source, p_incident, p_level, p_priority, p_description, p_off_road | `{id, code, warnings[]}` (phiếu đang mở khác của xe) |
| `tms_repair_receive` | p_order, p_odometer_km, p_diagnosis, p_off_road | `{affected_orders[]}` lệnh đã gán trùng thời gian |
| `tms_repair_submit` | p_quote | đổi báo giá → `trinh`, phiếu → `cho_duyet` (lượt 1) ; trả cấp duyệt cần |
| `tms_repair_decide` | p_quote, p_approve, p_note | duyệt / từ chối |
| `tms_repair_start` | p_order | → `dang_sua` |
| `tms_repair_item_done` | p_item, p_done_qty, p_done_note, p_serial, p_disposition | ghi kết quả 1 hạng mục |
| `tms_repair_finish` | p_order, p_invoice_no, p_seller_tax, p_invoice_date, p_invoice_amount, p_invoice_file, p_warranty_months, p_warranty_km | → `cho_nghiem_thu` |
| `tms_repair_accept` | p_order, p_accept, p_odometer_out_km, p_note | → `hoan_thanh` / `dang_sua` |
| `tms_repair_cancel` | p_order, p_reason | → `huy` |
| `tms_repair_approval_level` | p_order, p_add_amount | `bdsc_head` / `bgd` (UI hiển thị) |
| `tms_is_bdsc_head` | — | boolean |
| `tms_part_stock` | — | part_id, on_hand, avg_cost, value |
| `tms_part_history` | p_vehicle | lịch sử thay: phụ tùng, vị trí, ngày, km, phiếu, nhà cung cấp, đơn giá |
| `tms_part_price_history` | p_part | ngày, nhà cung cấp, đơn giá, phiếu (lịch sử duyệt + nhập kho) |
| `tms_repair_pending_mine` | — | phiếu chờ người đang đăng nhập duyệt / nghiệm thu |

### 8.2 PostgREST (theo RLS)
`parts` (BDSC ghi), `repair_orders` (đọc; INSERT/UPDATE chỉ qua RPC), `repair_quotes` + `repair_quote_items` (BDSC thêm/sửa khi `nhap`), `repair_files` (BDSC / Đội xe xe đội mình thêm), `part_stock_moves` (BDSC thêm `nhap`/`tra_lai`; `dieu_chinh` Trưởng trạm).

### 8.3 Storage
Bucket có sẵn `tms-vehicle-docs`; thêm policy: Đội xe được tải vào `<xe đội mình>/sua_chua/…` (ảnh hư hỏng khi lập yêu cầu). BDSC đã có quyền toàn bucket.

### 8.4 Push (Edge Function `send-push` — thêm sự kiện)
| Sự kiện | Khi | Người nhận |
|---|---|---|
| `tms_repair_approval` | báo giá được trình | Trưởng trạm hoặc BGĐ theo cấp |
| `tms_repair_decided` | duyệt / từ chối | BDSC người trình |
| `tms_repair_done` | BDSC báo hoàn thành | Đội xe của xe |
| `tms_repair_closed` | nghiệm thu đạt / không đạt | BDSC + Đội xe |
Cảnh báo `repair` (nằm xưởng lâu, chờ duyệt lâu) đi qua `tms-notify` như các cảnh báo GĐ2A.

### 8.5 Xuất Excel (exceljs)
"Chi phí sửa chữa theo xe/kỳ" và "Nhập–xuất–tồn kho phụ tùng" cho KTTC.

---

## 9. User story & tiêu chí nghiệm thu

| # | User story | Given / When / Then |
|---|---|---|
| US1 | Là Đội xe, tôi lập phiếu sửa từ sự cố lái xe báo | **Given** sự cố "hỏng xe" của xe 29A-123.45 chưa có phiếu **When** bấm "Lập phiếu" **Then** phiếu `yeu_cau` có mô tả + ảnh sự cố, sự cố chuyển "Đang xử lý" |
| US2 | Là Đội xe, tôi không lập được phiếu cho xe đội khác | **Given** tôi thuộc Đội Nghĩa Đô **When** lập phiếu xe Đội Ngô Quyền **Then** bị từ chối |
| US3 | Là BDSC, tiếp nhận xe nằm xưởng thì xe bị chặn điều | **Given** phiếu `yeu_cau` **When** tiếp nhận, km 125.400, nằm xưởng **Then** xe `sua_chua`; gán xe ở trang Điều xe báo ⛔ "Xe đang sửa chữa (SC-…)"; nhập km 125.000 bị chặn vì lùi |
| US4 | Là BDSC, tôi thấy cờ thay sớm | **Given** má phanh trước trái thay ở 118.000 km, tuổi thọ 30.000 km **When** báo giá thay lại ở 125.400 km **Then** hạng mục có cờ `thay_som` + nội dung lần trước; trình không có giải trình bị chặn |
| US5 | Gara ngoài ≥ 10 triệu cần 2 báo giá | **Given** 1 báo giá gara 12,4 triệu **When** trình **Then** bị chặn "Cần ít nhất 2 báo giá của 2 nhà cung cấp khác nhau hoặc ghi lý do chỉ định" |
| US6 | Duyệt đúng cấp | **Given** báo giá 12,4 triệu **When** Trưởng trạm duyệt **Then** bị chặn; BGĐ duyệt thì được, báo giá kia `khong_chon`, phiếu `da_duyet`, `approved_total` = 12.400.000 |
| US7 | Không tự duyệt | **Given** Trưởng trạm lập báo giá 1,8 triệu **When** chính người đó duyệt **Then** bị chặn |
| US8 | Phát sinh phải duyệt | **Given** phiếu đang sửa có báo giá bổ sung chưa duyệt **When** báo hoàn thành **Then** bị chặn |
| US9 | Bắt ảnh phụ tùng cũ | **Given** hạng mục má phanh `done_qty = 1` không có ảnh `phu_tung_cu` **When** báo hoàn thành **Then** bị chặn, nêu tên hạng mục |
| US10 | Hoá đơn trùng | **Given** hoá đơn 0001234 / MST 0101234567 đã dùng ở phiếu khác **When** nhập lại **Then** bị chặn |
| US11 | Nghiệm thu 2 bên | **Given** BDSC A báo xong **When** A tự nghiệm thu **Then** bị chặn; Đội xe nghiệm thu, km ra 125.412 **Then** phiếu `hoan_thanh`, xe `san_sang`, sự cố "Đã xử lý" |
| US12 | Bảo dưỡng tự ghi | **Given** phiếu bảo dưỡng BD1 **When** nghiệm thu **Then** có `maintenance_records` gắn phiếu, kế hoạch BD1 có mốc mới |
| US13 | Xuất kho tự động, không âm | **Given** kho còn 1 bộ má phanh, hạng mục `from_stock` 2 bộ đã làm **When** nghiệm thu **Then** bị chặn "Kho không đủ"; nhập thêm rồi nghiệm thu ⇒ tồn giảm đúng, giá xuất = bình quân |
| US14 | anon / người không vai trò | **Given** anon hoặc user không có vai trò TMS **When** đọc `repair_orders` hoặc gọi RPC **Then** permission denied / 0 dòng |
| US15 | Không sửa thẳng | **Given** phiếu `cho_duyet` **When** UPDATE `status` hoặc sửa đơn giá hạng mục **Then** bị chặn |

---

## 10. Câu hỏi mở cần V75 xác nhận

1. **Ngưỡng duyệt sửa chữa** theo Quy chế chi tiêu nội bộ: hiện [GIẢ ĐỊNH] ≤ 5 triệu Trưởng trạm duyệt, > 5 triệu BGĐ duyệt. Có cấp trung gian (Phó GĐ phụ trách kỹ thuật) hay cần thêm KTTC thẩm định giá trước BGĐ không?
2. **Số báo giá so sánh**: từ bao nhiêu tiền phải có 2 (hay 3) báo giá? Hiện [GIẢ ĐỊNH] gara ngoài ≥ 10 triệu cần 2.
3. **Trưởng trạm BDSC** = tài khoản vai trò `truong_phong` của phòng TKT_SC — đúng không? Nếu Trưởng trạm thường là người lập báo giá thì mọi phiếu sẽ phải lên BGĐ (do chặn tự duyệt) — có cần cấp phó trạm duyệt thay?
4. **Nghiệm thu bên 2**: Đội xe (TP/chỉ huy đội) nhận xe — hay lái xe nhận trên app lái xe? Có cần thêm đại diện KHKD/TCHC với phiếu lớn?
5. **Kho phụ tùng của Trạm**: Trạm có kho riêng, có thủ kho không? Có cần theo dõi nhập–xuất–tồn trong TMS, hay KTTC đã quản lý trên MISA (khi đó GĐ2B chỉ ghi "lấy từ kho" không tính tồn)?
6. **Phụ tùng cũ thu hồi**: xử lý thế nào (nhập kho phế liệu rồi thanh lý, nộp KTTC?) — có cần sổ phế liệu riêng?
7. **Danh mục phụ tùng + tuổi thọ**: Trạm có bảng tuổi thọ tiêu chuẩn (lốp, má phanh, ắc quy…) theo loại xe không? Hiện seed [GIẢ ĐỊNH].
8. **Nhân công Trạm tự làm**: có tính tiền nhân công nội bộ (định mức giờ công × đơn giá) để so với gara ngoài không, hay để 0?
9. **Sửa khẩn trên đường**: lái xe có được tự quyết sửa nhỏ (≤ bao nhiêu tiền) và khai chi phí `sua_chua_nho` ở app GĐ4 không cần phiếu? Hiện GĐ4 đã có loại chi phí `sua_chua_nho` — đề xuất ngưỡng ≤ 500.000 đ khai ở app, lớn hơn phải có phiếu.
10. **Gara ngoài cố định**: V75 có danh sách gara/nhà cung cấp phụ tùng ký hợp đồng khung không (gửi để nhập vào `vendors`)?
11. **VAT**: báo giá nhập **đã gồm VAT** [GIẢ ĐỊNH] — có cần tách tiền trước thuế/thuế cho KTTC không?
12. **Bảo dưỡng định kỳ**: có bắt buộc mọi lần bảo dưỡng phải lập phiếu + duyệt (như sửa chữa) không, hay bảo dưỡng tại Trạm theo định mức thì Trưởng trạm duyệt nhanh?
