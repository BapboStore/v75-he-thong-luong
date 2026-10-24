# TMS – GĐ1: DANH MỤC NỀN

> Trạng thái: **ĐÃ DUYỆT > Trạng thái: **THIẾT KẾ – chờ duyệt** (2026-10-24) ĐÃ LÀM** — migration 042 + 043 áp 2026-10-24, giao diện /tms/catalog v0.43.0
> DDL: [`GD1_ddl_042.sql`](GD1_ddl_042.sql) → ca làm chép thành `supabase/migrations/042_tms_master_data.sql`.
> Đã chạy thử DDL + 29 bước kiểm tra trong `BEGIN … ROLLBACK` trên DB thật: **29/29 đạt**, DB không đổi (xem mục 4.5).
> Chuẩn chung: [`../TMS_PROMPT.md`](../TMS_PROMPT.md).

Hiện trạng dữ liệu (2026-10-24): 8 phòng; Đội xe Nghĩa Đô 27 NV, Đội xe Ngô Quyền 26 NV, Quản lý đội xe 2 NV; 81 tài khoản (1 TP, 1 admin lương, 1 admin hệ thống, 78 user). PostgreSQL 17.6.

---

## 1. Phạm vi, vai trò, ma trận phân quyền

### 1.1 Phạm vi
| Nhóm | Bảng | Ghi chú |
|---|---|---|
| Khách hàng | `customers` | cơ quan Bộ, cơ quan nhà nước, cơ quan đại diện NN, tổ chức QT, doanh nghiệp, cá nhân |
| Nhiệm vụ/dự toán | `missions` | kế hoạch Bộ giao — GĐ3 gắn chuyến NHIỆM VỤ, GĐ6 báo cáo |
| Hợp đồng | `service_contracts` | hợp đồng dịch vụ với khách |
| Bảng giá | `price_lists`, `price_list_items` | theo phiên bản có ngày hiệu lực; chuyến / km / ngày / nửa ngày / giờ / km vượt / ngoài giờ / đêm / chờ / lưu đêm / ngày lễ / cuối tuần |
| Ngày lễ | **dùng lại** `attendance_holidays` | không tạo bảng mới |
| Địa điểm, tuyến | `locations`, `routes`, `route_stops` | km định mức tuyến (GĐ5 đối soát) |
| Trạm thu phí | `toll_stations`, `toll_station_fees`, `route_toll_stations` | phí theo nhóm xe 1–5 (GĐ5 đối chiếu vé) |
| Hạng bằng | `license_classes`, `license_class_coverage` | Luật 2024 + hạng cũ, "bằng nào lái được hạng nào" |
| Loại xe | `vehicle_types` | 5 loại: con, 7, 16, 29, 45 chỗ |
| Nhà xe | `vendors` | đơn vị cho thuê xe |
| Xe | `vehicles` | xe V75 (thuộc 1 đội) + xe thuê ngoài (thuộc 1 nhà xe) |
| Lái xe | `drivers` | lái V75 (gắn `employees`) + lái nhà xe |
| Đội xe | **dùng lại** `departments` + cờ `is_fleet_team` | Nghĩa Đô, Ngô Quyền |
| Người dùng | **dùng lại** `users`, `user_role`, `page_access` | chỉ thêm `tms_user_roles` |
| Tham số | `tms_settings` | không hard-code |

Ngoài phạm vi GĐ1: giấy tờ xe, bảo dưỡng, trạng thái kỹ thuật (GĐ2A); điều chéo đội theo lần gán (GĐ3).

### 1.2 Vai trò TMS
Vai trò TMS cấp riêng cho từng tài khoản trong `tms_user_roles` (một người có thể có nhiều vai trò). `admin_he_thong` luôn có mọi quyền TMS. **Không sửa enum `user_role`.**

| Vai trò (`tms_role`) | Ai | Phạm vi |
|---|---|---|
| `khkd` | cán bộ phòng KHKD | toàn trung tâm |
| `doi_xe` | đội trưởng/điều độ đội xe, Quản lý 02 đội xe | `department_id` = đội; NULL = cả 2 đội |
| `bdsc` | Trạm Kỹ thuật – Sửa chữa | toàn trung tâm |
| `kttc` | Phòng KTTC | toàn trung tâm |
| `tchc` | Phòng TCHC (quản trị TMS) | toàn trung tâm |
| `bgd` | Ban Giám đốc | toàn trung tâm |
| LÁI XE | **không cấp**: tự nhận diện khi tài khoản gắn với `drivers.employee_id` | chỉ hồ sơ mình + danh mục dùng chung |
| KHÁCH HÀNG | không có tài khoản | — |

### 1.3 Ma trận phân quyền (X=Xem, T=Tạo, S=Sửa, D=Duyệt, Xo=Xoá mềm)
| Danh mục | KHKD | Đội xe | BDSC | KTTC | TCHC | BGĐ | Lái xe |
|---|---|---|---|---|---|---|---|
| Khách hàng | X T S Xo | X | X | X S | X | X | – |
| Nhiệm vụ/dự toán | X T S Xo | X | X | X | X | X | – |
| Hợp đồng | X T S Xo | X | X | X | X | X | – |
| Bảng giá | X T S (khi soạn) | X | X | X | X | X **D** (kích hoạt/lưu trữ) | – |
| Địa điểm, tuyến, trạm thu phí | X T S Xo | X T S Xo | X | X | X | X | X |
| Hạng bằng | X | X | X | X | X T S | X | X |
| Loại xe | X | X | X T S | X | X T S | X | X |
| Nhà xe | X T S Xo | X | X | X S | X | X | – |
| Xe V75 | X | X | X T S Xo | X | X (+ đổi đội) | X (+ đổi đội) | X |
| Xe thuê ngoài | X T S | X T S | X T S | X | X | X | X |
| Lái V75 | X | X, S (đội mình) | X | X | X T S Xo | X | X (mình) |
| Lái nhà xe | X T S | X T S | X | X | X T S | X | – |
| Vai trò TMS | – (chỉ xem của mình) | – | – | – | X T S Xo | – | – |
| Tham số | X | X | X | X | X S | X | – |

"Xo" = đặt `deleted_at`; không ai có quyền DELETE cứng trên bảng chính.

---

## 2. Business Rules

