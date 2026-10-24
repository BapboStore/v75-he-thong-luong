# TMS – GĐ2A: GIẤY TỜ XE, BẢO DƯỠNG, SỐ KM, TRẠNG THÁI XE (Trạm BDSC)

> Trạng thái: **ĐÃ DUYỆT và ĐÃ LÀM** — migration 044 + 045 áp 2026-10-24, Edge Function tms-notify, trang /tms/fleet + khối Dashboard v0.44.0
> DDL: [`GD2A_ddl_044.sql`](GD2A_ddl_044.sql) → ca làm chép thành `supabase/migrations/044_tms_vehicle_tech.sql`.
> Đã chạy thử DDL + 32 bước trong `BEGIN … ROLLBACK` trên DB thật: **32/32 đạt**, DB không đổi (mục 4.6).
> Nền: GĐ1 (migration 042–043). Chuẩn chung: [`../TMS_PROMPT.md`](../TMS_PROMPT.md).

---

## 1. Phạm vi, vai trò, ma trận phân quyền

### 1.1 Phạm vi
| Nhóm | Bảng / hàm | Ghi chú |
|---|---|---|
| Giấy tờ xe | `vehicle_documents` | đăng ký, đăng kiểm, BH TNDS, BH vật chất, phù hiệu, thiết bị GSHT, phí đường bộ, khác — có lịch sử, scan/ảnh |
| Giấy tờ bắt buộc | tham số `required_docs_v75`, `required_docs_thue_ngoai` | thiếu / hết hạn ⇒ **CHẶN gán xe** |
| Cấp bảo dưỡng | `maintenance_levels` | theo km **và** theo tháng (cái nào đến trước); cấp cao bao cấp thấp |
| Kế hoạch bảo dưỡng | `vehicle_maintenance_plans` | mỗi xe × mỗi cấp; tự tính hạn kế tiếp |
| Phiếu bảo dưỡng đã làm | `maintenance_records` | ghi xong ⇒ cập nhật kế hoạch + ghi số km |
| Lịch sử số km | `odometer_readings` | GĐ2A: BDSC/Đội xe nhập; **GĐ4** lái xe, **GĐ5** GPS ghi tiếp |
| Định mức nhiên liệu | `vehicle_fuel_norms` | theo xe, có ngày hiệu lực, **BGĐ duyệt**; GĐ5 tính tiêu hao |
| Trạng thái kỹ thuật | `vehicles.tech_status` | BDSC đặt qua chức năng riêng, bắt buộc ghi chú |
| Trạng thái sẵn sàng | RPC `tms_fleet_status()` | tính ra, không nhập tay (mục 4.3) |
| Cảnh báo | `tms_alerts` + `tms_daily_job()` + cron 00:20 | 30/15/7 ngày, quá hạn, thiếu; cả bằng lái, khám SK, hợp đồng (việc treo từ GĐ1) |
| Thông báo | Edge Function `tms-notify` (ca làm viết) | push cho người liên quan + email tóm tắt |
| Kiểm tra gán xe | RPC `tms_vehicle_can_assign(xe, từ, đến)` | **GĐ3 gọi khi gán** — trả (ok, lý do chặn, cảnh báo) |
| File | bucket riêng tư `tms-vehicle-docs` (5MB, ảnh/PDF) | đường dẫn `<xe>/<loại>/<uuid>`; DB lưu đường dẫn + SHA-256 |

**Không thuộc GĐ2A:** phiếu yêu cầu sửa chữa → báo giá → duyệt → nghiệm thu, vật tư phụ tùng, chống khai khống sửa chữa (**GĐ2B**); trạng thái "Đang chạy" (**GĐ3**); tiêu hao nhiên liệu thực tế (**GĐ5**).

### 1.2 Ma trận phân quyền (X=Xem, T=Tạo, S=Sửa, D=Duyệt, Xo=Xoá mềm)
| Danh mục | BDSC | Đội xe | KHKD | KTTC | TCHC | BGĐ | Lái xe |
|---|---|---|---|---|---|---|---|
| Giấy tờ xe V75 | X T S Xo | X | X | X | X | X | – |
| Giấy tờ xe thuê ngoài | X T S Xo | X T S Xo | X T S Xo | X | X | X | – |
| Cấp bảo dưỡng (danh mục) | X T S | X | X | X | X | X | – |
| Kế hoạch bảo dưỡng | X T S | X | X | X | X | X | – |
| Phiếu bảo dưỡng | X T S | X | X | X (chi phí) | X | X | – |
| Số km — nhập tay | X T | X T (xe đội mình) | X | X | X | X | GĐ4 |
| Số km — đặt lại đồng hồ | T | – | – | – | – | – | – |
| Định mức nhiên liệu | X T S (khi chưa duyệt) | X | X | X | X | X **D** | – |
| Trạng thái kỹ thuật xe V75 | S | X | X | X | X | X | – |
| Trạng thái kỹ thuật xe thuê | S | S | S | X | X | X | – |
| Cảnh báo | X, đánh dấu đã xem | X, đã xem | X, đã xem | X | X, đã xem | X | – |

Số km **không sửa, không xoá** — ghi sai thì ghi lần mới (nhỏ hơn bị chặn; BDSC dùng "đặt lại đồng hồ" khi thay đồng hồ).

---

## 2. Business Rules

