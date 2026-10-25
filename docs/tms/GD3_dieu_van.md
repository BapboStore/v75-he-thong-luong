# TMS – GĐ3: TIẾP NHẬN YÊU CẦU & ĐIỀU VẬN (bước 1–3)

> Trạng thái: **ĐÃ DUYỆT và ĐÃ LÀM** — migration 046 áp 2026-10-25, send-push sự kiện `tms_assignment`, trang /tms/orders + /tms/dispatch v0.45.0
> DDL: [`GD3_ddl_046.sql`](GD3_ddl_046.sql) → ca làm chép thành `supabase/migrations/046_tms_dispatch.sql`.
> Đã chạy thử DDL + 39 bước trong `BEGIN … ROLLBACK` trên DB thật: **39/39 đạt**, DB không đổi (mục 4.6).
> Nền: GĐ1 (042–043), GĐ2A (044–045). Chuẩn chung: [`../TMS_PROMPT.md`](../TMS_PROMPT.md).

---

## 1. Phạm vi, vai trò, ma trận phân quyền

### 1.1 Phạm vi
```
Khách gửi yêu cầu ──► PHIẾU YÊU CẦU (YC-2026-00001)          ← KHKD nhập
                        │  nhiệm vụ / dịch vụ, khách, HĐ, số khách, thời gian,
                        │  loại xe × số lượng, đoàn khách (bảo mật)
                        ▼
                      LỆNH ĐIỀU XE (LDX-2026-00001) × n       ← KHKD lập "kế hoạch": 1 lệnh / 1 xe
                        │  loại xe, đội thực hiện / thuê ngoài, giờ, điểm dừng,
                        │  thời gian lái dự kiến; 1 lệnh phục vụ được nhiều yêu cầu (ghép chuyến)
                        ▼  KHKD "Giao lệnh"
                      GÁN XE + LÁI CHÍNH (+ LÁI PHỤ)          ← Đội xe (lệnh thuê ngoài: KHKD)
                        │  hệ thống kiểm tra 12 điều kiện (mục 2), CHẶN trùng lịch ngay trong DB
                        ▼
                      Đã gán ──► GĐ4: lái xe nhận lệnh, chạy, khách ký
```
| Nhóm | Bảng / hàm |
|---|---|
| Phiếu yêu cầu | `trip_requests`, `trip_request_lines` (loại xe × số lượng) |
| Đoàn khách (bảo mật) | `trip_guests` — **không cấp quyền bảng**, chỉ qua `tms_guest_list` / `tms_guest_save`, mỗi lần xem ghi `tms_access_logs` |
| Lệnh điều xe | `trip_orders`, `trip_order_requests` (M:N — ghép chuyến / nhiều xe), `trip_stops` |
| Gán | `trip_assignments` (xe), `trip_crew` (lái chính / phụ) — **chỉ ghi qua RPC**; exclusion constraint chống trùng |
| Kiểm tra | `tms_check_assignment` (gom GĐ1 `tms_driver_can_drive` + GĐ2A `tms_vehicle_can_assign` + nghỉ phép + giờ lái + số chỗ + điều chéo đội) |
| Lịch điều xe | `tms_timeline(từ, đến)` — xe × ngày cho KHKD, Đội xe |
| Thông báo lái xe | sự kiện mới `tms_assignment` trong Edge Function `send-push` (ca làm) |
| Trạng thái "Đang chạy" | `tms_fleet_status` bản mới |

**Không thuộc GĐ3:** lái xe nhận/từ chối lệnh, check-in, km, chi phí, ký xác nhận (GĐ4); đối soát, giá chuyến, tạm ứng (GĐ5); bảng kê, hoá đơn (GĐ6).

### 1.2 Ma trận phân quyền (X=Xem, T=Tạo, S=Sửa, D=Duyệt, H=Huỷ)
| Đối tượng | KHKD | Đội xe | BGĐ | KTTC | BDSC | TCHC | Lái xe |
|---|---|---|---|---|---|---|---|
| Phiếu yêu cầu | X T S H | X | X | X | X | X | – |
| Danh tính đoàn khách | X T S (có log) | – | X (có log) | – | – | – | GĐ4: chỉ trưởng đoàn + SĐT |
| Lệnh điều xe (soạn, giao) | X T S, Giao, H | X, S ghi chú | X, H | X | X | X | X (lệnh của mình) |
| Lịch trình lệnh **thường** | X T S | X T S (đội mình) | X | X | X | X | X (lệnh của mình) |
| Lịch trình lệnh **bảo mật** | X T S | X T S (đội mình) | X | – | – | – | X (lệnh của mình) |
| Gán / đổi xe-lái (lệnh của đội) | – | **T S** (đội thực hiện) | – | – | – | – | – |
| Gán / đổi xe-lái (lệnh thuê ngoài) | **T S** | T S | – | – | – | – | – |
| Duyệt điều chéo đội | – | **D** (đội gốc của lái) | – | – | – | – | – |
| Đổi thời gian lệnh | S | S (đội mình) | – | – | – | – | – |
| Lịch điều xe (timeline) | X | X | X | X (che tên đoàn bảo mật) | X (che) | X (che) | – |
| Nhật ký xem đoàn khách | – | – | X | – | – | X | – |

---

## 2. Business Rules