| Mã BR | Mô tả | Điều kiện | Hành động hệ thống | Mức |
|---|---|---|---|---|
| BR-G1-01 | Mã nghiệp vụ duy nhất | trùng `code` bất kỳ bảng chính | từ chối lưu | CHẶN |
| BR-G1-02 | Biển số duy nhất bất kể cách viết | `29A-999.88` = `29a 99988` (so sánh `plate_normalized`) | từ chối lưu | CHẶN |
| BR-G1-03 | Biển số đúng mẫu VN | không khớp `^[0-9]{2}[A-Z]{1,2}[0-9]?[0-9]{4,5}$` sau chuẩn hoá | từ chối lưu | CHẶN |
| BR-G1-04 | Xe V75 thuộc đúng 1 đội | xe `v75` không có đội, hoặc đội không phải phòng đội xe | từ chối lưu | CHẶN |
| BR-G1-05 | Xe thuê thuộc đúng 1 nhà xe | xe `thue_ngoai` không có `vendor_id` hoặc lại có đội | từ chối lưu | CHẶN |
| BR-G1-06 | Đổi đội xe phải qua chức năng riêng | sửa thẳng `team_department_id` | từ chối; chỉ RPC `tms_vehicle_change_team` (BGĐ/TCHC, bắt buộc lý do, ghi `activity_logs`) | CHẶN |
| BR-G1-07 | Xe V75 phải khai dung tích bình / pin | xăng/dầu thiếu lít; điện thiếu kWh; hybrid thiếu một trong hai | từ chối lưu (GĐ5 dùng để chặn đổ vượt bình) | CHẶN |
| BR-G1-08 | Lái V75 không nhập trùng hồ sơ | `source = v75` | họ tên, SĐT, đội tự lấy từ `employees` (trigger), nhập tay bị ghi đè | CHẶN |
| BR-G1-09 | Mỗi nhân viên tối đa 1 hồ sơ lái xe | trùng `employee_id` | từ chối lưu | CHẶN |
| BR-G1-10 | Lái xe đúng 1 nguồn | `v75` phải có `employee_id`; `nha_xe` phải có `vendor_id` | từ chối lưu | CHẶN |
| BR-G1-11 | Nhân viên nghỉ việc / nghỉ hưu / luân chuyển | `employees.status` ≠ `dang_lam_viec` | lái xe tự chuyển `nghi` | GHI NHẬN |
| BR-G1-12 | Đội của lái V75 = phòng hiện tại | NV chuyển phòng (kể cả cron chuyển hẹn tháng sau — migration 039) | `drivers.team_department_id` tự cập nhật | GHI NHẬN |
| BR-G1-13 | Điều chéo đội phải duyệt | tham số `cross_team_requires_approval` = true | GĐ3 yêu cầu đội gốc duyệt khi gán | CẢNH BÁO (GĐ1 chỉ khai báo) |
| BR-G1-14 | Số bằng lái duy nhất | trùng `license_no` | từ chối lưu | CHẶN |
| BR-G1-15 | Hạng bằng đủ cho loại xe | hạng của lái không "bao" hạng yêu cầu của loại xe (`license_class_coverage`) | `tms_driver_can_drive` trả `false` → GĐ3 chặn gán | CHẶN (ở GĐ3) |
| BR-G1-16 | Bằng lái còn hạn | `license_expiry_date` < ngày chạy | `tms_driver_can_drive` trả `false` | CHẶN (ở GĐ3) |
| BR-G1-17 | Bằng/khám sức khoẻ sắp hết hạn | còn ≤ 30/15/7 ngày (tham số `doc_warning_days`) | cảnh báo trên danh sách lái xe; job cảnh báo hằng ngày làm ở GĐ2A | CẢNH BÁO |
| BR-G1-18 | Bằng hạng cũ được quy đổi | bằng B1, B2, C, D, E cũ còn hạn | dùng bảng quy đổi; bằng cũ D lái được tới 29 chỗ (không kể lái), không lái xe 45 chỗ | CHẶN (ở GĐ3) |
| BR-G1-19 | Bảng giá phải BGĐ kích hoạt | KHKD lưu bảng giá | trạng thái `draft`; chỉ BGĐ kích hoạt / lưu trữ | CHẶN |
| BR-G1-20 | Bảng giá đã kích hoạt không sửa được | sửa bảng hoặc đơn giá khi ≠ `draft` | từ chối; phải tạo phiên bản mới | CHẶN |
| BR-G1-21 | Không chồng hiệu lực bảng giá | 2 bảng `active` cùng hợp đồng (hoặc cùng là bảng chung) trùng ngày | kích hoạt bản mới tự đóng bản cũ đang mở (`effective_to` = ngày trước); còn chồng thì từ chối | CHẶN |
| BR-G1-22 | Bảng giá phải có đơn giá | kích hoạt bảng rỗng | từ chối | CHẶN |
| BR-G1-23 | Đơn giá là tiền HOẶC % | điền cả hai / thiếu cả hai; % chỉ cho ngày lễ, cuối tuần, đêm, ngoài giờ | từ chối lưu | CHẶN |
| BR-G1-24 | MST đúng mẫu, không trùng | MST khách / nhà xe sai 10 hoặc 10-3 số, hoặc trùng | từ chối lưu | CHẶN |
| BR-G1-25 | Không xoá cứng | xoá danh mục | chỉ đặt `deleted_at`; GĐ sau FK `RESTRICT` | CHẶN |
| BR-G1-26 | Mọi thay đổi bảng chính có nhật ký | insert/update/delete | trigger `audit_row` ghi `activity_logs` (cũ/mới, người sửa) | GHI NHẬN |
| BR-G1-27 | Nhà xe ngừng hợp tác | `vendors.status` ≠ `active` | GĐ3 không cho chọn xe/lái của nhà xe này | CẢNH BÁO (GĐ1) |
| BR-G1-28 | Lái nhà xe lái xe V75 | — | không cấm ở GĐ1; [GIẢ ĐỊNH] GĐ3 cảnh báo | CẢNH BÁO |

---

## 3. Data fields (bảng chính)

### 3.1 `customers`
| Trường | Kiểu | Bắt buộc | Ràng buộc/validate | Ví dụ |
|---|---|---|---|---|
| code | varchar(20) | ✓ | unique | `KH-0001` |
| name | varchar(255) | ✓ | | Đại sứ quán Nhật Bản tại Việt Nam |
| short_name | varchar(100) | | | ĐSQ Nhật |
| customer_type | enum `customer_type` | ✓ | | `co_quan_dai_dien_nn` |
| tax_code | varchar(14) | | `^[0-9]{10}(-[0-9]{3})?$`, unique khi còn hiệu lực | `0101234567` |
| address, phone, email | text/varchar | | email đúng định dạng (validate ở UI) | |
| contact_name, contact_phone | varchar | | | Ms. Tanaka / 0912… |
| billing_name, billing_address | varchar/text | | để xuất hoá đơn (GĐ6) | |
| status | enum `customer_status` | ✓ | mặc định `active` | |