| Mã BR | Mô tả | Điều kiện | Hành động hệ thống | Mức |
|---|---|---|---|---|
| BR-G2A-01 | Thiếu giấy tờ bắt buộc | xe không có loại giấy tờ trong `required_docs_*` | `tms_vehicle_can_assign` trả lý do "Thiếu …"; cảnh báo `missing` | CHẶN (gán xe) |
| BR-G2A-02 | Giấy tờ hết hạn trong thời gian chuyến | hạn < **ngày kết thúc** chuyến | trả lý do "… hết hạn dd/mm/yyyy" | CHẶN |
| BR-G2A-03 | Giấy tờ sắp hết hạn sau chuyến | hạn − ngày kết thúc ≤ 7 | cảnh báo khi gán | CẢNH BÁO |
| BR-G2A-04 | Cảnh báo trước hạn | còn ≤ 30 / 15 / 7 ngày (tham số `doc_warning_days`) | tạo cảnh báo mức warn / soon / urgent; quá hạn = expired | CẢNH BÁO |
| BR-G2A-05 | Không tạo cảnh báo trùng | cùng đối tượng + cùng hạn + cùng mức | `ref_key` unique; chạy lại không tạo thêm | GHI NHẬN |
| BR-G2A-06 | Gia hạn thì tự đóng cảnh báo | có giấy tờ mới hạn xa hơn | cảnh báo cũ `resolved_at` = lúc chạy job | GHI NHẬN |
| BR-G2A-07 | Giấy tờ phải có hạn | trừ đăng ký xe và "khác" | CHECK `expiry_date` bắt buộc | CHẶN |
| BR-G2A-08 | Quá hạn bảo dưỡng theo ngày | hạn kế tiếp < ngày bắt đầu chuyến | lý do "Quá hạn … từ …" | CHẶN |
| BR-G2A-09 | Bảo dưỡng đến hạn trong chuyến | hạn nằm trong khoảng chuyến | cảnh báo | CẢNH BÁO |
| BR-G2A-10 | Vượt mốc km bảo dưỡng | km hiện tại > mốc + dung sai (`maintenance_km_tolerance` = 500) | lý do "Vượt mốc … N km" | CHẶN |
| BR-G2A-11 | Sắp tới mốc km | km hiện tại ≥ mốc − `maintenance_warn_km` (1.000) | cảnh báo khi gán + cảnh báo hằng ngày | CẢNH BÁO |
| BR-G2A-12 | Xe V75 chưa có kế hoạch bảo dưỡng | không có dòng `vehicle_maintenance_plans` | cảnh báo khi gán | CẢNH BÁO |
| BR-G2A-13 | Cấp cao bao cấp thấp | ghi phiếu BD cấp N | kế hoạch mọi cấp có `rank ≤ N` cập nhật ngày/km làm | GHI NHẬN |
| BR-G2A-14 | Phiếu bảo dưỡng ghi số km | lưu phiếu | tự thêm `odometer_readings` (nguồn `bao_duong`) — km lùi thì phiếu bị từ chối | CHẶN |
| BR-G2A-15 | Ngày bảo dưỡng không ở tương lai | `done_date` > hôm nay | từ chối | CHẶN |
| BR-G2A-16 | Số km không được lùi | km mới < lần ghi trước (hoặc > lần ghi sau) kể từ lần đặt lại gần nhất | từ chối, báo lần ghi trước | CHẶN |
| BR-G2A-17 | Km tăng bất thường | tăng > `odometer_max_km_per_day` (1.000) km/ngày | `is_anomaly` + ghi chú; hiện cờ đỏ | CẢNH BÁO |
| BR-G2A-18 | Đặt lại đồng hồ | `is_reset` | chỉ BDSC; bắt buộc ghi chú | CHẶN |
| BR-G2A-19 | Số km chỉ thêm | sửa / xoá bản ghi km | không có quyền UPDATE/DELETE | CHẶN |
| BR-G2A-20 | Xe không sẵn sàng kỹ thuật | `tech_status` ≠ sẵn sàng | lý do "Xe đang sửa chữa (ghi chú)" | CHẶN |
| BR-G2A-21 | Đổi trạng thái kỹ thuật có lý do | đổi sang ≠ sẵn sàng mà không ghi chú; sửa thẳng cột | từ chối; chỉ RPC `tms_vehicle_set_tech_status` | CHẶN |
| BR-G2A-22 | Xe ngừng / thanh lý | `vehicles.status` ≠ đang sử dụng | lý do chặn; không sinh cảnh báo giấy tờ | CHẶN |
| BR-G2A-23 | Nhà xe ngừng hợp tác | xe thuê của nhà xe ≠ active | lý do chặn | CHẶN |
| BR-G2A-24 | Định mức nhiên liệu phải BGĐ duyệt | BDSC lập | chưa duyệt thì GĐ5 không dùng | CHẶN |
| BR-G2A-25 | Định mức đã duyệt không sửa | sửa dòng đã duyệt | từ chối; tạo định mức mới có ngày hiệu lực mới | CHẶN |
| BR-G2A-26 | Định mức hiện hành | nhiều dòng | dòng đã duyệt có `effective_from` gần nhất ≤ ngày cần | GHI NHẬN |
| BR-G2A-27 | Hợp đồng quá hạn | `valid_to` < hôm nay, đang active | job hằng ngày chuyển `expired` | GHI NHẬN |
| BR-G2A-28 | Cảnh báo bằng lái / khám SK / HĐ / HĐ nhà xe | theo mốc 30/15/7 | sinh cảnh báo (BR-G1-17 treo từ GĐ1) | CẢNH BÁO |
| BR-G2A-29 | Xe thuê ngoài: giấy tờ tối thiểu | chỉ `required_docs_thue_ngoai` (đăng kiểm, TNDS, phù hiệu) | không yêu cầu kế hoạch bảo dưỡng | GHI NHẬN |

---

## 3. Data fields

### 3.1 `vehicle_documents`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| vehicle_id | uuid | ✓ | FK vehicles | |
| doc_type | `vehicle_doc_type` | ✓ | dang_ky, dang_kiem, bh_tnds, bh_vat_chat, phu_hieu, gsht, phi_duong_bo, khac | dang_kiem |
| doc_no | varchar(100) | | số tem/số GCN/số HĐ BH | KĐ 2910V-123456 |
| issuer | varchar(255) | | | TT Đăng kiểm 29-10V / Bảo Việt |
| issued_date / valid_from | date | | | 2026-05-10 |
| expiry_date | date | ✓ trừ dang_ky, khac | ≥ valid_from | 2026-11-09 |
| amount | numeric(18,0) | | ≥ 0 — phí / phí BH | 1.950.000 |
| file_path / file_sha256 | text / char(64) | | bucket `tms-vehicle-docs` | |
| note | text | | | |