| Mã BR | Mô tả | Điều kiện | Hành động hệ thống | Mức |
|---|---|---|---|---|
| BR-G3-01 | Phân loại chuyến | NHIỆM VỤ phải gắn `mission_id`, không HĐ; DỊCH VỤ không gắn nhiệm vụ (HĐ có thể trống = bảng giá chung) | CHECK `ck_trip_requests_kind` | CHẶN |
| BR-G3-02 | HĐ đúng khách | `contract_id` không thuộc `customer_id` | từ chối | CHẶN |
| BR-G3-03 | Mã tự sinh | YC-năm-#####, LDX-năm-##### | default sequence | GHI NHẬN |
| BR-G3-04 | Yêu cầu có lệnh | gắn yêu cầu vào lệnh | yêu cầu `moi` → `da_lap_lenh` | GHI NHẬN |
| BR-G3-05 | Giao lệnh phải đủ | chưa gắn yêu cầu / chưa có điểm dừng | từ chối giao | CHẶN |
| BR-G3-06 | Trạng thái chỉ đổi qua chức năng | sửa thẳng `status` | trigger từ chối | CHẶN |
| BR-G3-07 | Đúng người điều | gán xe lệnh đội X: chỉ Đội xe X; lệnh thuê ngoài: KHKD / Đội xe | `tms_can_dispatch` | CHẶN |
| BR-G3-08 | **Trùng lịch xe / lái** | khoảng thời gian chồng lệnh khác đang hiệu lực | `tms_check_assignment` báo lệnh trùng; **exclusion constraint** chặn tuyệt đối (kể cả 2 người bấm cùng lúc) | CHẶN |
| BR-G3-09 | Giấy tờ / bảo dưỡng / trạng thái kỹ thuật | theo GĐ2A (hạn so với **ngày kết thúc**) | lý do từ `tms_vehicle_can_assign` | CHẶN |
| BR-G3-10 | Hạng bằng / bằng hết hạn / lái nghỉ | theo GĐ1 `tms_driver_can_drive` (hạn so với ngày kết thúc) | lý do | CHẶN |
| BR-G3-11 | **Nghỉ phép** | đơn nghỉ **đã duyệt** giao ngày chuyến | "X nghỉ phép dd/mm – dd/mm" | CHẶN |
| BR-G3-12 | Đơn nghỉ chờ duyệt | đơn `pending` giao ngày chuyến | cảnh báo | CẢNH BÁO |
| BR-G3-13 | **Giờ lái / ngày** | tổng thời gian lái dự kiến các lệnh của lái trong ngày > 600' (tham số) | chặn; > 480' cảnh báo — lệnh nhiều ngày chia đều theo ngày | CHẶN |
| BR-G3-14 | **Giờ lái / tuần** | > 2.880' (48 giờ) trong tuần | chặn | CHẶN |
| BR-G3-15 | **Lái liên tục** | chặng dài nhất `max_leg_minutes` > 240' mà không có lái phụ | cảnh báo "cần lái phụ hoặc bố trí nghỉ" | CẢNH BÁO |
| BR-G3-16 | Nghỉ giữa 2 lệnh | khoảng trống < 8 giờ [GIẢ ĐỊNH] | cảnh báo kèm mã lệnh liền kề | CẢNH BÁO |
| BR-G3-17 | Chưa nhập giờ lái dự kiến | `est_driving_minutes` trống | cảnh báo "chưa kiểm được giờ lái" | CẢNH BÁO |
| BR-G3-18 | **Đủ chỗ** | số khách > chỗ xe − lái − lái phụ | chặn | CHẶN |
| BR-G3-19 | Xe nhỏ hơn loại yêu cầu | số chỗ loại xe < loại lệnh | cảnh báo | CẢNH BÁO |
| BR-G3-20 | **Điều chéo đội** | lái V75 khác đội thực hiện lệnh | cảnh báo; gán xong lái ở trạng thái **chờ đội gốc duyệt**, lệnh giữ "Chờ gán" tới khi duyệt; tham số `cross_team_requires_approval` | CHẶN (tới khi duyệt) |
| BR-G3-21 | Đội gốc từ chối | từ chối lái chính | gán bị huỷ, lệnh về "Chờ gán" | GHI NHẬN |
| BR-G3-22 | Lái nhà xe khác xe | lái nhà xe A lái xe thuê của nhà xe B | cảnh báo | CẢNH BÁO |
| BR-G3-23 | Lệnh thuê ngoài dùng xe V75 / lệnh đội dùng xe thuê | | cảnh báo | CẢNH BÁO |
| BR-G3-24 | **Đổi xe / lái giữa chừng** | bắt buộc lý do; từ thời điểm T | gán cũ giữ lại khoảng [bắt đầu, T) trạng thái "đã thay"; gán mới [T, kết thúc) qua đủ kiểm tra; trước giờ chạy = huỷ gán cũ | CHẶN nếu không qua kiểm tra |
| BR-G3-25 | **Đổi thời gian** | phát sinh điểm, đoàn về muộn… bắt buộc lý do | xe + lái kéo theo; trùng lịch thì từ chối; chuyến đang chạy chỉ đổi giờ kết thúc; lý do ghi vào ghi chú lệnh | CHẶN nếu trùng |
| BR-G3-26 | **Phát sinh điểm** | thêm điểm sau khi giao lệnh | `added_after_dispatch = true` (GĐ5 đối soát chi phí ngoài giờ) | GHI NHẬN |
| BR-G3-27 | Sửa lệnh đã gán | đổi giờ / loại xe / đội / số khách trực tiếp | từ chối — dùng chức năng riêng | CHẶN |
| BR-G3-28 | **Huỷ lệnh** | KHKD / BGĐ, có lý do; không huỷ chuyến đang chạy | gán → huỷ; xe/lái rảnh ngay | CHẶN thiếu lý do |
| BR-G3-29 | Huỷ / từ chối yêu cầu | | lệnh chỉ phục vụ yêu cầu này bị huỷ; lệnh ghép thì chỉ gỡ yêu cầu | GHI NHẬN |
| BR-G3-30 | **Ghép chuyến** | 1 lệnh gắn ≥ 2 yêu cầu | tổng khách theo lệnh kiểm theo BR-G3-18; GĐ6 tách tiền theo yêu cầu | GHI NHẬN |
| BR-G3-31 | **Bảo mật đoàn khách** | đọc danh tính | chỉ KHKD, BGĐ, qua RPC; mỗi lần xem ghi nhật ký (người, lúc, IP) | CHẶN + GHI NHẬN |
| BR-G3-32 | Lịch trình đoàn bảo mật | yêu cầu đánh dấu bảo mật | điểm dừng chỉ KHKD, BGĐ, Đội xe, lái được gán thấy; timeline hiện "Đoàn (bảo mật)" với người khác | CHẶN |
| BR-G3-33 | Báo lệnh cho lái | gán / đổi / huỷ | push tới lái xe (ca làm: `send-push` sự kiện `tms_assignment`) | GHI NHẬN |
| BR-G3-34 | Nhật ký | mọi thay đổi yêu cầu, lệnh, gán, điểm dừng | `audit_row` → `activity_logs` | GHI NHẬN |