### 3.2 `missions` (nhiệm vụ/dự toán)
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(30) | ✓ | unique | `NV-2026-001` |
| name | varchar(500) | ✓ | | Phục vụ Hội nghị ASEAN 2026 |
| decision_no / decision_date | varchar / date | | | 1234/QĐ-BNG, 2026-03-01 |
| issuer | varchar | | | Văn phòng Bộ |
| customer_id | uuid → customers | | | |
| fiscal_year | smallint | ✓ | 2020–2100 | 2026 |
| budget_amount | numeric(18,0) | | ≥ 0 | 500000000 |
| valid_from / valid_to | date | | to ≥ from | |
| status | `mission_status` | ✓ | draft/active/closed | |

### 3.3 `service_contracts`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(30) | ✓ | unique | `HD-2026-015` |
| customer_id | uuid | ✓ | FK | |
| contract_no | varchar(100) | ✓ | unique theo khách | 15/2026/HĐVC |
| signed_date, valid_from, valid_to | date | from ✓ | to ≥ from | |
| payment_term_days | smallint | | 0–365 | 30 |
| vat_rate | numeric(5,2) | | 0–100; trống = tham số `vat_rate_default` | 10 |
| file_path, file_sha256 | text, char(64) | | bucket Storage riêng (ca làm) | |
| status | `contract_status` | ✓ | | `active` |

### 3.4 `price_lists` / `price_list_items`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| price_lists.code | varchar(30) | ✓ | unique | `BG-CHUNG-2026` |
| contract_id | uuid | | NULL = bảng giá chung | |
| effective_from / effective_to | date | from ✓ | không chồng với bảng active khác cùng phạm vi | 2026-01-01 / NULL |
| status | `price_list_status` | ✓ | đổi qua RPC | draft |
| approved_by / approved_at | uuid / timestamptz | | do RPC ghi | |
| items.vehicle_type_id | uuid | | NULL = mọi loại xe | XE_16C |
| items.route_id | uuid | | giá trọn gói theo tuyến | Nội Bài ↔ Bộ NG |
| items.item_type | `price_item_type` | ✓ | unique theo (bảng, loại xe, tuyến, loại giá) | `day` |
| items.amount | numeric(18,0) | một trong hai | ≥ 0 | 3000000 |
| items.percent | numeric(5,2) | một trong hai | 0–500; chỉ holiday/weekend/night_hour/overtime_hour | 30 |
| items.included_km / included_hours | numeric | | km/giờ đã gồm trong giá ngày/chuyến | 200 / 10 |

### 3.5 `locations`, `routes`, `toll_stations`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| locations.code / name | varchar | ✓ | unique code | `DD-NOIBAI` / Sân bay Nội Bài T2 |
| location_type | `location_type` | ✓ | | `san_bay` |
| lat / lng | numeric(9,6) | | −90..90 / −180..180 | 21.214 / 105.803 |
| routes.origin/destination_location_id | uuid | ✓ | FK | |
| routes.standard_km | numeric(8,1) | ✓ | > 0, km một chiều | 32.5 |
| routes.standard_minutes | int | | > 0 | 50 |
| routes.is_round_trip | bool | ✓ | | false |
| route_stops.seq | smallint | ✓ | unique theo tuyến | 1, 2, 3 |
| toll_stations.code / road / is_etc | | ✓ code | | `TP-CT05-01` / CT.05 / true |
| toll_station_fees.toll_class / fee / effective_from | smallint / numeric / date | ✓ | nhóm 1–5; unique (trạm, nhóm, ngày) | 2 / 70000 / 2026-01-01 |

### 3.6 `license_classes`, `vehicle_types`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| license_classes.code | varchar(10) | ✓ | unique; hạng cũ có hậu tố `_CU` | `D1`, `B2_CU` |
| regime | `license_regime` | ✓ | `luat_2024` / `truoc_2025` | |
| max_passengers | smallint | | không kể lái; NULL = không giới hạn | 16 |
| vehicle_types.seat_count | smallint | ✓ | 2–60, **kể cả lái** | 16 |
| required_license_class_id | uuid | ✓ | FK hạng Luật 2024 | D1 |
| toll_class | smallint | ✓ | 1–5 | 2 |

Seed loại xe: XE_CON (5 chỗ, B, nhóm 1), XE_7C (B, 1), XE_16C (D1, 2), XE_29C (D2, 2), XE_45C (D, 3). Nhóm phí là [GIẢ ĐỊNH] — cần kiểm tra theo biểu phí hiện hành.

### 3.7 `vendors`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code / name | varchar | ✓ | unique code | `NX-001` / Cty TNHH Vận tải ABC |
| tax_code | varchar(14) | | như khách hàng | |
| contact_name, phone, email, address | | | | |
| bank_account / bank_name | varchar | | KTTC sửa được | |
| framework_contract_no / framework_valid_to | varchar / date | | hợp đồng nguyên tắc thuê xe | |
| status | `vendor_status` | ✓ | active/suspended/terminated | |

### 3.8 `vehicles`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(20) | ✓ | unique | `XE-001` |
| plate_number | varchar(20) | ✓ | xem BR-G1-02/03 | 29A-123.45 |
| plate_normalized | varchar(20) | tự sinh | upper + bỏ ký tự đặc biệt, unique | 29A12345 |
| vehicle_type_id | uuid | ✓ | FK | XE_29C |
| ownership | `vehicle_ownership` | ✓ | `v75` / `thue_ngoai` | |
| team_department_id | uuid | V75 ✓ | phòng có `is_fleet_team` | DX_NGHIADO |
| vendor_id | uuid | thuê ✓ | FK | |
| brand / model / manufacture_year / color | | | năm 1980–2100 | Ford / Transit / 2022 / Bạc |
| vin / engine_no | varchar(30) | | | |
| seat_count | smallint | | NULL = theo loại xe | |
| fuel_type | `fuel_type` | ✓ | xang/dau/dien/hybrid | dau |
| tank_capacity_l / battery_kwh | numeric(6,1) | xem BR-G1-07 | > 0 | 80 |
| gps_device_id | varchar(50) | | khớp file km GPS (GĐ5) | |
| etc_tag_no | varchar(30) | | khớp sao kê VETC/ePass (GĐ5) | |
| in_service_date | date | | | |
| status | `vehicle_status` | ✓ | **vòng đời**: dang_su_dung / tam_ngung / thanh_ly (trạng thái kỹ thuật ở GĐ2A) | |
| photo_path | text | | Storage | |

### 3.9 `drivers`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(20) | ✓ | unique | `LX-001`, `LXN-001` |
| source | `driver_source` | ✓ | v75 / nha_xe | |
| employee_id | uuid | V75 ✓ | unique, FK employees | |
| vendor_id | uuid | nhà xe ✓ | FK vendors | |
| full_name / phone / team_department_id | | ✓ tên | V75: **tự đồng bộ** từ employees | |
| id_number | varchar(12) | | chỉ lái nhà xe; 9–12 số | 001099012345 |
| license_no | varchar(20) | | unique khi còn hiệu lực | 010123456789 |
| license_class_id | uuid | | FK license_classes | D_CU |
| license_issued_date / license_expiry_date | date | | hết hạn > cấp | 2015-01-01 / 2030-01-01 |
| license_issuer | varchar | | | Sở GTVT Hà Nội |
| license_photo_path / license_photo_sha256 | text / char(64) | | Storage | |
| health_check_date / health_check_expiry | date | | | |
| status | `driver_status` | ✓ | dang_lai / tam_dung / nghi | |