### 3.2 `maintenance_levels` (seed [GIẢ ĐỊNH] — V75 xác nhận)
| Mã | Tên | rank | Chu kỳ km | Chu kỳ tháng |
|---|---|---|---|---|
| BD1 | Bảo dưỡng cấp 1 (thường xuyên) | 1 | 5.000 | 3 |
| BD2 | Bảo dưỡng cấp 2 (định kỳ) | 2 | 20.000 | 12 |

### 3.3 `vehicle_maintenance_plans`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| vehicle_id, level_id | uuid | ✓ | unique cặp | |
| interval_km / interval_months | int / smallint | 1 trong 2 | chép từ cấp, sửa riêng theo xe (xe điện, xe mới…) | 5000 / 3 |
| last_done_date / last_done_km | date / numeric | | cập nhật bởi phiếu BD | 2026-10-24 / 50.000 |
| next_due_date / next_due_km | date / numeric | tự tính | trigger | 2027-01-24 / 55.000 |

### 3.4 `maintenance_records`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(30) | ✓ | unique | BD-2026-0001 |
| vehicle_id / level_id | uuid | ✓ | | |
| done_date | date | ✓ | ≤ hôm nay | |
| odometer_km | numeric(10,1) | ✓ | không nhỏ hơn km đã ghi | 50.000 |
| workshop | varchar | | trống = Trạm BDSC | Hyundai Thành Công |
| cost | numeric(18,0) | | ≥ 0 | 2.500.000 |
| work_order_ref | uuid | | GĐ2B nối phiếu sửa chữa | |
| file_path / file_sha256 | | | phiếu/biên bản scan | |

### 3.5 `odometer_readings`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| vehicle_id | uuid | ✓ | | |
| reading_km | numeric(10,1) | ✓ | ≥ 0, không lùi | 52.340 |
| read_at | timestamptz | ✓ | mặc định now() | |
| source | `odometer_source` | ✓ | nhap_tay / bao_duong / dang_kiem / lai_xe (GĐ4) / gps (GĐ5) | nhap_tay |
| trip_ref | uuid | | GĐ3/4 | |
| photo_path / photo_sha256 | | | ảnh đồng hồ (bắt buộc ở GĐ4) | |
| is_reset | bool | ✓ | true ⇒ BDSC + ghi chú | |
| is_anomaly / anomaly_note | bool / text | tự đặt | | "Tăng 2000 km trong 1,4 ngày" |

### 3.6 `vehicle_fuel_norms`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| vehicle_id | uuid | ✓ | | |
| effective_from | date | ✓ | unique theo xe | 2026-11-01 |
| liters_per_100km / kwh_per_100km | numeric(5,2) | 1 trong 2 | 0–100 / 0–200 | 14,50 |
| basis | text | | căn cứ | Thông số NSX + chạy thử 3 tháng |
| decision_no | varchar | | | 45/QĐ-V75 |
| approved_by / approved_at | | | BGĐ duyệt qua RPC | |

Hệ số điều chỉnh (đô thị, điều hoà, đường đèo, chờ nổ máy…) **để GĐ5** khi có Quy chế chi tiêu nội bộ.

### 3.7 `vehicles` (thêm cột)
| Trường | Kiểu | Ghi chú |
|---|---|---|
| tech_status | `vehicle_tech_status` | san_sang / bao_duong / sua_chua / cho_dang_kiem — mặc định san_sang |
| tech_status_note | text | bắt buộc khi ≠ sẵn sàng |
| tech_status_changed_at | timestamptz | |

### 3.8 `tms_alerts`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| ref_key | text unique | `<object_key>:<hạn>:<mức>` |
| object_key | text | `vehicle_doc:<xe>:<loại>`, `maint_date:<kế hoạch>`, `maint_km:<kế hoạch>`, `driver_license:<lái>`, `driver_health:<lái>`, `contract:<HĐ>`, `vendor_contract:<NX>` |
| alert_type | `tms_alert_type` | vehicle_doc / maintenance / driver_license / driver_health / contract / vendor_contract |
| level | `tms_alert_level` | warn (≤30) / soon (≤15) / urgent (≤7) / expired / missing |
| vehicle_id, driver_id, contract_id, vendor_id, department_id | uuid | department = đội để định tuyến thông báo |
| due_date / due_km | | |
| message | text | câu sẵn để hiện / gửi push |
| notified_at | timestamptz | Edge Function đặt sau khi gửi |
| acknowledged_by / _at | | "Đã xem" |
| resolved_at | timestamptz | job đặt khi gia hạn / hết điều kiện / lên mức mới |

### 3.9 Tham số mới (`tms_settings`)
| key | Mặc định | Ý nghĩa |
|---|---|---|
| required_docs_v75 | ["dang_ky","dang_kiem","bh_tnds","phu_hieu","gsht"] | giấy tờ bắt buộc xe V75 |
| required_docs_thue_ngoai | ["dang_kiem","bh_tnds","phu_hieu"] | giấy tờ tối thiểu xe thuê |
| maintenance_warn_km | 1000 | cảnh báo trước mốc km |
| maintenance_km_tolerance | 500 | [GIẢ ĐỊNH] dung sai vượt mốc trước khi chặn |
| odometer_max_km_per_day | 1000 | ngưỡng km/ngày bất thường |