**Căn cứ (cần kiểm tra hiệu lực):** Luật TTATGT đường bộ 2024 (36/2024/QH15) Điều 64 — thời gian lái xe: không quá 10 giờ/ngày, không quá 4 giờ liên tục, không quá 48 giờ/tuần; Nghị định 158/2024/NĐ-CP — kinh doanh vận tải hành khách theo hợp đồng (hợp đồng/ danh sách hành khách đối với xe hợp đồng). Các ngưỡng để ở `tms_settings`.

---

## 3. Data fields

### 3.1 `trip_requests`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(20) | tự sinh | unique | YC-2026-00015 |
| trip_kind | `trip_kind` | ✓ | nhiem_vu / dich_vu | nhiem_vu |
| customer_id | uuid | ✓ | FK customers | Văn phòng Bộ |
| contract_id | uuid | | dịch vụ; phải của đúng khách | HĐ 15/2026 |
| mission_id | uuid | nhiệm vụ ✓ | FK missions | NV-2026-003 |
| request_channel | `request_channel` | ✓ | công văn / điện thoại / email / trực tiếp / khác | cong_van |
| document_no | varchar(100) | | | 1234/VP-HC |
| received_at | timestamptz | ✓ | mặc định now | |
| requester_name / phone | varchar | | người đặt xe | Chị Lan – 0912… |
| title | varchar(255) | ✓ | **không ghi danh tính nhạy cảm** | Đón đoàn ĐSQ Nhật |
| pax_count | smallint | ✓ | > 0 | 20 |
| start_at / end_at | timestamptz | ✓ | end > start | 26/10 08:00 – 17:00 |
| service_level | varchar(100) | | | Lễ tân cao cấp |
| itinerary_note | text | | | |
| is_confidential | bool | ✓ | | true |
| status | `trip_request_status` | ✓ | moi / da_lap_lenh / hoan_thanh / huy / tu_choi | |
| cancel_reason | text | | | |

`trip_request_lines`: vehicle_type_id ✓, quantity 1–50 ✓, note — unique (yêu cầu, loại xe).

### 3.2 `trip_guests` (qua RPC)
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| full_name | varchar(255) | ✓ | | Mr. Tanaka |
| title | varchar | | chức danh | Đại sứ |
| nationality | varchar | | | Nhật Bản |
| phone | varchar(30) | | | |
| is_head | bool | ✓ | tối đa 1 trưởng đoàn / yêu cầu | true |
| note | text | | | |

### 3.3 `trip_orders`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| code | varchar(20) | tự sinh | unique | LDX-2026-00042 |
| vehicle_type_id | uuid | ✓ | loại xe yêu cầu | Xe 29 chỗ |
| team_department_id | uuid | ✓ trừ thuê ngoài | đội thực hiện | Đội xe Nghĩa Đô |
| is_outsourced | bool | ✓ | | false |
| pax_count | smallint | ✓ | ≥ 0 | 20 |
| planned_start / planned_end | timestamptz | ✓ | end > start | |
| est_driving_minutes | int | khuyến nghị | tổng thời gian lái dự kiến (gợi ý từ tuyến GĐ1) | 300 |
| max_leg_minutes | int | | chặng lái liên tục dài nhất | 120 |
| status | `trip_order_status` | ✓ | nhap / cho_gan / da_gan / da_nhan / dang_chay / hoan_thanh / huy | |
| note | text | | lý do đổi giờ tự ghi thêm | |
| cancel_reason, sent_at, sent_by | | | | |

`trip_order_requests`: (order_id, request_id) PK, pax_count (khách của yêu cầu đó trên lệnh này).

### 3.4 `trip_stops`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| seq | smallint | ✓ | unique theo lệnh | 1 |
| stop_type | `trip_stop_type` | ✓ | don / tra / dung | don |
| location_id / address | uuid / text | 1 trong 2 | danh mục địa điểm GĐ1 hoặc gõ tay | Sân bay Nội Bài T2 |
| planned_at | timestamptz | | | 08:00 |
| added_after_dispatch | bool | tự đặt | | |

### 3.5 `trip_assignments` / `trip_crew`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| a.vehicle_id | uuid | |
| a.period / c.period | tstzrange `[)` | exclusion `ex_vehicle_busy`, `ex_driver_busy` khi `status = active` |
| status | `assignment_status` | active / replaced (đổi giữa chừng, giữ khoảng đã chạy) / cancelled |
| a.outsource_price | numeric(18,0) | giá thuê thoả thuận (GĐ5 đối chiếu) |
| a.note, end_reason, assigned_by/at, ended_by/at | | |
| c.role | `crew_role` | lai_chinh / lai_phu — tối đa 1 mỗi vai đang hiệu lực |
| c.cross_team, cross_team_status | bool, `cross_team_status` | cho_duyet / da_duyet / tu_choi |

### 3.6 Tham số mới
| key | Mặc định | |
|---|---|---|
| max_drive_minutes_day | 600 | CHẶN |
| warn_drive_minutes_day | 480 | CẢNH BÁO |
| max_drive_minutes_week | 2880 | CHẶN |
| max_continuous_minutes | 240 | CẢNH BÁO nếu không có lái phụ |
| min_rest_hours_between | 8 | [GIẢ ĐỊNH] CẢNH BÁO |

---

## 4. SQL DDL, trạng thái