### 3.10 `tms_user_roles`, `tms_settings`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| user_id | uuid | ✓ | FK users, cascade | |
| role | `tms_role` | ✓ | unique (user, role, đội) khi còn hiệu lực | doi_xe |
| department_id | uuid | | phạm vi đội | DX_NGOQUYEN |
| tms_settings.key / value | text / jsonb | ✓ | key unique | `doc_warning_days` / `[30,15,7]` |

Tham số khởi tạo: `doc_warning_days` = [30,15,7]; `cross_team_requires_approval` = true; `vat_rate_default` = 10 ([GIẢ ĐỊNH], cần kiểm tra chính sách giảm thuế GTGT đang hiệu lực); `price_list_needs_bgd` = true.

Mọi bảng chính có thêm `created_at, created_by, updated_at, updated_by` (trigger `tms_touch` tự điền theo người đăng nhập) và `deleted_at`.

---

## 4. SQL DDL, trạng thái

### 4.1 DDL
Toàn bộ trong [`GD1_ddl_042.sql`](GD1_ddl_042.sql): 15 ENUM, 19 bảng, cờ `departments.is_fleet_team`, 7 trigger function, 6 RPC/hàm quyền, RLS cho 19 bảng, seed hạng bằng + loại xe + tham số.

Điểm kỹ thuật chính:
- PK `uuid_generate_v4()` như toàn hệ thống; `code` unique ở mọi bảng chính.
- `vehicles.plate_normalized` là cột sinh (`generated always … stored`), unique khi chưa xoá.
- `price_lists` có **exclusion constraint** (`btree_gist`) chặn hai bảng `active` chồng ngày cùng phạm vi.
- `price_list_items` unique với `NULLS NOT DISTINCT` (PG ≥ 15).
- Hai trigger chặn sửa (`tms_vehicles_guard`, `tms_price_lists_guard`) chỉ cho đổi khi RPC bật cờ phiên `set_config('v75.…','1', true)`.
- Lái V75 đồng bộ hai chiều: trigger `BEFORE` trên `drivers` lấy từ `employees`; trigger `AFTER UPDATE` trên `employees` đẩy sang `drivers`.
- Nhật ký: gắn `audit_row()` có sẵn (migration 005/006) cho 10 bảng chính.
- `REVOKE ALL … FROM anon, authenticated` rồi chỉ `GRANT SELECT, INSERT, UPDATE` (không DELETE) cho `authenticated`; bảng con (điểm dừng, trạm trên tuyến, phí trạm, đơn giá, quy đổi hạng) được DELETE.
- Mọi hàm `REVOKE … FROM public, anon`.

### 4.2 Sơ đồ trạng thái

```mermaid
stateDiagram-v2
  direction LR
  state "Bảng giá (price_lists)" as PL {
    [*] --> draft
    draft --> active: BGĐ kích hoạt
    active --> archived: BGĐ lưu trữ
    active --> active: có bản mới → tự đóng effective_to
    draft --> [*]: xoá mềm
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "Hợp đồng" as HD {
    [*] --> draft
    draft --> active: KHKD hiệu lực hoá
    active --> expired: quá valid_to (job GĐ2A)
    active --> terminated: KHKD thanh lý sớm
    expired --> active: gia hạn (sửa valid_to)
  }
  state "Nhiệm vụ" as NV {
    [*] --> n_draft
    n_draft --> n_active: KHKD
    n_active --> n_closed: KHKD / hết năm
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "Xe (vòng đời)" as XE {
    [*] --> dang_su_dung
    dang_su_dung --> tam_ngung: BDSC
    tam_ngung --> dang_su_dung: BDSC
    dang_su_dung --> thanh_ly: BDSC (BGĐ quyết định)
    tam_ngung --> thanh_ly: BDSC
  }
  state "Lái xe" as LX {
    [*] --> dang_lai
    dang_lai --> tam_dung: TCHC / Đội xe
    tam_dung --> dang_lai: TCHC / Đội xe
    dang_lai --> nghi: TCHC, hoặc tự động khi NV nghỉ việc
    tam_dung --> nghi: TCHC / tự động
  }
  state "Nhà xe" as NX {
    [*] --> active
    active --> suspended: KHKD
    suspended --> active: KHKD
    active --> terminated: KHKD
    suspended --> terminated: KHKD
  }
```

### 4.3 Ai được chuyển trạng thái nào
| Đối tượng | Chuyển | Ai | Cách |
|---|---|---|---|
| Bảng giá | draft → active | BGĐ | RPC `tms_price_list_activate` |
| Bảng giá | active → archived | BGĐ | RPC `tms_price_list_archive` |
| Bảng giá | active → (đóng ngày) | hệ thống | trong RPC kích hoạt bản mới |
| Hợp đồng | draft ↔ active → terminated | KHKD | sửa trực tiếp |
| Hợp đồng | active → expired | hệ thống | job hằng ngày (làm cùng GĐ2A) |
| Nhiệm vụ | draft → active → closed | KHKD | sửa trực tiếp |
| Xe V75 | mọi trạng thái vòng đời | BDSC | sửa trực tiếp |
| Xe V75 | đổi đội | BGĐ, TCHC | RPC `tms_vehicle_change_team` (bắt buộc lý do) |
| Xe thuê | mọi trạng thái | KHKD, Đội xe, BDSC | sửa trực tiếp |
| Lái V75 | dang_lai ↔ tam_dung → nghi | TCHC; Đội xe (đội mình) | sửa trực tiếp |
| Lái V75 | → nghi | hệ thống | khi `employees.status` ≠ đang làm việc |
| Lái nhà xe | mọi trạng thái | KHKD, Đội xe, TCHC | sửa trực tiếp |
| Nhà xe | active ↔ suspended → terminated | KHKD | sửa trực tiếp |

### 4.4 RPC / hàm
| Hàm | Ai gọi | Việc |
|---|---|---|
| `tms_has_role(role, dept?)` | RLS, UI | có vai trò TMS (theo đội) không |
| `tms_is_staff()` | RLS | có vai trò TMS bất kỳ |
| `tms_current_driver_id()` | RLS, UI | id lái xe của người đang đăng nhập |
| `tms_my_roles()` | UI dựng menu | danh sách vai trò + có phải lái xe |
| `tms_price_list_activate(id)` / `tms_price_list_archive(id)` | BGĐ | đổi trạng thái bảng giá |
| `tms_vehicle_change_team(xe, đội, lý do)` | BGĐ, TCHC | đổi đội + ghi `activity_logs` |
| `tms_driver_can_drive(lái, loại xe, ngày)` | GĐ3 khi gán | trả `(ok, reason)`: trạng thái, bằng có khai chưa, còn hạn, đủ hạng |