**Căn cứ pháp lý (cần kiểm tra hiệu lực):** Luật TTATGT đường bộ 2024 (36/2024/QH15) — điều kiện tham gia giao thông của xe; Luật Đường bộ 2024 (35/2024/QH15); Nghị định 158/2024/NĐ-CP (kinh doanh vận tải bằng xe ô tô — phù hiệu, thiết bị giám sát hành trình); Thông tư về kiểm định xe cơ giới (TT 47/2024/TT-BGTVT); Nghị định 67/2023/NĐ-CP (bảo hiểm bắt buộc TNDS); Nghị định 90/2023/NĐ-CP (phí sử dụng đường bộ). Danh sách giấy tờ bắt buộc để ở tham số để V75 sửa khi quy định đổi.

---

## 4. SQL DDL, trạng thái

### 4.1 DDL
Toàn bộ trong [`GD2A_ddl_044.sql`](GD2A_ddl_044.sql): 5 ENUM, 7 bảng mới + 3 cột trên `vehicles`, 5 tham số, 1 bucket Storage, 1 cron, 14 hàm. Điểm chính:
- **Không mutate trạng thái tự động** (trừ hợp đồng hết hạn): trạng thái sẵn sàng **tính** từ vòng đời + kỹ thuật + giấy tờ + bảo dưỡng → không lệch dữ liệu.
- Số km: trigger chặn lùi (so lần trước **và** lần sau, kể từ lần đặt lại), tự gắn cờ bất thường; bảng chỉ INSERT.
- Phiếu bảo dưỡng → trigger cập nhật kế hoạch các cấp ≤ cấp làm + ghi số km.
- Cảnh báo: một hàm `tms_generate_alerts()` gom 7 nguồn, chống trùng bằng `ref_key`, tự đóng khi gia hạn; `tms_daily_job()` thêm việc hết hạn hợp đồng.
- Cron `v75_tms_daily` **00:20 giờ VN** (17:20 UTC): chạy job rồi gọi Edge Function `tms-notify` (secret `tms_cron_secret` trong vault — giống `checkin_sync_secret` của migration 030).
- Hàm job/sinh cảnh báo **không cấp cho authenticated** (chỉ cron/service_role).

### 4.2 Sơ đồ trạng thái kỹ thuật

```mermaid
stateDiagram-v2
  direction LR
  [*] --> san_sang
  san_sang --> bao_duong: BDSC (ghi chú)
  san_sang --> sua_chua: BDSC (ghi chú) / GĐ2B phiếu sửa chữa
  san_sang --> cho_dang_kiem: BDSC (ghi chú)
  bao_duong --> san_sang: BDSC — sau khi ghi phiếu BD
  sua_chua --> san_sang: BDSC — sau nghiệm thu
  cho_dang_kiem --> san_sang: BDSC — sau khi thêm GCN đăng kiểm mới
  bao_duong --> sua_chua: BDSC
```

### 4.3 Trạng thái sẵn sàng hiển thị (tính, không lưu)
Thứ tự ưu tiên trong `tms_fleet_status()`:

| # | Điều kiện | Hiển thị |
|---|---|---|
| 1 | `vehicles.status` ≠ đang sử dụng | **Ngừng** |
| 2 | `tech_status` ≠ sẵn sàng | **Bảo dưỡng / Sửa chữa / Chờ đăng kiểm** |
| 3 | đăng kiểm hết hạn | **Chờ đăng kiểm** |
| 4 | `tms_vehicle_can_assign` có lý do chặn (thiếu giấy tờ, quá hạn BD…) | **Bị chặn** (kèm lý do) |
| 5 | (GĐ3) đang có lệnh điều xe trong khoảng hiện tại | **Đang chạy** |
| 6 | còn lại | **Sẵn sàng** |

```mermaid
stateDiagram-v2
  direction LR
  state "Cảnh báo (tms_alerts)" as A {
    [*] --> mo: job tạo (warn/soon/urgent/expired/missing)
    mo --> da_xem: cán bộ bấm "Đã xem"
    mo --> da_gui: tms-notify gửi push/email (notified_at)
    da_gui --> da_xem
    mo --> dong: job — đã gia hạn / lên mức mới
    da_xem --> dong: job
    da_gui --> dong: job
  }
```

### 4.4 Ai được chuyển trạng thái nào
| Đối tượng | Chuyển | Ai | Cách |
|---|---|---|---|
| Trạng thái kỹ thuật xe V75 | mọi chuyển | BDSC | RPC `tms_vehicle_set_tech_status` (ghi chú bắt buộc khi ≠ sẵn sàng) |
| Trạng thái kỹ thuật xe thuê | mọi chuyển | BDSC, KHKD, Đội xe | như trên |
| Định mức nhiên liệu | chưa duyệt → đã duyệt | BGĐ | RPC `tms_fuel_norm_approve` |
| Hợp đồng | active → expired | hệ thống | `tms_daily_job` |
| Cảnh báo | mở → đã xem | cán bộ TMS | RPC `tms_alert_ack` |
| Cảnh báo | → đã gửi | Edge Function | service_role |
| Cảnh báo | → đóng | hệ thống | `tms_generate_alerts` |

### 4.5 RPC / hàm
| Hàm | Ai gọi | Việc |
|---|---|---|
| `tms_vehicle_can_assign(xe, bắt đầu, kết thúc)` | GĐ3 khi gán; UI | `(ok, blocks[], warnings[])` |
| `tms_fleet_status()` | UI BDSC/KHKD/Đội xe | trạng thái sẵn sàng + km hiện tại + lý do |
| `tms_vehicle_set_tech_status(xe, trạng thái, ghi chú)` | BDSC | đổi trạng thái kỹ thuật |
| `tms_fuel_norm_approve(id)` | BGĐ | duyệt định mức |
| `tms_fuel_norm_at(xe, ngày)` | GĐ5 | định mức hiện hành |
| `tms_vehicle_current_km(xe)` | UI, GĐ3–5 | số km mới nhất |
| `tms_vehicle_doc_expiry(xe, loại)` | nội bộ, UI | có giấy tờ? hạn xa nhất |
| `tms_alert_ack(id)` | cán bộ | đánh dấu đã xem |
| `tms_generate_alerts()` / `tms_daily_job()` | cron | sinh/đóng cảnh báo, hết hạn HĐ |