### 4.1 DDL
[`GD3_ddl_046.sql`](GD3_ddl_046.sql): 8 ENUM, 9 bảng, 2 sequence, 5 tham số, 4 trigger, 20 hàm. Điểm chính:
- **Chống trùng lịch ở tầng DB**: `EXCLUDE USING gist (vehicle_id WITH =, period WITH &&) WHERE (status='active')` và tương tự cho lái xe — không phụ thuộc giao diện, chặn cả race condition.
- **Gán chỉ qua RPC** (bảng gán không có quyền INSERT/UPDATE): mọi lần gán đều qua `tms_check_assignment`.
- **Đổi giữa chừng không xoá lịch sử**: gán cũ thu hẹp thành `[bắt đầu, T)` + `replaced` ⇒ GĐ5 biết ai lái đoạn nào.
- **Giờ lái**: `tms_driver_load` chia đều thời gian lái dự kiến của mỗi lệnh theo số ngày lệnh trải qua, cộng theo ngày và theo tuần (thứ Hai–CN), tính khoảng nghỉ ngắn nhất với lệnh liền kề.
- **Đoàn khách**: bảng không cấp quyền gì cho `authenticated` ⇒ chỉ đọc được qua `tms_guest_list` (ghi `tms_access_logs`, IP từ header `cf-connecting-ip`).

### 4.2 Sơ đồ trạng thái

```mermaid
stateDiagram-v2
  direction LR
  state "Phiếu yêu cầu" as YC {
    [*] --> moi: KHKD nhập
    moi --> da_lap_lenh: gắn vào lệnh (tự động)
    moi --> tu_choi: KHKD từ chối
    moi --> huy: KHKD huỷ
    da_lap_lenh --> huy: KHKD huỷ (huỷ/gỡ lệnh)
    da_lap_lenh --> hoan_thanh: GĐ5 đối soát xong
  }
```

```mermaid
stateDiagram-v2
  direction LR
  [*] --> nhap: KHKD lập lệnh
  nhap --> cho_gan: KHKD "Giao lệnh"
  cho_gan --> da_gan: Đội xe gán (không chờ duyệt chéo)
  cho_gan --> cho_gan: gán lái đội khác — chờ đội gốc duyệt
  cho_gan --> da_gan: đội gốc duyệt
  da_gan --> cho_gan: đội gốc từ chối lái chính
  da_gan --> da_nhan: GĐ4 lái xe nhận lệnh
  da_nhan --> cho_gan: GĐ4 lái xe từ chối
  da_nhan --> dang_chay: GĐ4 check-in điểm đầu
  dang_chay --> hoan_thanh: GĐ4 khách ký / GĐ5
  nhap --> huy: KHKD/BGĐ
  cho_gan --> huy: KHKD/BGĐ
  da_gan --> huy: KHKD/BGĐ
  da_nhan --> huy: KHKD/BGĐ
```

```mermaid
stateDiagram-v2
  direction LR
  state "Gán xe / lái (trip_assignments, trip_crew)" as G {
    [*] --> active: tms_assign / tms_reassign
    active --> replaced: đổi giữa chừng (giữ đoạn đã chạy)
    active --> cancelled: đổi trước giờ chạy / huỷ lệnh / đội gốc từ chối
  }
```

### 4.3 Ai được chuyển trạng thái nào
| Chuyển | Ai | Hàm |
|---|---|---|
| Lệnh nhap → cho_gan | KHKD | `tms_order_send` |
| Gán (cho_gan → da_gan / giữ chờ duyệt) | Đội xe của đội thực hiện; lệnh thuê ngoài: KHKD, Đội xe | `tms_assign` |
| Đổi xe / lái | như trên, bắt buộc lý do | `tms_reassign` |
| Duyệt / từ chối điều chéo | Đội xe của **đội gốc** lái xe | `tms_cross_team_decide` |
| Đổi thời gian | KHKD, Đội xe thực hiện | `tms_order_set_period` |
| Huỷ lệnh | KHKD, BGĐ | `tms_order_cancel` |
| Huỷ / từ chối yêu cầu | KHKD | `tms_request_cancel` |
| da_gan → da_nhan → dang_chay → hoan_thanh | Lái xe / hệ thống | GĐ4 |

### 4.4 RPC
| Hàm | Trả về |
|---|---|
| `tms_check_assignment(lệnh, xe, lái, lái_phụ?, từ?, đến?, bỏ_qua_gán?)` | `(ok, blocks[], warnings[])` — gọi khi chọn xe/lái để hiện ngay |
| `tms_assign(lệnh, xe, lái, lái_phụ?, giá_thuê?, ghi_chú?)` | id gán; lỗi kèm lý do chặn |
| `tms_reassign(lệnh, thời_điểm, xe, lái, lái_phụ?, lý_do, giá_thuê?)` | id gán mới |
| `tms_cross_team_decide(crew, duyệt?, ghi_chú?)` | — |
| `tms_order_send(lệnh)` · `tms_order_cancel(lệnh, lý_do)` · `tms_request_cancel(yêu_cầu, lý_do, từ_chối?)` | — |
| `tms_order_set_period(lệnh, từ, đến, lý_do)` | cảnh báo[] |
| `tms_guest_list(yêu_cầu)` · `tms_guest_save(yêu_cầu, jsonb)` | danh sách / số người |
| `tms_timeline(từ_ngày, đến_ngày)` | dòng gán (xe, lệnh, giờ, lái, tên đoàn đã che) + lệnh chưa gán |
| `tms_fleet_status()` | thêm `dang_chay` |

### 4.5 Báo lệnh cho lái xe (ca làm)
Edge Function `send-push` thêm sự kiện `tms_assignment` `{ id: <trip_assignments.id> }`: người gọi phải là người vừa gán (`assigned_by`); người nhận = tài khoản của lái chính/phụ (`users.employee_id = drivers.employee_id`); nội dung "Lệnh LDX-… · 26/10 08:00 · 29A-123.45" (không ghi tên đoàn bảo mật). Gọi sau `tms_assign` / `tms_reassign` / `tms_order_cancel`.