### 4.5 Kết quả chạy thử (BEGIN … ROLLBACK, DB thật, 2026-10-24)
| # | Kiểm tra | Kết quả |
|---|---|---|
| 1 | Admin tạo khách, `created_by` tự điền | ✓ |
| 2 | Tạo xe V75 đội Nghĩa Đô | ✓ |
| 3 | Xe V75 gán phòng KHKD | ✓ bị chặn |
| 4 | Trùng biển số viết khác (`29a 99988`) | ✓ bị chặn |
| 5 | Xe V75 thiếu dung tích bình | ✓ bị chặn (`ck_vehicles_capacity`) |
| 6 | Sửa thẳng đội xe | ✓ bị chặn |
| 7 | Đổi đội qua RPC | ✓ đổi + 1 dòng nhật ký |
| 8 | Lái V75: tên gõ sai bị ghi đè, đội lấy từ employees | ✓ |
| 9–11 | Bằng D cũ: lái 29 chỗ ✓; 45 chỗ ✗; hết hạn ✗ | ✓ |
| 12 | Nhà xe + lái nhà xe + xe thuê | ✓ |
| 13–16 | Bảng giá: kích hoạt ✓; sửa đơn giá/bảng sau kích hoạt bị chặn; bản mới tự đóng bản cũ 2026-12-31 | ✓ |
| 17–18 | User KHKD chưa cấp vai trò: thấy 0 khách, không tạo được | ✓ |
| 19–23 | Cấp `khkd`: thấy và tạo khách; tạo xe V75 bị chặn; kích hoạt bảng giá bị chặn; `tms_my_roles` = khkd | ✓ |
| 24–25 | Lái xe: thấy 2 xe, 0 khách, 1 hồ sơ (mình), 5 loại xe; tự sửa bằng không có tác dụng | ✓ |
| 26–28 | anon đọc customers / vehicles / gọi RPC | ✓ permission denied |
| 29 | Nhân viên nghỉ việc → lái xe `nghi` | ✓ |

---

## 5. Luồng chính và luồng ngoại lệ

### 5.1 Luồng chính – khởi tạo danh mục
1. Admin hệ thống cấp vai trò TMS (`tchc` cho TCHC; sau đó TCHC cấp `khkd`, `doi_xe`, `bdsc`, `kttc`, `bgd`).
2. TCHC kiểm tra bảng hạng bằng (đã seed) và loại xe (đã seed).
3. BDSC nhập 100 xe V75 (nhập tay hoặc **nhập Excel theo mẫu**), mỗi xe chọn đội.
4. TCHC tạo hồ sơ lái xe cho nhân viên hai đội: chọn nhân viên → nhập số bằng, hạng, hạn, ảnh bằng. Họ tên / SĐT / đội tự lấy. Có nút "Tạo hàng loạt từ nhân viên đội xe".
5. KHKD nhập khách hàng, nhiệm vụ/dự toán năm, hợp đồng, nhà xe.
6. KHKD nhập địa điểm thường đi, tuyến (km định mức), trạm thu phí trên tuyến.
7. KHKD soạn bảng giá chung → BGĐ kích hoạt. Hợp đồng có giá riêng → bảng giá gắn hợp đồng → BGĐ kích hoạt.

### 5.2 Luồng ngoại lệ
| # | Tình huống | Xử lý |
|---|---|---|
| E1 | **Nhập trùng biển số** (Excel ghi `29A12345`, đã có `29A-123.45`) | Chặn dòng đó, báo "Biển số đã có: XE-0xx"; các dòng khác vẫn nhập; xuất file lỗi |
| E2 | **Lái xe nghỉ việc / luân chuyển** giữa chừng | Khi TCHC đổi trạng thái NV, lái xe tự `nghi`; danh sách lái lọc bỏ; GĐ3 không gán được |
| E3 | **Lái xe chuyển đội** (chuyển công tác qua `employee_transfer`, kể cả hẹn tháng sau) | Đội của lái tự đổi theo phòng hiện tại; lịch sử xem ở lịch sử công tác |
| E4 | **Bằng lái hết hạn / đổi bằng mới theo Luật 2024** | Đội xe/TCHC sửa số bằng, hạng mới, hạn mới, ảnh mới; thay đổi ghi nhật ký; trong thời gian hết hạn `tms_driver_can_drive` = false |
| E5 | **Cần thuê xe gấp, nhà xe/xe chưa có trong danh mục** | KHKD/Đội xe tạo nhanh: nhà xe (tên + SĐT), xe thuê (biển số, loại xe), lái nhà xe (tên, SĐT, CCCD) — chỉ trường bắt buộc; bổ sung sau |
| E6 | **Giá thay đổi giữa năm** | KHKD tạo phiên bản bảng giá mới (sao chép từ bản cũ) với ngày hiệu lực mới → BGĐ kích hoạt → bản cũ tự đóng; chuyến cũ vẫn tính theo bản cũ |
| E7 | **BGĐ kích hoạt bảng giá có ngày hiệu lực chồng** lên bảng active đã có ngày kết thúc | Từ chối kèm thông báo; KHKD sửa ngày bản nháp |
| E8 | **Xe điều chuyển giữa hai đội** | BGĐ/TCHC dùng "Đổi đội", nhập lý do; nhật ký ghi đội cũ/mới |
| E9 | **Khách hàng trùng MST** (cùng cơ quan nhập hai lần) | Chặn; gợi ý khách đã có |
| E10 | **Xoá nhầm danh mục** | Xoá mềm nên khôi phục được (admin/TCHC bỏ `deleted_at`); nhật ký có giá trị cũ |
| E11 | **Nhân viên đội xe chưa có tài khoản** | Hồ sơ lái vẫn tạo được (gắn `employees`); app lái xe dùng được khi có tài khoản |

---

## 6. Kiểm soát rủi ro