### 4.6 Kết quả chạy thử (BEGIN … ROLLBACK, DB thật, 2026-10-24)
| # | Kiểm tra | Kết quả |
|---|---|---|
| 1 | Thiếu thiết bị GSHT | ✓ chặn "Thiếu Thiết bị giám sát hành trình" |
| 2 | Đủ giấy tờ, chuyến 2 ngày | ✓ ok, cảnh báo "Chưa lập kế hoạch bảo dưỡng" |
| 3 | Chuyến kết thúc +5 ngày, đăng kiểm còn 10 ngày | ✓ ok + cảnh báo "Đăng kiểm sắp hết hạn" |
| 4 | Chuyến kết thúc sau hạn đăng kiểm | ✓ chặn "Đăng kiểm hết hạn 03/11/2026" |
| 5 | BD1 quá hạn theo ngày | ✓ chặn "Quá hạn Bảo dưỡng cấp 1 từ 16/10/2026" |
| 6 | Ghi phiếu BD2 ⇒ BD1 và BD2 cùng cập nhật (BD1 55.000 km / 24/01/2027; BD2 70.000 / 24/10/2027) | ✓ |
| 7–8 | Số km hiện tại 50.000 (từ phiếu BD); gán xe ok | ✓ |
| 9 | Ghi km lùi 49.000 | ✓ chặn, báo lần ghi trước |
| 10 | Tăng 2.000 km / 1,4 ngày | ✓ gắn cờ bất thường |
| 11 | Vượt mốc BD1 600 km (> dung sai 500) | ✓ chặn |
| 12 | Đặt lại đồng hồ không ghi chú | ✓ chặn |
| 13–14 | Sửa thẳng trạng thái kỹ thuật; đổi sang sửa chữa không ghi chú | ✓ chặn |
| 15–16 | Đang sửa chữa ⇒ chặn gán; `tms_fleet_status` = sua_chua, km 55.600 | ✓ |
| 17–19 | Sinh cảnh báo: 3 cảnh báo (vượt mốc BD, đăng kiểm "soon", bằng lái "chưa khai"); chạy lại 0 mới | ✓ |
| 20 | Gia hạn đăng kiểm ⇒ cảnh báo đăng kiểm tự đóng | ✓ |
| 21–22 | User không vai trò: thấy 0; thêm giấy tờ bị RLS chặn | ✓ |
| 23–24 | BDSC thêm giấy tờ + định mức; BDSC tự duyệt định mức | ✓ / ✓ chặn |
| 25 | User gọi `tms_generate_alerts` | ✓ permission denied |
| 26–27 | BGĐ duyệt ⇒ định mức hiện hành 14,5 L; sửa định mức đã duyệt | ✓ / ✓ chặn |
| 28 | Lái xe (không phải cán bộ TMS) thấy cảnh báo / giấy tờ | ✓ 0 / 0 |
| 29–30 | anon đọc giấy tờ / gọi `tms_vehicle_can_assign` | ✓ permission denied |
| 31–32 | Cron `20 17 * * *` đã lập; `tms_daily_job` chạy được | ✓ |

---

## 5. Luồng chính và luồng ngoại lệ

### 5.1 Luồng chính
**A. Khởi tạo hồ sơ kỹ thuật (một lần)**
1. BDSC mở **Vận tải › Kỹ thuật xe**, chọn xe → tab Giấy tờ: thêm từng giấy tờ (số, nơi cấp, hạn, chụp/scan). Hoặc **nhập Excel** giấy tờ cho 100 xe (mẫu: mã xe, loại giấy tờ, số, hạn…).
2. BDSC lập kế hoạch bảo dưỡng: nút "Áp cấp bảo dưỡng chuẩn cho mọi xe" (tạo BD1 + BD2 cho xe V75 chưa có), nhập ngày/km bảo dưỡng gần nhất.
3. BDSC nhập số km hiện tại từng xe (hoặc trong file Excel).
4. BDSC lập định mức nhiên liệu từng xe (nút "Chép cho mọi xe cùng loại") → BGĐ duyệt hàng loạt.

**B. Vận hành hằng ngày**
1. 00:20 cron chạy job → cảnh báo mới → push tới BDSC + Đội xe của xe đó (giấy tờ, bảo dưỡng), TCHC + Đội xe (bằng lái, khám SK), KHKD (hợp đồng), email tóm tắt.
2. Cán bộ mở **Dashboard** → khối "Cảnh báo vận tải" (xếp theo mức) → bấm vào mở đúng xe/lái xe → xử lý → "Đã xem".
3. Khi xe đi đăng kiểm / bảo dưỡng: BDSC đổi trạng thái kỹ thuật (ghi chú) → xong thì thêm GCN mới / ghi phiếu BD → đổi về "Sẵn sàng".
4. GĐ3: điều độ chọn xe → hệ thống gọi `tms_vehicle_can_assign` → xe bị chặn không gán được, lý do hiện ngay.