### 4.6 Kết quả chạy thử (BEGIN … ROLLBACK, DB thật, 2026-10-25)
| # | Kiểm tra | Kết quả |
|---|---|---|
| 1–2 | HĐ không thuộc khách; nhiệm vụ thiếu mã nhiệm vụ | ✓ chặn |
| 3–4 | Mã YC tự sinh; gắn vào lệnh ⇒ "đã lập lệnh" | ✓ |
| 5–6 | Giao lệnh chưa có điểm dừng ⇒ chặn; giao xong ⇒ cho_gan; điểm thêm sau đánh dấu phát sinh | ✓ |
| 7–8 | Sửa thẳng trạng thái lệnh; KHKD gán xe lệnh của đội | ✓ chặn |
| 9–11 | Xe thiếu 5 giấy tờ ⇒ chặn; đủ ⇒ gán được ⇒ da_gan | ✓ |
| 12 | Xe + lái đã có lệnh trùng giờ | ✓ chặn, nêu mã lệnh và giờ |
| 13 | Ghi thẳng bảng gán | ✓ permission denied |
| 14 | Ghi trùng giờ bằng quyền postgres | ✓ exclusion constraint `ex_vehicle_busy` chặn |
| 15–18 | Lái đội Ngô Quyền cho lệnh Nghĩa Đô ⇒ cảnh báo; gán ⇒ lệnh "chờ gán", lái "chờ duyệt"; Đội Nghĩa Đô duyệt ⇒ chặn; đội gốc duyệt ⇒ da_gan | ✓ |
| 19 | Lái nghỉ phép đã duyệt | ✓ chặn "nghỉ phép 27/10 – 27/10" |
| 20 | Thêm 400' lái cùng ngày (11,7 giờ > 10) | ✓ chặn + cảnh báo chỉ nghỉ 1 giờ |
| 21 | 30 khách xe 29 chỗ | ✓ chặn "chỉ chở được 28" |
| 22 | Đổi lái từ 10h ⇒ lái A `replaced` 08–10, lái D `active` 10–17 | ✓ |
| 23 | Đổi sang xe đang bận | ✓ chặn |
| 24 | Đổi giờ kết thúc 18h ⇒ xe và lái kéo theo đến 18:00 | ✓ |
| 25 | KTTC: timeline hiện "Đoàn (bảo mật)", 0 điểm dừng | ✓ |
| 26–27 | KTTC xem đoàn; đọc thẳng bảng đoàn khách | ✓ chặn |
| 28–29 | KHKD lưu 3 khách (1 trưởng đoàn); xem ⇒ 3 người, có 1 dòng nhật ký xem | ✓ |
| 30 | Admin thấy tên đoàn thật trên timeline | ✓ |
| 31 | Lái A (đã bị thay từ 10h) vẫn thấy lệnh + lịch trình của mình, không thấy danh mục khách hàng | ✓ |
| 32 | Lệnh đang diễn ra ⇒ `tms_fleet_status` = dang_chay | ✓ |
| 33 | Huỷ lệnh ⇒ không còn gán active | ✓ |
| 34 | Huỷ yêu cầu ⇒ lệnh chỉ phục vụ yêu cầu này bị huỷ | ✓ |
| 35–36 | anon đọc yêu cầu / gọi timeline | ✓ permission denied |
| 37 | (GĐ1) xoá dòng giá của bảng giá đang soạn | ✓ chạy được |

---

## 5. Luồng chính và luồng ngoại lệ

### 5.1 Luồng chính
1. **Tiếp nhận** (KHKD): nhận công văn/điện thoại → "Yêu cầu mới": chọn NHIỆM VỤ (chọn nhiệm vụ) hoặc DỊCH VỤ (khách, HĐ); số khách, giờ, loại xe × số lượng; đánh dấu **bảo mật** nếu là đoàn đối ngoại; nhập danh sách đoàn (tab riêng, ghi nhật ký).
2. **Lập kế hoạch** (KHKD): nút "Lập lệnh từ yêu cầu" tạo n lệnh nháp theo dòng loại xe × số lượng, chia khách; mỗi lệnh chọn đội thực hiện hoặc "thuê ngoài", thêm điểm đón/trả (chọn từ danh mục địa điểm hoặc tuyến GĐ1 — chọn tuyến thì gợi ý thời gian lái = phút định mức tuyến).
3. **Giao lệnh** (KHKD) → lệnh hiện ở "Chờ gán" của đội.
4. **Gán** (Đội xe): mở lệnh → danh sách xe **sẵn sàng** của đội lọc theo loại; chọn xe → danh sách lái; mỗi lựa chọn hiện ngay ✓/⛔/⚠ từ `tms_check_assignment` → "Gán" → lái xe nhận push.
5. **Theo dõi** (KHKD, Đội xe): màn hình **Lịch điều xe** xe × ngày; khối "Chờ gán", "Chờ duyệt chéo".