| Rủi ro | Cách gian lận/sai sót xảy ra | Cách phát hiện | Cách chặn | Báo cáo/cảnh báo |
|---|---|---|---|---|
| Xe "ma" / xe trùng | Nhập một xe hai lần với biển số viết khác để tách chi phí | so `plate_normalized` | unique `plate_normalized` | — |
| Hồ sơ lái giả, trùng | Tạo hồ sơ lái thứ 2 cho cùng NV | unique `employee_id`, `license_no` | CHẶN | — |
| Bằng không đủ hạng | Khai hạng cao hơn thực tế | ảnh bằng lái + hash; TCHC đối chiếu bản gốc | chỉ TCHC/Đội xe sửa; mọi lần sửa ghi nhật ký | Báo cáo "lái xe sửa hạng bằng trong 30 ngày" |
| Sửa giá sau khi đã báo khách | KHKD sửa đơn giá đã áp dụng để tăng/giảm doanh thu | trigger chặn sửa bảng giá đã kích hoạt | phải tạo phiên bản mới + BGĐ duyệt | Nhật ký kích hoạt bảng giá |
| Bảng giá "ưu đãi" ngầm | Tạo bảng giá riêng giá thấp cho khách quen | bảng gắn hợp đồng phải BGĐ kích hoạt | CHẶN không qua BGĐ | Báo cáo so sánh giá hợp đồng vs giá chung |
| Km định mức tuyến bị nâng | Tăng `standard_km` để hợp thức hoá km khai khống (GĐ5) | nhật ký sửa tuyến; so với khoảng cách bản đồ | chỉ KHKD/Đội xe sửa; [GIẢ ĐỊNH] sửa km tuyến đã dùng cần KHKD trưởng phòng | Báo cáo "tuyến bị sửa km" |
| Dung tích bình khai sai | Khai bình lớn để hợp thức hoá đổ vượt (GĐ5) | so với thông số nhà sản xuất | chỉ BDSC sửa, có nhật ký | Cảnh báo dung tích lệch > 20% so với xe cùng loại |
| Đổi đội xe tuỳ tiện | Chuyển xe sang đội khác để né định mức đội | trigger chặn sửa thẳng | RPC BGĐ/TCHC + lý do | Nhật ký `tms.vehicle_change_team` |
| Lái nghỉ việc vẫn được gán | Quên cập nhật hồ sơ lái | trigger đồng bộ từ `employees` | tự `nghi` | — |
| Lộ dữ liệu khách/nhà xe | Người ngoài TMS xem danh mục | RLS `tms_is_staff()` | anon bị chặn hẳn; NV thường không thấy | Kiểm tra định kỳ GĐ7 |
| Xoá dấu vết | Xoá cứng danh mục đã dùng | không có quyền DELETE | xoá mềm + FK RESTRICT | Nhật ký `audit_row` |

---

## 7. Wireframe

Trang mới **"Vận tải › Danh mục"** (`/tms/danh-muc`), một trang nhiều tab; tab hiện theo vai trò. Ẩn bằng `page_access` cho tới khi thí điểm.

### 7.1 Khung trang (web)
```
┌───────────────────────────────────────────────────────────────────────────┐
│ VẬN TẢI › DANH MỤC                                       [Vai trò: KHKD]  │
├───────────────────────────────────────────────────────────────────────────┤
│ [Khách hàng] [Nhiệm vụ] [Hợp đồng] [Bảng giá] [Địa điểm & tuyến]          │
│ [Trạm thu phí] [Xe] [Nhà xe] [Lái xe] [Loại xe & hạng bằng] [Phân quyền]  │
├───────────────────────────────────────────────────────────────────────────┤
│ 🔍 Tìm…            Lọc: [Trạng thái ▾] [Loại ▾]   [+ Thêm] [⇪ Nhập Excel] │
│ ┌──────┬──────────────────────────┬────────────┬──────────┬────────────┐  │
│ │ Mã   │ Tên                      │ Loại       │ MST      │ Trạng thái │  │
│ ├──────┼──────────────────────────┼────────────┼──────────┼────────────┤  │
│ │KH-001│ Văn phòng Bộ Ngoại giao  │ Cơ quan Bộ │          │ ● Hoạt động│  │
│ │KH-002│ ĐSQ Nhật Bản             │ CQ đại diện│          │ ● Hoạt động│  │
│ └──────┴──────────────────────────┴────────────┴──────────┴────────────┘  │
└───────────────────────────────────────────────────────────────────────────┘
```

### 7.2 Tab Xe (BDSC)
```
│ Đội: [Tất cả ▾]  Sở hữu: [V75 ▾]  Loại: [Tất cả ▾]   [+ Thêm xe] [⇪ Excel]│
│ ┌──────┬────────────┬────────┬──────────┬──────┬────────┬──────────────┐ │
│ │ Mã   │ Biển số    │ Loại   │ Đội/NX   │ NL   │ Bình   │ Trạng thái   │ │
│ │XE-001│ 29A-123.45 │ 29 chỗ │ Nghĩa Đô │ Dầu  │ 100 L  │ Đang sử dụng │ │
│ │XE-N01│ 30F-123.45 │ 16 chỗ │ NX ABC   │ Dầu  │ —      │ Đang sử dụng │ │
│ └──────┴────────────┴────────┴──────────┴──────┴────────┴──────────────┘ │

┌─ Thêm / sửa xe ───────────────────────────────────────────────┐
│ Mã xe*  [XE-001]          Biển số* [29A-123.45]               │
│ Sở hữu* (●) V75  ( ) Thuê ngoài                               │
│ Đội*    [Đội xe Nghĩa Đô ▾]   (đã lưu: khoá; nút [Đổi đội…])  │
│ Loại xe*[Xe 29 chỗ ▾]   Số chỗ thực tế [  ]                   │
│ Hãng [Hyundai] Model [County] Năm SX [2021] Màu [Trắng]       │
│ Số khung [        ]  Số máy [        ]                        │
│ Nhiên liệu* [Dầu ▾]  Dung tích bình* [100] L   Pin [  ] kWh   │
│ Mã thiết bị GSHT [      ]   Thẻ thu phí [      ]              │
│ Ngày đưa vào sử dụng [__/__/____]   Trạng thái [Đang sử dụng▾]│
│ Ảnh xe [📷 Chọn]                                              │
│                                   [Huỷ]  [Lưu]                │
└───────────────────────────────────────────────────────────────┘
```