### 5.2 Luồng ngoại lệ
| # | Tình huống | Xử lý |
|---|---|---|
| E1 | **Đăng kiểm hết hạn giữa chuyến dài ngày** (đoàn đi 5 ngày, đăng kiểm hết ngày thứ 3) | Chặn gán vì so với **ngày kết thúc** chuyến; điều độ chọn xe khác hoặc BDSC đưa xe đi đăng kiểm sớm |
| E2 | **Thay đồng hồ km / đồng hồ hỏng** | BDSC ghi số km "đặt lại đồng hồ" kèm ghi chú (VD "thay cụm đồng hồ, số cũ 152.300"); các lần sau so từ mốc mới; km cộng dồn cho bảo dưỡng: BDSC chỉnh `last_done_km` của kế hoạch theo đồng hồ mới |
| E3 | **Nhập nhầm số km** (gõ thừa số 0) | Không sửa được; nếu số nhầm cao hơn thực tế thì lần ghi đúng sau bị chặn lùi ⇒ BDSC dùng "đặt lại đồng hồ" với ghi chú "sửa nhập nhầm 520.000 → 52.000"; nhật ký giữ cả hai |
| E4 | **Giấy tờ gia hạn nhưng chưa có bản giấy** (đã đăng kiểm, chờ tem) | Nhập giấy tờ mới với số/ hạn theo biên nhận, ảnh biên nhận; ghi chú "chờ tem" |
| E5 | **Bảo dưỡng ở garage ngoài khi đi tỉnh** | Lái xe/đội gửi hoá đơn; BDSC ghi phiếu BD với `workshop`, chi phí, ảnh hoá đơn; ngày làm là ngày thực tế |
| E6 | **Xe thuê ngoài không cung cấp đủ giấy tờ** | Xe bị chặn; KHKD yêu cầu nhà xe gửi ảnh; tạm thời đổi nhà xe |
| E7 | **Quy định đổi** (thêm/bớt giấy tờ bắt buộc) | TCHC sửa tham số `required_docs_*`; job sau tự sinh cảnh báo "thiếu" cho xe chưa có |
| E8 | **Xe mới mua chưa có lịch sử bảo dưỡng** | Kế hoạch với ngày/km mốc = ngày/km nhận xe; cảnh báo "chưa lập kế hoạch" cho tới khi lập |
| E9 | **Job đêm không chạy** (Supabase sự cố) | Cảnh báo lần sau tự bù (tính theo hạn, không theo ngày); kiểm tra gán xe ở GĐ3 vẫn tính trực tiếp nên không lọt |
| E10 | **BGĐ chưa duyệt định mức** khi GĐ5 cần | GĐ5 báo "chưa có định mức đã duyệt" cho chuyến, không tự lấy bản nháp |

---

## 6. Kiểm soát rủi ro

| Rủi ro | Cách gian lận/sai sót xảy ra | Cách phát hiện | Cách chặn | Báo cáo/cảnh báo |
|---|---|---|---|---|
| Xe hết hạn vẫn chạy | Điều độ quên kiểm tra | `tms_vehicle_can_assign` | CHẶN ở GĐ3 | Cảnh báo 30/15/7 + quá hạn |
| Khai hạn giấy tờ khống | Nhập hạn xa hơn thực tế để "mở khoá" xe | Ảnh/scan bắt buộc (UI), SHA-256; nhật ký người nhập | Chỉ BDSC (xe V75) | Báo cáo "giấy tờ không có ảnh"; kiểm tra chéo định kỳ |
| Tua / quay lùi đồng hồ km | Giảm km để né bảo dưỡng hoặc hợp thức hoá xăng | Trigger chặn lùi; đối chiếu GPS (GĐ5) | CHẶN; đặt lại chỉ BDSC có ghi chú | Báo cáo "đặt lại đồng hồ" theo tháng |
| Khai khống km | Tăng km để hợp thức hoá nhiên liệu | Cờ bất thường > 1.000 km/ngày; GĐ5 so GPS + định mức tuyến | — | Danh sách số km bất thường |
| Ghi bảo dưỡng không làm | Ghi phiếu BD để "reset" kế hoạch | Phiếu bắt buộc ảnh/biên bản (UI); chi phí; GĐ2B so phụ tùng | Chỉ BDSC; nhật ký | Báo cáo BD theo xe/tháng, chi phí bất thường |
| Định mức nhiên liệu bị nâng | Đặt định mức cao để hợp thức xăng | So xe cùng loại (lệch > 15%) | BGĐ duyệt; đã duyệt không sửa | Báo cáo định mức lệch so với loại |
| Đổi trạng thái kỹ thuật để né lịch | Đặt "sửa chữa" để xe không bị điều | Ghi chú bắt buộc + thời gian; GĐ2B phiếu sửa chữa | RPC + nhật ký | Báo cáo xe "sửa chữa" quá N ngày không có phiếu |
| Lộ dữ liệu xe | Người ngoài xem giấy tờ | RLS `tms_is_staff`; bucket riêng tư | anon bị chặn | — |

---

## 7. Wireframe

Trang mới **"Vận tải › Kỹ thuật xe"** (`/tms/fleet`) cho BDSC (đầy đủ), Đội xe/KHKD (xem + nhập km/giấy tờ xe thuê). Khối cảnh báo trên **Dashboard**.