### 5.2 Luồng ngoại lệ
| # | Tình huống | Xử lý |
|---|---|---|
| E1 | **Xe hỏng giữa chuyến** | Đội xe "Đổi xe/lái" từ thời điểm hỏng, chọn xe khác (đủ kiểm tra); gán cũ giữ đoạn đã chạy; BDSC đổi trạng thái xe hỏng sang "Sửa chữa" (GĐ2A) |
| E2 | **Lái ốm sáng hôm chạy** | "Đổi xe/lái" trước giờ chạy ⇒ gán cũ huỷ hẳn, lái mới qua kiểm tra nghỉ phép/giờ lái; push tới cả hai lái |
| E3 | **Đoàn kéo dài / phát sinh điểm** | Đội xe thêm điểm (đánh dấu phát sinh) + "Đổi thời gian" (lý do bắt buộc); nếu xe/lái đã có lệnh sau ⇒ báo trùng ⇒ đổi xe cho phần sau hoặc cho lệnh sau |
| E4 | **Thiếu xe/lái cao điểm** | KHKD đổi lệnh sang "thuê ngoài" (huỷ lệnh cũ, lập lệnh thuê) → tạo nhanh xe/lái nhà xe (GĐ1) → gán + giá thuê thoả thuận |
| E5 | **Mượn lái đội khác** | Gán ⇒ "chờ đội gốc duyệt"; đội gốc nhận thông báo, duyệt/từ chối; quá giờ chạy chưa duyệt ⇒ Đội xe đổi lái |
| E6 | **Khách huỷ** | KHKD "Huỷ yêu cầu" ⇒ lệnh riêng bị huỷ, lệnh ghép chỉ gỡ yêu cầu; xe/lái rảnh ngay; GĐ5 xét phí huỷ theo HĐ |
| E7 | **Ghép 2 đoàn nhỏ cùng tuyến** | KHKD gắn yêu cầu thứ 2 vào lệnh đã có; kiểm số chỗ; GĐ6 tách tiền theo yêu cầu |
| E8 | **Hai điều độ gán cùng xe cùng lúc** | Người bấm sau nhận "Trùng lịch … tải lại và chọn lại" (exclusion constraint) |
| E9 | **Chuyến nhiều ngày đi tỉnh** | Giờ lái chia theo ngày; > 10 giờ/ngày ⇒ cần lái phụ (giảm phần lái mỗi người) hoặc nhập lại thời gian lái dự kiến thực tế |
| E10 | **Đoàn bảo mật — người ngoài cần biết giờ** | KTTC/BDSC thấy mã lệnh, giờ, xe nhưng tên đoàn che, không thấy điểm dừng |

---

## 6. Kiểm soát rủi ro

| Rủi ro | Cách gian lận/sai sót xảy ra | Cách phát hiện | Cách chặn | Báo cáo/cảnh báo |
|---|---|---|---|---|
| Trùng lịch | Hai người gán cùng xe/lái; sửa tay giờ | Kiểm tra trước khi gán | Exclusion constraint DB | — |
| Điều xe "chui" | Gán xe không có yêu cầu để chạy việc riêng | Lệnh phải gắn yêu cầu mới giao được; mọi lệnh có người tạo/giao/gán | CHẶN giao lệnh trống | Báo cáo lệnh theo người gán, lệnh huỷ |
| Lái quá giờ | Gán dồn cho 1 lái | `tms_driver_load` | CHẶN > 10 giờ/ngày, 48 giờ/tuần | Báo cáo giờ lái dự kiến theo lái/tuần |
| Khai giờ lái dự kiến thấp | Nhập `est_driving_minutes` nhỏ để lách chặn | So với phút định mức tuyến; GĐ4/5 so giờ thực tế GPS | Cảnh báo lệch | Báo cáo lệch kế hoạch–thực tế |
| Lộ thông tin đoàn | Người không liên quan xem danh tính/lịch trình | Nhật ký xem đoàn; RLS | Danh tính chỉ qua RPC; lịch trình bảo mật che | BGĐ/TCHC xem nhật ký truy cập |
| Điều chéo không phép | Lấy lái đội khác không báo | Cờ cross_team | Lệnh không "đã gán" tới khi đội gốc duyệt | Danh sách chờ duyệt |
| Phân biệt nhiệm vụ / dịch vụ sai | Ghi chuyến dịch vụ thành nhiệm vụ để khỏi thu tiền | Nhiệm vụ bắt buộc gắn quyết định/dự toán | CHECK | Báo cáo chi phí theo nhiệm vụ (GĐ6) |
| Huỷ lệnh để che chuyến đã chạy | Huỷ sau khi xe chạy | Không huỷ được lệnh đang chạy; nhật ký | CHẶN | Báo cáo lệnh huỷ sát giờ |
| Giá thuê ngoài bất thường | Thoả thuận giá cao với nhà xe quen | Giá thuê lưu ở gán | — | GĐ5: so giá thuê cùng tuyến/loại xe |

---

## 7. Wireframe

Hai trang mới: **Vận tải › Yêu cầu & lệnh** (`/tms/orders`, KHKD) và **Vận tải › Điều xe** (`/tms/dispatch`, Đội xe — lịch xe × ngày + gán). KTTC/BDSC/TCHC xem (đã che).