### 7.3 Tab Lái xe (TCHC / Đội xe)
```
│ Nguồn: [V75 ▾]  Đội: [Ngô Quyền ▾]  Cảnh báo: [☐ Bằng sắp hết hạn]       │
│ [+ Thêm lái V75] [+ Thêm lái nhà xe] [⚡ Tạo hàng loạt từ NV đội xe]       │
│ ┌──────┬──────────────────┬──────────┬──────┬────────────┬──────────────┐│
│ │ Mã   │ Họ tên           │ Đội/NX   │ Hạng │ Hạn bằng   │ Trạng thái   ││
│ │LX-012│ Nguyễn Văn A     │ Ngô Quyền│ D2   │ 12/03/2029 │ Đang lái     ││
│ │LX-015│ Trần Văn B       │ Ngô Quyền│ D(cũ)│ ⚠ 05/11/26 │ Đang lái     ││
│ │LX-031│ Lê Văn C         │ Nghĩa Đô │ —    │ ⛔ Chưa khai│ Đang lái     ││
│ └──────┴──────────────────┴──────────┴──────┴────────────┴──────────────┘│

┌─ Hồ sơ lái xe V75 ────────────────────────────────────────────┐
│ Nhân viên* [Nguyễn Văn A — Đội xe Ngô Quyền ▾]                │
│ Họ tên / SĐT / Đội: (lấy từ hồ sơ nhân viên, không sửa ở đây) │
│ Số bằng* [010123456789]   Hạng* [D2 ▾]                        │
│ Ngày cấp [__/__/____]  Hết hạn* [__/__/____]  Nơi cấp [     ] │
│ Ảnh bằng (2 mặt) [📷]                                         │
│ Khám sức khoẻ: ngày [__/__/____]  hết hạn [__/__/____]        │
│ Trạng thái [Đang lái ▾]                                       │
│ Lái được: xe con · 7 chỗ · 16 chỗ · 29 chỗ   (tự tính)        │
│                                   [Huỷ]  [Lưu]                │
└───────────────────────────────────────────────────────────────┘
```

### 7.4 Tab Bảng giá (KHKD soạn, BGĐ duyệt)
```
│ [+ Bảng giá mới] [⧉ Sao chép thành phiên bản mới]                         │
│ ┌──────────────┬────────────────┬────────────┬────────────┬─────────────┐ │
│ │ Mã           │ Phạm vi        │ Từ ngày    │ Đến ngày   │ Trạng thái  │ │
│ │ BG-CHUNG-2026│ Bảng giá chung │ 01/01/2026 │ —          │ ● Hiệu lực  │ │
│ │ BG-HD015     │ HĐ 15/2026     │ 01/03/2026 │ 31/12/2026 │ ○ Đang soạn │ │
│ └──────────────┴────────────────┴────────────┴────────────┴─────────────┘ │
│ Chi tiết BG-HD015 (Đang soạn)                                             │
│ ┌───────────┬──────────────┬───────────────┬────────────┬──────────────┐  │
│ │ Loại xe   │ Tuyến        │ Loại giá      │ Đơn giá    │ Gồm          │  │
│ │ 16 chỗ    │ —            │ Theo ngày     │ 3.000.000 đ│ 200 km, 10 h │  │
│ │ 16 chỗ    │ —            │ Km vượt       │    12.000 đ│              │  │
│ │ (mọi loại)│ —            │ Ngày lễ       │     +30 %  │              │  │
│ │ 29 chỗ    │ Nội Bài↔Bộ NG│ Theo chuyến   │ 1.800.000 đ│              │  │
│ └───────────┴──────────────┴───────────────┴────────────┴──────────────┘  │
│ [+ Dòng giá]                        (BGĐ thấy:) [Kích hoạt] [Lưu trữ]      │
```

### 7.5 Tab Địa điểm & tuyến
```
│ Tuyến: TU-005  Nội Bài T2 → Bộ Ngoại giao (1 Tôn Thất Đàm)                │
│ Km định mức (1 chiều)* [32.5]  Thời gian [50] phút  [☐ Khứ hồi]           │
│ Điểm dừng:  1. Sân bay Nội Bài T2   2. KS Daewoo   3. Bộ Ngoại giao  [+]   │
│ Trạm thu phí: (không có)                                         [+ Trạm] │
```

### 7.6 Tab Phân quyền (TCHC)
```
│ [+ Cấp vai trò]                                                            │
│ ┌──────────────────────┬───────────┬──────────────┬────────────────────┐   │
│ │ Người dùng           │ Vai trò   │ Phạm vi      │                    │   │
│ │ Phạm Thị D (KHKD)    │ KHKD      │ Toàn TT      │ [Thu hồi]          │   │
│ │ Hoàng Văn E (QL đội) │ Đội xe    │ Ngô Quyền    │ [Thu hồi]          │   │
│ └──────────────────────┴───────────┴──────────────┴────────────────────┘   │
```

### 7.7 Mobile (lái xe)
GĐ1 chưa có màn hình riêng. Lái xe xem "Hồ sơ của tôi" (hạng bằng, hạn bằng, xe lái được) trong app lái xe ở GĐ4.

---

## 8. API chính