### 7.1 Tổng quan đội xe
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ VẬN TẢI › KỸ THUẬT XE                                                         │
│ [Sẵn sàng 82] [Bị chặn 6] [Sửa chữa 4] [Bảo dưỡng 3] [Chờ ĐK 2] [Ngừng 3]       │
│ 🔍 Tìm biển số…   Đội [Tất cả ▾]  Loại [Tất cả ▾]   [⇪ Nhập Excel giấy tờ]      │
│ ┌──────────┬────────┬─────────┬──────────┬───────────────┬─────────────────┐ │
│ │ Biển số  │ Loại   │ Đội     │ Km       │ Trạng thái    │ Lý do / cảnh báo │ │
│ │29A-123.45│ 29 chỗ │Nghĩa Đô │ 52.340   │ ● Sẵn sàng    │ ĐK hết 03/11 ⚠   │ │
│ │30F-555.66│ 16 chỗ │Ngô Quyền│ 88.100   │ ⛔ Bị chặn    │ Vượt mốc BD1 600 │ │
│ │29B-777.01│ 45 chỗ │Nghĩa Đô │ 140.020  │ 🔧 Sửa chữa   │ Thay má phanh    │ │
│ └──────────┴────────┴─────────┴──────────┴───────────────┴─────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 7.2 Hồ sơ kỹ thuật 1 xe
```
│ 29A-123.45 · Hyundai County 2021 · 29 chỗ · Đội Nghĩa Đô · 52.340 km           │
│ Trạng thái kỹ thuật: ● Sẵn sàng   [Đổi trạng thái…]                              │
│ [Giấy tờ] [Bảo dưỡng] [Số km] [Định mức nhiên liệu]                              │
│ ── Giấy tờ ─────────────────────────────────────────────── [+ Thêm giấy tờ]     │
│ Loại           Số               Hạn          Ảnh    Trạng thái                    │
│ Đăng ký xe     029123           —            📄     ✓                             │
│ Đăng kiểm      KĐ 2910V-123456  03/11/2026   📄     ⚠ còn 10 ngày                 │
│ BH TNDS        BV-889911        15/02/2027   📄     ✓                             │
│ Phù hiệu       PH-01-2345       01/06/2027   —      ✓ (thiếu ảnh)                 │
│ Thiết bị GSHT  —                —            —      ⛔ Chưa có                    │
│ ── Bảo dưỡng ──────────────────────────────────────────── [+ Ghi bảo dưỡng]    │
│ Cấp   Lần cuối            Hạn kế tiếp              Còn                           │
│ BD1   24/10/26 · 50.000   24/01/27 · 55.000 km     2.660 km / 92 ngày             │
│ BD2   24/10/26 · 50.000   24/10/27 · 70.000 km     17.660 km                      │
```

### 7.3 Ghi số km (Đội xe / BDSC) — dùng được trên điện thoại
```
┌─ Ghi số km ────────────────────────┐
│ Xe: 29A-123.45 (lần trước 52.340)  │
│ Số km hiện tại *  [ 52 910      ]  │
│ Thời điểm        [24/10/2026 17:30]│
│ Ảnh đồng hồ      [📷 Chụp]          │
│ Ghi chú          [               ] │
│ ☐ Đặt lại đồng hồ (chỉ BDSC)       │
│              [Huỷ]  [Lưu]          │
└────────────────────────────────────┘
```

### 7.4 Định mức nhiên liệu (BDSC lập — BGĐ duyệt)
```
│ Xe          Loại    Từ ngày     L/100km  Căn cứ             Trạng thái         │
│ 29A-123.45  29 chỗ  01/11/2026  14,5     NSX + chạy thử     ○ Chờ BGĐ [Duyệt]   │
│ 29A-123.46  29 chỗ  01/11/2026  16,8 ⚠   NSX                ○ Chờ BGĐ [Duyệt]   │
│                        ⚠ lệch +16% so với trung bình loại 29 chỗ                  │
│ [Chép định mức cho mọi xe cùng loại]          (BGĐ:) [Duyệt các dòng đã chọn]    │
```

### 7.5 Khối cảnh báo trên Dashboard
```
┌─ ⚠ Cảnh báo vận tải (12) ─────────────────────────── [Xem tất cả] ┐
│ ⛔ 30F-555.66 — Bảo dưỡng cấp 1: đã vượt mốc 87.500 km           │
│ ⛔ Trần Văn B (LX-015) — bằng lái: đã hết hạn 20/10/2026  [Đã xem]│
│ 🔴 29A-123.45 — Đăng kiểm: hết hạn 31/10/2026            [Đã xem]│
│ 🟠 HĐ 15/2026 — ĐSQ Nhật: hết hạn 05/11/2026             [Đã xem]│
└──────────────────────────────────────────────────────────────────┘
```

---

## 8. API chính

| Method | Path | Request | Response |
|---|---|---|---|
| POST | `/rest/v1/rpc/tms_fleet_status` | — | `[{vehicle_id, availability, current_km, blocks[], warnings[]}]` |
| POST | `/rest/v1/rpc/tms_vehicle_can_assign` | `{p_vehicle, p_start, p_end}` | `[{ok, blocks[], warnings[]}]` |
| POST | `/rest/v1/rpc/tms_vehicle_set_tech_status` | `{p_vehicle, p_status, p_note}` | 204 |
| GET / POST / PATCH | `/rest/v1/vehicle_documents?vehicle_id=eq.…&deleted_at=is.null` | trường mục 3.1 | |
| POST | Storage `tms-vehicle-docs/<vehicle_id>/<doc_type>/<uuid>.jpg` | file ≤ 5MB (nén ~200KB ở client) | path; client tính SHA-256 |
| GET / POST / PATCH | `/rest/v1/maintenance_levels`, `/vehicle_maintenance_plans` | | |
| POST | `/rest/v1/maintenance_records` | `{code, vehicle_id, level_id, done_date, odometer_km, …}` | lỗi nếu km lùi / ngày tương lai |
| GET / POST | `/rest/v1/odometer_readings` | `{vehicle_id, reading_km, read_at?, photo_*, note, is_reset?}` | lỗi `23514` khi lùi |
| GET / POST / PATCH | `/rest/v1/vehicle_fuel_norms` | | |
| POST | `/rest/v1/rpc/tms_fuel_norm_approve` | `{p_id}` | 204 |
| POST | `/rest/v1/rpc/tms_fuel_norm_at` | `{p_vehicle, p_on?}` | `[{liters_per_100km, kwh_per_100km, effective_from}]` |
| GET | `/rest/v1/tms_alerts?resolved_at=is.null&order=level,due_date` | | cảnh báo mở |
| POST | `/rest/v1/rpc/tms_alert_ack` | `{p_id}` | 204 |
| POST | Edge Function `tms-notify` (cron, header `x-cron-secret`) | `{}` | `{sent_push, sent_email}` — đọc `tms_alerts` chưa gửi, định tuyến theo vai trò/đội, đặt `notified_at` |