### 7.1 Danh sách yêu cầu (KHKD)
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ VẬN TẢI › YÊU CẦU & LỆNH                               [+ Yêu cầu mới]        │
│ Trạng thái [Mới ▾]  Loại [Tất cả ▾]  Từ [25/10] Đến [31/10]   🔍              │
│ ┌──────────────┬─────────┬──────────────────────┬─────┬────────────┬────────┐ │
│ │ Mã           │ Loại    │ Tên đoàn / khách     │Khách│ Thời gian  │TT      │ │
│ │ YC-2026-0015 │ NV 🔒   │ Đón đoàn ĐSQ Nhật     │ 20  │26/10 08–17 │Đã lập  │ │
│ │ YC-2026-0016 │ DV      │ Cty X — tham quan    │ 10  │27/10 07–19 │Mới     │ │
│ └──────────────┴─────────┴──────────────────────┴─────┴────────────┴────────┘ │
```

### 7.2 Chi tiết yêu cầu + lập lệnh
```
│ YC-2026-0015 · NHIỆM VỤ NV-2026-003 · Văn phòng Bộ · 🔒 Bảo mật              │
│ Công văn 1234/VP-HC · Chị Lan 0912… · 20 khách · 26/10 08:00 – 17:00          │
│ Loại xe cần: 29 chỗ × 1, 7 chỗ × 1                                           │
│ [Đoàn khách (3) 👁 ghi nhật ký]  [Huỷ]  [Từ chối]                            │
│ ── Lệnh ───────────────────────────────────────── [Lập lệnh từ yêu cầu]      │
│ LDX-2026-0042  29 chỗ  Nghĩa Đô   08–17  ● Đã gán 29A-123.45 · Ng.V.Thanh     │
│ LDX-2026-0043  7 chỗ   Ngô Quyền  08–17  ○ Chờ gán                [Giao]      │
```

### 7.3 Lệnh (KHKD soạn)
```
│ LDX-2026-0043 · Nháp                                                          │
│ Loại xe [7 chỗ ▾]  Đội [Ngô Quyền ▾] ☐ Thuê ngoài   Khách [4]                 │
│ Từ [26/10 08:00]  Đến [26/10 17:00]                                          │
│ Lái dự kiến [180] phút  Chặng dài nhất [60] phút   [Gợi ý từ tuyến]           │
│ Điểm dừng:  1 Đón  Sân bay Nội Bài T2       08:00                             │
│             2 Dừng KS Daewoo                10:00                             │
│             3 Trả  Bộ Ngoại giao            11:30    [+ Điểm] [Chọn tuyến]    │
│ Yêu cầu: YC-2026-0015 (4 khách)  [+ Ghép yêu cầu khác]                        │
│                                         [Lưu]  [Giao lệnh cho đội]            │
```

### 7.4 Lịch điều xe (Đội xe / KHKD) — xe × ngày
```
┌──────────────────────────────────────────────────────────────────────────────┐
│ VẬN TẢI › ĐIỀU XE    Đội [Nghĩa Đô ▾]  Tuần [◀ 26/10 – 01/11 ▶]               │
│ Chờ gán (3) · Chờ duyệt chéo (1)                                              │
│ ┌─────────────┬──────────┬──────────┬──────────┬──────────┬───────┐          │
│ │ Xe          │ T2 26/10 │ T3 27/10 │ T4 28/10 │ T5 29/10 │ …     │          │
│ │ 29A-123.45  │██0042████│          │██0050██  │          │       │          │
│ │ 29 chỗ ●    │ Thanh    │          │ Huy      │          │       │          │
│ │ 29A-123.46  │   ██0044 │███0047███████████████│          │       │          │
│ │ 16 chỗ 🔧   │ ⛔ Sửa chữa ─────────────────────────────── │       │          │
│ │ (chưa gán)  │ ░0043░   │ ░0048░   │          │          │       │          │
│ └─────────────┴──────────┴──────────┴──────────┴──────────┴───────┘          │
│ Màu: ██ đã gán  ▓▓ đang chạy  ░░ chờ gán  ▒▒ chờ duyệt chéo   🔒 = bảo mật   │
```
Tự vẽ bằng lưới CSS (cột = ngày, ô = thanh theo giờ), không thêm thư viện. Bấm thanh ⇒ mở lệnh.

### 7.5 Gán xe + lái (Đội xe)
```
┌─ Gán LDX-2026-0043 · 7 chỗ · 26/10 08:00–17:00 · 4 khách ─────────┐
│ Xe   [29A-555.01 — 7 chỗ — Sẵn sàng ▾]                              │
│      ✓ Đủ giấy tờ   ⚠ BD1 sắp tới mốc 54.800 km                    │
│ Lái chính [Nguyễn Văn A — Ngô Quyền ▾]                              │
│      ✓ Bằng B2 (cũ)   ✓ Không nghỉ phép   ⚠ Dự kiến lái 8,5 giờ     │
│ Lái phụ   [— ▾]                                                     │
│ ⛔ (nếu có) Xe đã có lệnh LDX-2026-0039 (26/10 06:00 – 09:00)        │
│ Ghi chú [                     ]                                    │
│                                   [Huỷ]  [Gán]  (Gán tắt khi có ⛔)  │
└────────────────────────────────────────────────────────────────────┘
```

### 7.6 Đổi xe / lái giữa chừng
```
┌─ Đổi xe / lái — LDX-2026-0042 (đang chạy) ─────────────┐
│ Từ thời điểm *  [26/10/2026 11:30]                      │
│ Xe mới  [29A-123.46 ▾]   Lái chính [Lê Văn C ▾]         │
│ Lý do * [Xe hỏng điều hoà]                              │
│ ⓘ 29A-123.45 + Ng.V.Thanh giữ đoạn 08:00–11:30          │
│                               [Huỷ]  [Đổi]               │
└──────────────────────────────────────────────────────────┘
```

### 7.7 Đoàn khách (KHKD, BGĐ)
```
┌─ Đoàn khách — YC-2026-0015 🔒 ─── (mỗi lần mở đều được ghi nhật ký) ─┐
│ ★ Mr. Tanaka   Đại sứ      Nhật Bản   0901…                          │
│   Ms. Sato     Tham tán    Nhật Bản                                   │
│   [+ Thêm]  [Dán từ Excel]                          [Lưu]             │
└───────────────────────────────────────────────────────────────────────┘
```

---

## 8. API chính

| Method | Path | Request | Response |
|---|---|---|---|
| GET / POST / PATCH | `/rest/v1/trip_requests` | trường mục 3.1 | |
| GET / POST / DELETE | `/rest/v1/trip_request_lines` | `{request_id, vehicle_type_id, quantity}` | |
| POST | `/rest/v1/rpc/tms_guest_list` | `{p_request}` | danh sách đoàn (ghi log) |
| POST | `/rest/v1/rpc/tms_guest_save` | `{p_request, p_guests:[{full_name,title,nationality,phone,is_head,note}]}` | số người |
| GET / POST / PATCH | `/rest/v1/trip_orders?select=*,trip_order_requests(*),trip_stops(*)` | | |
| POST / DELETE | `/rest/v1/trip_order_requests` | `{order_id, request_id, pax_count}` | |
| GET / POST / PATCH / DELETE | `/rest/v1/trip_stops` | `{order_id, seq, stop_type, location_id \| address, planned_at}` | |
| POST | `/rest/v1/rpc/tms_order_send` | `{p_order}` | |
| POST | `/rest/v1/rpc/tms_check_assignment` | `{p_order, p_vehicle, p_driver, p_co_driver?}` | `[{ok, blocks, warnings}]` |
| POST | `/rest/v1/rpc/tms_assign` | `{p_order, p_vehicle, p_driver, p_co_driver?, p_outsource_price?, p_note?}` | uuid |
| POST | `/rest/v1/rpc/tms_reassign` | `{p_order, p_at, p_vehicle, p_driver, p_co_driver?, p_reason}` | uuid |
| POST | `/rest/v1/rpc/tms_cross_team_decide` | `{p_crew, p_approve, p_note?}` | |
| POST | `/rest/v1/rpc/tms_order_set_period` | `{p_order, p_start, p_end, p_reason}` | cảnh báo[] |
| POST | `/rest/v1/rpc/tms_order_cancel` · `tms_request_cancel` | `{…, p_reason}` | |
| POST | `/rest/v1/rpc/tms_timeline` | `{p_from, p_to}` | dòng lịch |
| GET | `/rest/v1/tms_access_logs?order=created_at.desc` | | BGĐ, TCHC |
| POST | Edge `send-push` | `{event:'tms_assignment', id}` | push lái xe |

---

## 9. User story & tiêu chí nghiệm thu

**US-G3-01 – Tiếp nhận yêu cầu nhiệm vụ (KHKD)**
- Given công văn của Văn phòng Bộ xin 1 xe 29 chỗ + 1 xe 7 chỗ đón đoàn ĐSQ ngày 26/10
  When KHKD nhập yêu cầu NHIỆM VỤ gắn nhiệm vụ NV-2026-003, đánh dấu bảo mật
  Then có YC-2026-xxxxx trạng thái "Mới"; không chọn nhiệm vụ thì không lưu được.

**US-G3-02 – Lập kế hoạch & giao lệnh (KHKD)**
- When bấm "Lập lệnh từ yêu cầu" Then có 2 lệnh nháp (29 chỗ, 7 chỗ); yêu cầu thành "Đã lập lệnh".
- Given lệnh chưa có điểm đón/trả When "Giao lệnh" Then báo "Lệnh chưa có điểm đón / trả".

**US-G3-03 – Gán xe có kiểm tra (Đội xe)**
- Given xe 29A-123.45 đã có lệnh 06:00–09:00 When chọn cho lệnh 08:00–17:00 Then hiện ⛔ "Xe đã có lệnh … (26/10 06:00 – 09:00)", nút Gán tắt.
- Given lái A có đơn nghỉ phép đã duyệt 26/10 Then hiện ⛔ "nghỉ phép 26/10 – 26/10".
- Given lái A đã có 400 phút lái ngày 26/10 When gán thêm lệnh 300 phút Then ⛔ "dự kiến lái 11,7 giờ … (> 10 giờ)".
- Given đủ điều kiện When "Gán" Then lệnh "Đã gán", lái A nhận thông báo đẩy.

**US-G3-04 – Điều chéo đội**
- Given lệnh của Đội Nghĩa Đô When gán lái đội Ngô Quyền Then lệnh vẫn "Chờ gán", lái "chờ đội gốc duyệt"; Đội Nghĩa Đô không duyệt được; Đội Ngô Quyền duyệt ⇒ lệnh "Đã gán".

**US-G3-05 – Đổi giữa chừng**
- Given lệnh 08–17 đang chạy, xe hỏng lúc 11:30 When "Đổi xe/lái" từ 11:30, nhập lý do Then xe cũ giữ 08:00–11:30 (đã thay), xe mới 11:30–17:00; GĐ5 thấy 2 đoạn.

**US-G3-06 – Phát sinh**
- When đoàn về muộn, Đội xe thêm điểm + đổi giờ kết thúc 19:00 có lý do Then điểm mới gắn "phát sinh", xe/lái kéo theo đến 19:00; nếu xe có lệnh 18:00 thì báo trùng.

**US-G3-07 – Bảo mật đoàn**
- Given yêu cầu bảo mật When KTTC xem lịch điều xe Then thấy "Đoàn (bảo mật)", không thấy điểm dừng, không mở được danh sách đoàn.
- When KHKD mở danh sách đoàn Then hiện danh sách và nhật ký ghi người, giờ, IP; BGĐ/TCHC xem được nhật ký.

**US-G3-08 – Huỷ**
- When KHKD huỷ yêu cầu có 1 lệnh riêng + 1 lệnh ghép Then lệnh riêng "Huỷ", lệnh ghép chỉ bỏ yêu cầu này; xe/lái rảnh.

---

## 10. Câu hỏi mở cần V75 xác nhận

1. **Ai giao lệnh, ai gán xe?** Thiết kế: KHKD lập + giao; **đội trưởng/điều độ mỗi đội** gán. Hay Quản lý 02 đội xe gán chung cho cả hai đội?
2. **Thời gian lái dự kiến**: KHKD tự nhập, hay mặc định = tổng phút định mức các tuyến đã chọn? Chuyến chờ khách cả ngày (lễ tân) tính thời gian lái thế nào?
3. **Nghỉ giữa 2 lệnh** tối thiểu bao nhiêu giờ (đang [GIẢ ĐỊNH] 8 giờ, chỉ cảnh báo)? Có cần CHẶN không?
4. **Điều chéo đội**: có cần đội gốc duyệt mọi trường hợp không, hay QL 02 đội xe gán thì coi như đã duyệt?
5. **Đoàn bảo mật**: ai được xem danh tính (đang: KHKD, BGĐ)? Đội trưởng đội xe có cần xem không? Lái xe chỉ cần tên + SĐT trưởng đoàn?
6. **Đơn nghỉ chờ duyệt** của lái: chỉ cảnh báo (đang thiết kế) hay chặn?
7. **Ghép chuyến** có thường xảy ra không (để làm UI ghép nổi bật hay ẩn trong menu phụ)?
8. **Chuyến nhiệm vụ** có cần số văn bản giao nhiệm vụ riêng cho từng chuyến (ngoài nhiệm vụ/dự toán năm)? — hiện dùng `document_no` của yêu cầu.
9. **Giá thuê xe ngoài**: thoả thuận theo chuyến lúc gán (đang thiết kế) hay theo bảng giá nhà xe?
10. **Thông báo**: ngoài lái xe, có cần báo cho KHKD khi lệnh đã gán / bị từ chối điều chéo không?