Không có backend riêng: bảng gọi qua PostgREST (`supabase-js`), RLS tự giới hạn; nghiệp vụ đặc biệt qua RPC.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/rest/v1/customers?deleted_at=is.null&order=name` | lọc `status`, `customer_type`, tìm `name=ilike.*…*` | danh sách khách |
| POST / PATCH | `/rest/v1/customers` | trường mục 3.1 | bản ghi; lỗi `23505` trùng mã/MST |
| GET / POST / PATCH | `/rest/v1/missions`, `/service_contracts`, `/vendors`, `/locations`, `/routes`, `/route_stops`, `/toll_stations`, `/toll_station_fees`, `/route_toll_stations` | như trên | |
| GET | `/rest/v1/price_lists?select=*,price_list_items(*)` | | bảng giá + đơn giá |
| POST / PATCH / DELETE | `/rest/v1/price_list_items` | chỉ khi bảng `draft` | lỗi `42501` nếu đã kích hoạt |
| GET | `/rest/v1/vehicles?select=*,vehicle_types(name),departments(name),vendors(name)` | lọc đội/sở hữu/loại | danh sách xe |
| POST (upsert) | `/rest/v1/vehicles?on_conflict=code` | mảng xe (nhập Excel) | lỗi từng dòng hiển thị cho người dùng |
| GET | `/rest/v1/drivers?select=*,license_classes(code,name)` | lọc `source`, `team_department_id`, `license_expiry_date=lte.<ngày>` | danh sách lái |
| POST / PATCH | `/rest/v1/drivers` | lái V75: `employee_id` + bằng; nhà xe: `vendor_id` + tên… | |
| POST | `/rest/v1/rpc/tms_price_list_activate` | `{ p_id }` | 204; lỗi nếu không phải BGĐ / chồng ngày / rỗng |
| POST | `/rest/v1/rpc/tms_price_list_archive` | `{ p_id }` | 204 |
| POST | `/rest/v1/rpc/tms_vehicle_change_team` | `{ p_vehicle, p_team, p_reason }` | 204 |
| POST | `/rest/v1/rpc/tms_driver_can_drive` | `{ p_driver, p_vehicle_type, p_on? }` | `[{ ok, reason }]` |
| POST | `/rest/v1/rpc/tms_my_roles` | — | `[{ role, department_id, is_driver }]` |
| GET / POST / PATCH | `/rest/v1/tms_user_roles` | `{ user_id, role, department_id? }`; thu hồi = PATCH `deleted_at` | chỉ TCHC/admin |
| GET / PATCH | `/rest/v1/tms_settings?key=eq.…` | `{ value }` | chỉ TCHC sửa |

Nhập Excel làm ở trình duyệt bằng `exceljs` (đã có): đọc file mẫu → kiểm tra từng dòng → upsert theo `code` → xuất lại file các dòng lỗi.

---

## 9. User story & tiêu chí nghiệm thu

**US-G1-01 – Nhập xe hàng loạt (BDSC)**
Là cán bộ BDSC, tôi muốn nhập 100 xe từ Excel để không phải gõ tay.
- Given file mẫu có 100 dòng, trong đó 1 dòng trùng biển số đã có
  When tôi bấm "Nhập Excel"
  Then 99 xe được tạo, 1 dòng báo lỗi "Biển số đã có", tôi tải được file lỗi.
- Given dòng xe V75 không ghi dung tích bình
  When nhập
  Then dòng đó báo lỗi thiếu dung tích bình.

**US-G1-02 – Hồ sơ lái V75 không nhập trùng (TCHC)**
- Given nhân viên Nguyễn Văn A thuộc Đội xe Ngô Quyền
  When tôi tạo hồ sơ lái xe cho A
  Then họ tên, SĐT, đội tự điền từ hồ sơ nhân viên và không sửa được ở màn hình lái xe.
- Given A đã có hồ sơ lái xe
  When tôi tạo hồ sơ lái thứ hai cho A
  Then hệ thống từ chối.

**US-G1-03 – Lái xe nghỉ việc tự ngừng (hệ thống)**
- Given A đang ở trạng thái "Đang lái"
  When TCHC chuyển A sang "Đã nghỉ việc" trong Nhân sự
  Then hồ sơ lái của A chuyển "Nghỉ" và không còn trong danh sách lái có thể gán.

**US-G1-04 – Kiểm tra hạng bằng (Đội xe)**
- Given lái xe có bằng hạng D cũ còn hạn
  When tôi xem "Lái được"
  Then hiển thị xe con, 7, 16, 29 chỗ; không có xe 45 chỗ.
- Given bằng hết hạn hôm qua
  When GĐ3 gọi `tms_driver_can_drive`
  Then trả `ok = false`, lý do "Bằng lái hết hạn ngày …".

**US-G1-05 – Bảng giá phải BGĐ duyệt (KHKD, BGĐ)**
- Given KHKD soạn bảng giá HĐ 15/2026
  When KHKD lưu
  Then bảng ở trạng thái "Đang soạn", chưa dùng để tính giá.
- Given bảng "Đang soạn" có ít nhất 1 đơn giá
  When BGĐ bấm "Kích hoạt"
  Then bảng "Hiệu lực"; bảng cũ cùng hợp đồng đang mở tự kết thúc vào ngày trước.
- Given bảng đã "Hiệu lực"
  When KHKD sửa đơn giá
  Then hệ thống từ chối, gợi ý "Sao chép thành phiên bản mới".

**US-G1-06 – Đổi đội xe có kiểm soát (BGĐ/TCHC)**
- Given xe XE-001 thuộc Nghĩa Đô
  When BDSC sửa đội trong form
  Then không cho sửa (trường khoá).
- When TCHC dùng "Đổi đội…" chọn Ngô Quyền và nhập lý do
  Then xe chuyển đội, nhật ký ghi đội cũ, đội mới, lý do, người làm.

**US-G1-07 – Phân quyền TMS (TCHC)**
- Given nhân viên KHKD chưa được cấp vai trò TMS
  When mở trang Danh mục
  Then không thấy dữ liệu khách hàng.
- When TCHC cấp vai trò KHKD
  Then người đó xem/tạo được khách hàng nhưng không tạo được xe V75.

**US-G1-08 – Tạo nhanh xe thuê ngoài (KHKD/Đội xe)**
- Given cần thuê gấp 1 xe 16 chỗ của nhà xe chưa có
  When KHKD tạo nhà xe (tên, SĐT), xe (biển số, loại), lái (tên, SĐT)
  Then lưu được chỉ với các trường bắt buộc; xe thuê không cần dung tích bình.

**US-G1-09 – Bảo mật**
- Given người chưa đăng nhập (anon)
  When gọi API danh mục bất kỳ
  Then nhận lỗi permission denied.

---

## 10. Câu hỏi mở cần V75 xác nhận

1. **Ai giữ vai trò nào?** Danh sách người dùng cho từng vai trò TMS: KHKD, Đội xe (đội trưởng/điều độ mỗi đội), BDSC, KTTC, TCHC, BGĐ. BGĐ hiện chưa có tài khoản riêng?
2. **Đổi đội xe:** BGĐ hay TCHC được quyết định? (Thiết kế đang cho cả hai.)
3. **Mã nghiệp vụ:** dùng mẫu `XE-001`, `LX-001`, `LXN-001`, `KH-0001`, `NX-001`, `HD-<năm>-<số>`, `BG-…`, `NV-<năm>-<số>`, hay V75 đã có mã quen dùng (VD mã xe theo sổ tài sản)?
4. **Biển số đặc biệt:** V75 có xe biển xanh / biển NG / biển tạm không? Mẫu kiểm tra biển số hiện chỉ nhận biển dân sự thông thường.
5. **Loại xe:** có xe 4 chỗ, 9 chỗ, limousine, xe điện VinFast… cần tách loại riêng không? Nhóm phí đường bộ của từng loại ([GIẢ ĐỊNH] con/7 chỗ nhóm 1, 16/29 chỗ nhóm 2, 45 chỗ nhóm 3).
6. **Bảng giá hiện hành:** gửi bảng giá dịch vụ đang áp dụng (theo chuyến/km/ngày, phụ phí ngoài giờ, đêm, lễ, lưu đêm) để nhập mẫu và kiểm tra các loại giá đã đủ chưa.
7. **Lái nhà xe:** có cần lưu CCCD lái nhà xe không (dùng cho danh sách an ninh khi phục vụ đoàn ngoại giao)? Nếu có thì ai được xem?
8. **Thuế GTGT:** mức thuế áp dụng cho dịch vụ vận tải hành khách hiện tại (10% hay 8% theo chính sách giảm thuế) — cần kiểm tra hiệu lực.
9. **Hạng bằng:** xác nhận bảng quy đổi (B2 cũ → B; D cũ → tới 29 chỗ; E cũ → D) — căn cứ Luật TTATGT đường bộ 2024 (36/2024/QH15) Điều 57, 89 và Thông tư 35/2024/TT-BGTVT, **cần kiểm tra hiệu lực**.
10. **Nhân viên Quản lý 02 đội xe** (2 người, phòng QL_DOIXE) có lái xe không? Nếu có thì hồ sơ lái của họ thuộc đội nào?
11. **Nhập liệu ban đầu:** có sẵn file Excel danh sách 100 xe và bằng lái 60 lái xe không? Mình sẽ làm mẫu import khớp file đó.