**Định tuyến `tms-notify`:** giấy tờ & bảo dưỡng → BDSC + Đội xe của đội xe đó; bằng lái/khám SK → TCHC + Đội xe của lái; hợp đồng → KHKD; nhà xe → KHKD; mức `expired` gửi thêm BGĐ. Email: **một thư tóm tắt/ngày** tới `ALERT_EMAIL_TO` (Resend đang dùng domain thử `onboarding@resend.dev` — chỉ gửi được tới email chủ tài khoản Resend; gửi tới từng cán bộ cần xác minh domain, xem câu hỏi mở).

---

## 9. User story & tiêu chí nghiệm thu

**US-G2A-01 – Chặn gán xe hết đăng kiểm (Đội xe)**
- Given xe 29A-123.45 đăng kiểm hết hạn 03/11/2026
  When điều độ gán xe cho chuyến 01/11 → 04/11
  Then hệ thống không cho gán, hiện "Đăng kiểm hết hạn 03/11/2026".
- When gán cho chuyến 01/11 → 02/11
  Then cho gán, kèm cảnh báo "Đăng kiểm sắp hết hạn".

**US-G2A-02 – Cảnh báo trước hạn (BDSC)**
- Given BH TNDS của 30F-555.66 hết hạn sau 30 ngày
  When job 00:20 chạy
  Then có cảnh báo mức "warn" trên Dashboard và push tới BDSC + Đội xe Ngô Quyền; chạy lại hôm sau không tạo trùng.
- When còn 15 ngày / 7 ngày / quá hạn
  Then cảnh báo lên mức soon / urgent / expired (expired gửi thêm BGĐ).
- When BDSC thêm BH mới hạn 1 năm
  Then lần chạy sau cảnh báo cũ tự đóng.

**US-G2A-03 – Ghi bảo dưỡng (BDSC)**
- Given xe đang quá hạn BD1
  When BDSC ghi phiếu BD2 ngày hôm nay, km 50.000
  Then hạn BD1 và BD2 đều tính lại từ hôm nay/50.000 km; xe hết bị chặn; lịch sử km có dòng 50.000 nguồn "bảo dưỡng".

**US-G2A-04 – Số km không lùi (Đội xe)**
- Given số km gần nhất 52.340
  When nhập 51.000
  Then báo "Số km 51000 nhỏ hơn lần ghi trước (52340 km lúc …)".
- When nhập 54.000 sau 1 ngày
  Then lưu được, gắn cờ "Tăng 1.660 km trong 1 ngày".

**US-G2A-05 – Đổi trạng thái kỹ thuật (BDSC)**
- When BDSC chuyển xe sang "Sửa chữa" mà không ghi chú
  Then hệ thống yêu cầu ghi chú.
- When có ghi chú "Thay má phanh"
  Then xe hiện "Sửa chữa", GĐ3 không gán được, nhật ký ghi người đổi.

**US-G2A-06 – Định mức nhiên liệu (BDSC, BGĐ)**
- Given BDSC lập định mức 14,5 L/100km từ 01/11
  When chưa duyệt
  Then GĐ5 chưa dùng; BDSC sửa được.
- When BGĐ duyệt
  Then định mức hiện hành = 14,5; không ai sửa được dòng này nữa.

**US-G2A-07 – Xe thuê ngoài**
- Given xe thuê chỉ có đăng kiểm + TNDS (thiếu phù hiệu)
  When KHKD gán
  Then chặn "Thiếu Phù hiệu"; KHKD thêm ảnh phù hiệu do nhà xe gửi thì gán được; không đòi kế hoạch bảo dưỡng.

**US-G2A-08 – Bảo mật**
- Given người chưa đăng nhập / nhân viên không có vai trò TMS
  When đọc giấy tờ xe hoặc cảnh báo
  Then bị chặn / thấy 0 dòng.

---

## 10. Câu hỏi mở cần V75 xác nhận

1. **Cấp bảo dưỡng thực tế** của V75: mấy cấp, chu kỳ km/tháng từng cấp, có khác theo loại xe (xe con / 16 / 29 / 45 chỗ, xe điện) không? Bảng hiện là [GIẢ ĐỊNH] BD1 5.000 km/3 tháng, BD2 20.000 km/12 tháng.
2. **Giấy tờ bắt buộc**: xe V75 có cần phù hiệu cho **mọi xe** (kể cả xe chỉ chạy nhiệm vụ) không? Thiết bị GSHT có lắp cho tất cả xe? Phí đường bộ có cần theo dõi hạn riêng không (hiện không bắt buộc)?
3. **Dung sai vượt mốc km** trước khi chặn: 500 km có hợp lý? Hay chặn ngay khi vượt mốc?
4. **Ngưỡng km bất thường**: 1.000 km/ngày có phù hợp (đoàn đi tỉnh xa)?
5. **Email cảnh báo**: muốn gửi tới email từng cán bộ (cần xác minh domain `v75.io.vn` trên Resend — thêm bản ghi DNS ở Nhân Hòa), hay chỉ một thư tóm tắt tới email TCHC như hiện tại?
6. **Ai nhập số km định kỳ** trước khi có app lái xe (GĐ4): Đội xe hằng tuần, hay BDSC khi xe về trạm?
7. **Định mức nhiên liệu**: V75 đã có quyết định định mức theo xe chưa (gửi file để nhập)? BGĐ duyệt từng xe hay theo loại xe?
8. **Dữ liệu ban đầu**: có file Excel giấy tờ xe (số, hạn đăng kiểm, BH…) và lần bảo dưỡng gần nhất của 100 xe không?
9. **Xe thuê ngoài**: ngoài đăng kiểm, TNDS, phù hiệu — có cần thêm BH hành khách (tai nạn người ngồi trên xe) không?
