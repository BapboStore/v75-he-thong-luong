# TMS – GĐ4: APP LÁI XE & XÁC NHẬN HOÀN THÀNH (bước 4–5)

> Trạng thái: **ĐÃ DUYỆT và ĐÃ LÀM** — migration 047 + 048 áp 2026-10-26, header camera=(self), send-push 3 sự kiện mới, app /lai-xe + khối theo dõi trên trang Điều xe v0.46.0
> DDL: [`GD4_ddl_047.sql`](GD4_ddl_047.sql) → ca làm chép thành `supabase/migrations/047_tms_driver_app.sql`.
> Đã chạy thử DDL + 28 bước trong `BEGIN … ROLLBACK` trên DB thật: **28/28 đạt**, DB không đổi (mục 4.6).
> Nền: GĐ1–GĐ3 (042–046). Chuẩn chung: [`../TMS_PROMPT.md`](../TMS_PROMPT.md).

---

## 1. Phạm vi, vai trò, ma trận phân quyền

### 1.1 Phạm vi
App lái xe là **một phần của web hiện có** (`/lai-xe`), cài lên điện thoại như app (PWA — đã có manifest + service worker từ v0.19). Giao diện riêng: chữ to, nút to, mỗi màn hình một việc.

```
Thông báo "Lệnh mới" (GĐ3) ─► [1 Nhận / Từ chối] ─► [2 Kiểm tra xe] ─► [3 Bắt đầu: km đầu + ảnh]
     ─► [4 Đến điểm: check-in GPS] × n ─► (Chi phí + ảnh chứng từ, Sự cố — bất cứ lúc nào)
     ─► [5 Kết thúc: km cuối + ảnh] ─► [6 Khách xác nhận: ký trên máy / chụp phiếu giấy]
     Mất mạng: mọi bước lưu trong máy, có mạng tự gửi.
```

| Nhóm | Bảng / hàm |
|---|---|
| Lệnh của tôi | `tms_driver_my_orders(từ, đến)` — lịch trình (kể cả đoàn bảo mật, vì lái được gán), xe, lái phụ, **tên + SĐT trưởng đoàn** (ghi nhật ký 1 lần/lệnh), km đầu/cuối, tổng chi phí |
| Nhật ký chuyến | `trip_events`: nhận lệnh, từ chối, kiểm tra xe, bắt đầu, check-in điểm, bàn giao, kết thúc |
| Ảnh | `trip_photos` + bucket riêng tư `tms-trip-photos` (3MB, ảnh) — **chỉ chụp trong app**, SHA-256, giờ máy + giờ máy chủ, toạ độ |
| Số km | `odometer_readings` (GĐ2A) thêm `trip_point` đầu / cuối / bàn giao — ảnh đồng hồ **bắt buộc** |
| Chi phí | `trip_expenses` — ảnh chứng từ **bắt buộc**; GĐ5 đối soát |
| Sự cố | `trip_incidents` — Đội xe / BDSC xử lý |
| Xác nhận | `trip_confirmations` — ký trên app (hợp lệ ngay) / chụp phiếu giấy / KHKD bổ sung sau (chờ kiểm tra) |
| Thiếu xác nhận | `trip_orders.confirmation_status`, hạn bổ sung 48 giờ, **`payment_locked`** (GĐ5 không thanh toán / quyết toán chuyến bị khoá), job đêm chuyển "quá hạn" |

**Không thuộc GĐ4:** đối soát km–GPS–định mức, duyệt chi phí, tạm ứng, áp mức phạt (GĐ5).

### 1.2 Ma trận phân quyền
| Việc | Lái chính | Lái phụ | Đội xe | KHKD | BDSC | BGĐ | KTTC |
|---|---|---|---|---|---|---|---|
| Xem lệnh của mình + trưởng đoàn | ✓ | ✓ | – | – | – | – | – |
| Nhận / từ chối lệnh | ✓ (từ chối ⇒ lệnh về "Chờ gán") | ✓ (chỉ bỏ mình) | – | – | – | – | – |
| Kiểm tra xe | ✓ | ✓ | X | X | X | X | – |
| Bắt đầu / kết thúc chuyến | ✓ | – | X | X | – | X | X |
| Check-in điểm, chi phí, sự cố, ảnh | ✓ | ✓ | X | X | X (sự cố) | X | X |
| Ghi km bàn giao (đổi lái giữa chừng) | ✓ | ✓ | – | – | – | – | – |
| Khách ký / chụp phiếu | ✓ | ✓ | – | – | – | – | – |
| Bổ sung xác nhận sau | – | – | – | T | – | – | – |
| Kiểm tra phiếu giấy / bổ sung | – | – | – | **D** (không tự duyệt bản mình nhập) | – | **D** | – |
| Miễn xác nhận | – | – | – | – | – | **D** | – |
| Xử lý sự cố | – | – | S (đội thực hiện) | S | S | – | – |
| Xoá chi phí của mình (khi chưa đối soát) | ✓ | ✓ | – | – | – | – | – |

Lái xe **không ghi thẳng bảng nào** — mọi thao tác qua RPC kiểm tra "đúng lệnh mình được gán".

---

## 2. Business Rules

| Mã BR | Mô tả | Điều kiện | Hành động hệ thống | Mức |
|---|---|---|---|---|
| BR-G4-01 | Chỉ lệnh của mình | thao tác lệnh không được gán | từ chối | CHẶN |
| BR-G4-02 | Gửi lại không nhân đôi | cùng `client_uuid` | trả kết quả cũ (đồng bộ offline gửi lại an toàn) | GHI NHẬN |
| BR-G4-03 | Nhận lệnh | lái chính nhận | `da_gan → da_nhan` | GHI NHẬN |
| BR-G4-04 | Từ chối lệnh | phải có lý do; chỉ trước khi chạy | lái chính từ chối ⇒ huỷ gán, lệnh về "Chờ gán", báo Đội xe; lái phụ ⇒ chỉ bỏ mình | CHẶN thiếu lý do |
| BR-G4-05 | **Kiểm tra xe trước chuyến** | chưa kiểm tra mà bấm Bắt đầu (tham số `require_pre_trip_checklist`) | từ chối | CHẶN |
| BR-G4-06 | Hạng mục quan trọng lỗi | phanh / lốp / giấy tờ không đạt | gắn cờ, báo Đội xe + BDSC; vẫn cho chạy (Đội xe quyết đổi xe) | CẢNH BÁO |
| BR-G4-07 | **Ảnh đồng hồ km bắt buộc** | km đầu / cuối / bàn giao không kèm ảnh | từ chối | CHẶN |
| BR-G4-08 | Ảnh phải có thật | đường dẫn ảnh chưa có trên Storage / không thuộc lệnh | từ chối | CHẶN |
| BR-G4-09 | **Chỉ chụp trực tiếp** | app mở camera trong trang (getUserMedia), không có nút chọn ảnh thư viện | — | CHẶN (giao diện) |
| BR-G4-10 | Km không lùi | km cuối < km đầu / < lần ghi trước | trigger GĐ2A từ chối | CHẶN |
| BR-G4-11 | Km bất thường | tăng > 1.000 km/ngày | cờ (GĐ2A) | CẢNH BÁO |
| BR-G4-12 | **Ảnh trùng** | SHA-256 trùng ảnh của lệnh khác | cờ "Ảnh trùng với ảnh của lệnh …" | CẢNH BÁO |
| BR-G4-13 | **Giờ máy sai** | giờ máy > giờ máy chủ + 5 phút | cờ "Giờ máy nhanh hơn … phút" | CẢNH BÁO |
| BR-G4-14 | Ngoài khung giờ lệnh | thao tác trước bắt đầu − 3 giờ / sau kết thúc + 12 giờ | cờ | CẢNH BÁO |
| BR-G4-15 | **Check-in xa điểm** | cách toạ độ điểm dừng > 500 m (tham số) | cờ "Cách điểm dừng N m" | CẢNH BÁO |
| BR-G4-16 | Không có GPS | bắt đầu / check-in / kết thúc không có toạ độ | cờ "Không có toạ độ GPS" | CẢNH BÁO |
| BR-G4-17 | Chỉ lái chính bắt đầu / kết thúc | | từ chối người khác | CHẶN |
| BR-G4-18 | Điều chéo chưa duyệt | lái đang "chờ đội gốc duyệt" bấm Bắt đầu | từ chối | CHẶN |
| BR-G4-19 | **Chi phí phải có ảnh chứng từ** | | từ chối | CHẶN |
| BR-G4-20 | **Hoá đơn trùng** | cùng số hoá đơn + MST người bán đã khai | cờ "Số hoá đơn đã khai ở lệnh …" | CẢNH BÁO |
| BR-G4-21 | Chi phí chỉ khi chạy | lệnh chưa nhận / đã huỷ | từ chối | CHẶN |
| BR-G4-22 | Sửa / xoá chi phí | chỉ của mình, khi "chờ đối soát" | | CHẶN |
| BR-G4-23 | **Ký trên app** | phải có ảnh chữ ký + tên người ký | hợp lệ ngay ⇒ mở khoá thanh toán | CHẶN thiếu |
| BR-G4-24 | **Phiếu giấy** | ảnh phiếu bắt buộc | "chờ kiểm tra" — KHKD/BGĐ duyệt | GHI NHẬN |
| BR-G4-25 | Không tự duyệt | người duyệt = người nhập xác nhận | từ chối | CHẶN |
| BR-G4-26 | **Thiếu xác nhận — hạn bổ sung** | kết thúc chuyến | hạn = kết thúc + 48 giờ (tham số `confirm_grace_hours`) | GHI NHẬN |
| BR-G4-27 | **Quá hạn bổ sung** | quá hạn, vẫn chưa có / bị từ chối | job đêm ⇒ "quá hạn" | GHI NHẬN |
| BR-G4-28 | **Khoá thanh toán** | xác nhận ∈ {chưa có, chờ kiểm tra, chờ bổ sung, quá hạn} | `payment_locked = true` (cột sinh) — GĐ5 không quyết toán, áp mức phạt `missing_confirm_penalty` (tham số theo Quy chế chi tiêu nội bộ) | CHẶN (ở GĐ5) |
| BR-G4-29 | Miễn xác nhận | chuyến nội bộ, không có trưởng đoàn | BGĐ miễn, có lý do | GHI NHẬN |
| BR-G4-30 | Giờ kết thúc khách xác nhận | khách ghi giờ kết thúc / đồng ý ngoài giờ | lưu `confirmed_end_at`, `overtime_confirmed` — GĐ5 chỉ tính ngoài giờ khi có | GHI NHẬN |
| BR-G4-31 | Lộ danh tính | lái xem trưởng đoàn | chỉ tên + SĐT + chức danh trưởng đoàn; nhật ký 1 lần / lệnh | GHI NHẬN |

---

## 3. Data fields

### 3.1 `trip_orders` (thêm)
| Trường | Kiểu | Ghi chú |
|---|---|---|
| actual_start_at / actual_end_at | timestamptz | lúc lái bấm Bắt đầu / Kết thúc (không vượt giờ máy chủ) |
| confirmation_status | `order_confirmation_status` | chua_co / cho_kiem_tra / da_xac_nhan / cho_bo_sung / qua_han / mien |
| confirmation_due_at | timestamptz | kết thúc + 48 giờ |
| confirmation_note | text | lý do từ chối phiếu / miễn |
| payment_locked | bool **sinh tự động** | true khi chưa có xác nhận hợp lệ |

### 3.2 `trip_photos`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| kind | `trip_photo_kind` | ✓ | dong_ho_dau / dong_ho_cuoi / dong_ho_ban_giao / chung_tu / su_co / kiem_tra_xe / chu_ky / phieu_xac_nhan | dong_ho_dau |
| storage_path | text | ✓ | `<order_id>/<kind>/<client_uuid>.jpg`, file phải có thật | |
| sha256 | char(64) | ✓ | hex thường | |
| taken_at | timestamptz | ✓ | giờ máy lúc bấm chụp | |
| received_at | timestamptz | tự | giờ máy chủ nhận | |
| lat / lng | numeric(9,6) | | | 21.0285 / 105.8542 |
| client_uuid | uuid | ✓ | unique | |
| flag | text | tự | ảnh trùng / giờ máy / ngoài khung giờ | |

### 3.3 `trip_events`
| Trường | Kiểu | Ghi chú |
|---|---|---|
| event_type | `trip_event_type` | nhan_lenh / tu_choi / kiem_tra_xe / bat_dau / check_in / ban_giao / ket_thuc / ghi_chu |
| stop_id | uuid | check-in |
| occurred_at / received_at | timestamptz | giờ máy / giờ máy chủ |
| lat, lng, accuracy_m, distance_m | numeric | distance tính bằng haversine khi điểm có toạ độ |
| device_id | text | mã thiết bị (dùng lại cách điểm danh 033) |
| data | jsonb | kiểm tra xe: `{items:[{code,ok,note}], photo_ids}`; km; lý do từ chối |
| client_uuid | uuid unique | |
| flag | text | |

### 3.4 `trip_expenses`
| Trường | Kiểu | Bắt buộc | Ràng buộc | Ví dụ |
|---|---|---|---|---|
| expense_type | `expense_type` | ✓ | xang_dau / sac_dien / cau_duong / gui_xe / luu_tru / an_uong / rua_xe / sua_chua_nho / khac | xang_dau |
| amount | numeric(18,0) | ✓ | > 0 | 1.200.000 |
| quantity / unit | numeric / varchar | xăng dầu nên có | > 0 | 50 / lít |
| vendor_name, seller_tax_code, invoice_no, invoice_date | | | | Petrolimex 12, 0100107370, 0001234 |
| paid_by | varchar | ✓ | tien_mat / chuyen_khoan / the_cong_ty / etc | tien_mat |
| photo_ids | uuid[] | ✓ ≥ 1 | ảnh thuộc lệnh | |
| occurred_at, client_uuid, status, flag | | | status: cho_doi_soat / hop_le / loai (GĐ5) | |

### 3.5 `trip_incidents`
incident_type (hong_xe / tai_nan / va_cham / khach_tre / tac_duong / khac) ✓, description ✓, need_support, photo_ids, occurred_at, lat/lng, client_uuid, status (mo / dang_xu_ly / da_xu_ly), handled_by/at/note.

### 3.6 `trip_confirmations`
| Trường | Kiểu | Bắt buộc | Ghi chú |
|---|---|---|---|
| method | `confirmation_method` | ✓ | ky_app / phieu_giay / xac_nhan_sau |
| signer_name, signer_title | varchar | ký app ✓ tên | gợi ý sẵn tên trưởng đoàn |
| signature_photo_id | uuid | ký app ✓ | ảnh PNG từ ô ký (kind chu_ky) |
| paper_photo_id | uuid | phiếu / bổ sung ✓ | |
| confirmed_end_at | timestamptz | | giờ kết thúc khách xác nhận |
| overtime_confirmed | bool | | khách đồng ý ngoài giờ |
| rating 1–5, comment | | | đánh giá phục vụ |
| review_status | `confirmation_review` | ✓ | hop_le / cho_kiem_tra / bi_tu_choi |

### 3.7 Tham số mới
| key | Mặc định |
|---|---|
| pre_trip_checklist | 8 hạng mục [GIẢ ĐỊNH]: phanh*, lốp*, đèn-còi-gạt mưa, điều hoà, nhiên liệu, vệ sinh, giấy tờ*, dụng cụ (* = quan trọng) |
| require_pre_trip_checklist | true |
| checkin_max_distance_m | 500 |
| device_clock_tolerance_min | 5 |
| confirm_grace_hours | 48 |
| missing_confirm_penalty | `{"type":"percent","value":0}` [GIẢ ĐỊNH] — GĐ5 áp theo Quy chế chi tiêu nội bộ |

---

## 4. SQL DDL, trạng thái, kiến trúc app

### 4.1 DDL
[`GD4_ddl_047.sql`](GD4_ddl_047.sql): 9 ENUM, 5 bảng, 5 cột trên `trip_orders`, 1 cột trên `odometer_readings`, 6 tham số, 1 bucket, 19 hàm. Điểm chính:
- **Idempotent**: mọi RPC ghi của lái nhận `client_uuid`; gửi lại trả kết quả cũ ⇒ hàng đợi offline gửi lại thoải mái.
- **Không tin máy lái**: giờ máy chủ `received_at` lưu song song giờ máy; ảnh phải có trên Storage; đường dẫn phải thuộc lệnh; km qua trigger chống lùi của GĐ2A.
- **`payment_locked` là cột sinh** — không ai sửa tay được.
- Không đổi enum trạng thái lệnh: thiếu xác nhận theo dõi bằng cột riêng (lệnh vẫn "Hoàn thành").

### 4.2 Sơ đồ trạng thái lệnh (phần GĐ4)
```mermaid
stateDiagram-v2
  direction LR
  da_gan --> da_nhan: Lái chính "Nhận lệnh"
  da_gan --> cho_gan: Lái chính "Từ chối" (lý do)
  da_nhan --> cho_gan: Lái chính "Từ chối" (lý do)
  da_gan --> dang_chay: "Bắt đầu" (đã kiểm tra xe + km đầu + ảnh) — tự coi như đã nhận
  da_nhan --> dang_chay: "Bắt đầu"
  dang_chay --> hoan_thanh: "Kết thúc" (km cuối + ảnh)
```

### 4.3 Sơ đồ xác nhận của khách
```mermaid
stateDiagram-v2
  direction LR
  [*] --> chua_co: lệnh tạo
  chua_co --> da_xac_nhan: khách ký trên app
  chua_co --> cho_kiem_tra: chụp phiếu giấy / KHKD bổ sung
  cho_kiem_tra --> da_xac_nhan: KHKD/BGĐ duyệt (không tự duyệt)
  cho_kiem_tra --> cho_bo_sung: không chấp nhận (lý do)
  cho_bo_sung --> cho_kiem_tra: bổ sung lại
  cho_bo_sung --> da_xac_nhan: khách ký trên app
  chua_co --> qua_han: job đêm — quá 48 giờ sau kết thúc
  cho_bo_sung --> qua_han: job đêm
  qua_han --> cho_kiem_tra: KHKD bổ sung muộn
  chua_co --> mien: BGĐ miễn (lý do)
  qua_han --> mien: BGĐ miễn
  note right of chua_co: payment_locked = true ở chua_co, cho_kiem_tra, cho_bo_sung, qua_han
```

### 4.4 Ai được chuyển gì
| Chuyển | Ai | Hàm |
|---|---|---|
| Nhận / từ chối | Lái (chính đổi trạng thái lệnh) | `tms_driver_respond` |
| Kiểm tra xe | Lái | `tms_driver_checklist` |
| Bắt đầu / kết thúc | Lái chính | `tms_driver_start` / `tms_driver_end` |
| Check-in / bàn giao km | Lái | `tms_driver_checkin` / `tms_driver_handover_km` |
| Chi phí / xoá chi phí / sự cố | Lái | `tms_driver_expense` / `_expense_delete` / `tms_driver_incident` |
| Xác nhận (ký / phiếu) | Lái (khách ký trên máy lái) | `tms_confirm_trip` |
| Bổ sung xác nhận sau | KHKD | `tms_confirm_trip(method = xac_nhan_sau)` |
| Duyệt phiếu / bổ sung | KHKD, BGĐ (khác người nhập) | `tms_confirmation_review` |
| Miễn | BGĐ | `tms_confirmation_waive` |
| Xử lý sự cố | Đội xe thực hiện, BDSC, KHKD | `tms_incident_handle` |
| Quá hạn | hệ thống | `tms_daily_job` |

### 4.5 Kiến trúc app lái xe (ca làm)
| Hạng mục | Cách làm (không thêm thư viện) |
|---|---|
| Vào app | `/lai-xe` trong web hiện có; đăng nhập như cũ; nếu tài khoản có hồ sơ lái xe thì trang chủ gợi ý "Mở app lái xe" + hướng dẫn "Thêm vào màn hình chính" |
| Giao diện | layout riêng không sidebar; chữ ≥ 18px, nút cao ≥ 56px, tối đa 1 việc/màn hình, màu trạng thái rõ; nút lớn "Gọi trưởng đoàn" / "Gọi Đội xe" |
| Camera | **getUserMedia** (camera sau) ⇒ khung chụp toàn màn hình ⇒ canvas ⇒ JPEG ~200KB; **không có ô chọn file** ⇒ không lấy được ảnh thư viện. Hosting phải đổi header `Permissions-Policy: camera=(self)` (file `public/.htaccess`) |
| Chữ ký | canvas cảm ứng ⇒ PNG ⇒ ảnh `chu_ky` |
| GPS | `navigator.geolocation.getCurrentPosition` độ chính xác cao (như điểm danh 030/033), timeout 20s — không có thì vẫn cho làm, gắn cờ |
| Offline | **IndexedDB** 2 kho: `orders` (lệnh của tôi, để xem khi mất mạng) và `queue` (thao tác chờ gửi: loại, payload, ảnh dạng Blob, `client_uuid`, giờ máy). Gửi lần lượt: tải ảnh lên Storage ⇒ `tms_driver_photo` ⇒ RPC nghiệp vụ. Tự gửi khi: mở app, sự kiện `online`, mỗi 60 giây khi app mở. iPhone không chạy ngầm ⇒ thanh trên cùng luôn hiện **"Còn N mục chưa gửi"** + nút "Gửi ngay" |
| Mở app khi mất mạng | service worker hiện có (network-first, lưu dần) giữ được trang `/lai-xe` sau lần mở có mạng đầu tiên; ca làm thêm: khi vào `/lai-xe` tự tải trước các phần của app lái xe để chắc chắn có trong cache |
| Thông báo | push GĐ3 (`tms_assignment`) mở thẳng `/lai-xe`; thêm sự kiện `send-push`: `tms_driver_reject` (lái từ chối ⇒ Đội xe), `tms_incident` (sự cố ⇒ Đội xe + BDSC), `tms_checklist_fail` (hạng mục quan trọng lỗi ⇒ Đội xe + BDSC) |
| Cán bộ | trang Điều xe thêm khối **"Sự cố đang mở"**, **"Chờ kiểm tra xác nhận"**, **"Thiếu xác nhận"**; chi tiết lệnh thêm tab **Nhật ký chuyến** (sự kiện + ảnh + chi phí + cờ) |

### 4.6 Kết quả chạy thử (BEGIN … ROLLBACK, DB thật, 2026-10-25)
| # | Kiểm tra | Kết quả |
|---|---|---|
| 1 | Lái thấy 2 lệnh, tên trưởng đoàn, lịch trình **đoàn bảo mật** của mình | ✓ |
| 1b–1c | Gọi 2 lần ⇒ nhật ký xem trưởng đoàn chỉ 2 dòng (1/lệnh) | ✓ |
| 2 | Nhận lệnh gửi lặp cùng `client_uuid` ⇒ 1 sự kiện, `da_nhan` | ✓ |
| 3 | Bắt đầu khi chưa kiểm tra xe | ✓ chặn |
| 4 | Kiểm tra xe lỗi phanh ⇒ cờ "Lỗi hạng mục quan trọng: Phanh" | ✓ |
| 5–6 | Bắt đầu không ảnh đồng hồ; ghi ảnh chưa tải lên | ✓ chặn |
| 7 | Bắt đầu ⇒ `dang_chay`, km đầu 50.000 nguồn `lai_xe` | ✓ |
| 8 | Check-in cách 1.112 m ⇒ cờ; giờ máy nhanh 30 phút ⇒ cờ | ✓ |
| 9 | Chi phí không ảnh | ✓ chặn |
| 10 | 2 chi phí cùng số hoá đơn + MST ⇒ lần 2 có cờ | ✓ |
| 11 | Báo sự cố hỏng xe | ✓ |
| 12 | Kết thúc km 49.000 < 50.000 | ✓ chặn |
| 13 | Kết thúc ⇒ hoàn thành, xác nhận "chưa có", **khoá thanh toán**, hạn 48 giờ | ✓ |
| 14–15 | Chụp phiếu giấy ⇒ "chờ kiểm tra" (vẫn khoá); KHKD duyệt ⇒ "đã xác nhận", mở khoá | ✓ |
| 16 | Ảnh trùng SHA với lệnh khác ⇒ cờ | ✓ |
| 17 | Xử lý sự cố | ✓ |
| 18–19 | Từ chối không lý do ⇒ chặn; có lý do ⇒ lệnh "Chờ gán", không còn gán | ✓ |
| 20 | Lái thấy chi phí / ảnh / sự kiện của mình | ✓ |
| 21–23 | Người không được gán: thấy 0, check-in bị chặn "Bạn không được gán lệnh này", ghi thẳng bảng chi phí bị chặn | ✓ |
| 24 | Job đêm ⇒ lệnh quá hạn bổ sung thành "quá hạn", vẫn khoá | ✓ |
| 25–26 | anon đọc ảnh / gọi RPC lái xe | ✓ permission denied |

---

## 5. Luồng chính và ngoại lệ

### 5.1 Luồng chính (lái xe)
1. Nhận push "Lệnh mới LDX-… · 26/10 08:00 · xe 29A-123.45" → mở app → **Nhận lệnh**.
2. Sáng hôm chạy: **Kiểm tra xe** (8 ô Đạt / Không đạt, chụp ảnh nếu không đạt).
3. **Bắt đầu**: chụp đồng hồ → app đọc gợi ý số km lần trước → lái gõ số km → Lưu.
4. Mỗi điểm: **Đã đến** (lấy GPS).
5. Phát sinh: **Chi phí** (loại, số tiền, chụp chứng từ) / **Sự cố**.
6. Cuối chuyến: **Kết thúc** (chụp đồng hồ, gõ km) → **Khách xác nhận**: đưa máy cho trưởng đoàn ký (tên gợi ý sẵn, giờ kết thúc, đồng ý ngoài giờ, đánh giá) — hoặc chụp phiếu giấy nếu khách không ký trên máy.

### 5.2 Luồng ngoại lệ
| # | Tình huống | Xử lý |
|---|---|---|
| E1 | **Mất sóng cả chuyến** (đi tỉnh) | Mọi bước lưu IndexedDB với giờ máy + `client_uuid`; về vùng có sóng / mở app ⇒ tự gửi theo thứ tự; giờ máy chủ ghi lúc nhận; gửi lặp không nhân đôi |
| E2 | **Khách không chịu ký trên máy / về gấp** | Chụp phiếu giấy (mẫu phiếu in sẵn) ⇒ chờ KHKD kiểm tra; hoặc KHKD xin xác nhận qua email/công văn ⇒ "Bổ sung xác nhận" trong 48 giờ; quá hạn ⇒ khoá thanh toán + áp phạt theo quy chế (GĐ5); BGĐ có thể miễn |
| E3 | **Hỏng xe giữa đường** | Lái báo sự cố "Hỏng xe — cần hỗ trợ" kèm ảnh, GPS ⇒ push Đội xe + BDSC ⇒ Đội xe đổi xe (GĐ3) ⇒ lái mới nhận lệnh, ghi km bàn giao |
| E4 | **Đổi lái giữa chừng** | Lái cũ ghi "km bàn giao" + ảnh; lái mới ghi km bàn giao khi nhận xe; lái mới (lái chính) bấm Kết thúc |
| E5 | **Điện thoại hết pin / hỏng** | Đăng nhập máy khác: thao tác đã gửi vẫn còn; chưa gửi thì mất ⇒ Đội xe ghi chú; km cuối Đội xe/BDSC nhập tay ở Kỹ thuật xe (nguồn `nhap_tay`) |
| E6 | **Từ chối lệnh** (ốm, việc nhà) | Bắt buộc lý do ⇒ lệnh về "Chờ gán" ⇒ push Đội xe ⇒ gán lái khác |
| E7 | **Không bật GPS / từ chối quyền vị trí** | Vẫn cho thao tác, gắn cờ "Không có toạ độ GPS" ⇒ GĐ5 đối soát kỹ hơn |
| E8 | **Chỉnh giờ máy** để khai giờ ngoài | Giờ máy chủ lưu song song; giờ máy nhanh > 5' ⇒ cờ; GĐ5 chỉ tính ngoài giờ theo giờ khách xác nhận |
| E9 | **Chụp lại chứng từ cũ** | SHA trùng ⇒ cờ; số hoá đơn + MST trùng ⇒ cờ (chụp lại ra SHA khác nhưng số hoá đơn vẫn trùng) |
| E10 | **Kiểm tra xe phát hiện phanh kém** | Cờ + push Đội xe + BDSC ⇒ Đội xe quyết đổi xe (GĐ3) hoặc cho chạy (ghi chú); BDSC đổi trạng thái kỹ thuật (GĐ2A) |

---

## 6. Kiểm soát rủi ro

| Rủi ro | Cách gian lận/sai sót | Cách phát hiện | Cách chặn | Báo cáo/cảnh báo |
|---|---|---|---|---|
| Khai khống km | Gõ km cao hơn đồng hồ | Ảnh đồng hồ bắt buộc (KHKD xem ảnh khi đối soát); GĐ5 so GPS + định mức tuyến | Km không lùi; bất thường > 1.000 km/ngày | Danh sách cờ km |
| Ảnh đồng hồ cũ / ảnh xe khác | Chụp lại ảnh cũ trong thư viện | Chỉ camera trong app; SHA trùng; giờ chụp + GPS | Không có ô chọn ảnh | Cờ ảnh trùng |
| Chứng từ khống / dùng lại | Một hoá đơn khai nhiều chuyến | SHA + số hoá đơn + MST | Ảnh bắt buộc | Cờ hoá đơn trùng — GĐ5 loại |
| Chỉnh giờ máy | Khai giờ ngoài, check-in giả | Giờ máy chủ, cờ lệch giờ | — | Danh sách cờ thời gian |
| Check-in không đến nơi | Bấm "Đã đến" từ xa | Khoảng cách GPS > 500 m | — | Cờ khoảng cách |
| Giả chữ ký khách | Lái tự ký | Ảnh chữ ký + tên + GPS + giờ; KHKD gọi xác minh ngẫu nhiên; đánh giá của khách | — | Báo cáo chuyến ký trên app vs phiếu giấy theo lái |
| Không có xác nhận | Bỏ qua bước ký | `payment_locked`, hạn 48 giờ | Khoá thanh toán | Danh sách thiếu / quá hạn xác nhận |
| Tự duyệt phiếu | KHKD nhập và tự duyệt | `created_by` | CHẶN | — |
| Lái xem lệnh người khác | Đổi mã lệnh trong yêu cầu | RLS + RPC kiểm tra tổ lái | CHẶN | — |
| Lộ danh tính đoàn | Lái chụp màn hình danh sách đoàn | Lái chỉ thấy trưởng đoàn | — | Nhật ký xem trưởng đoàn |

---

## 7. Wireframe (mobile — lái xe)

### 7.1 Danh sách lệnh
```
┌──────────────────────────────────┐
│ ☰ LỆNH CỦA TÔI     ⟳ Còn 2 mục ⬆ │  ← thanh vàng khi còn mục chưa gửi
├──────────────────────────────────┤
│ HÔM NAY                          │
│ ┌──────────────────────────────┐ │
│ │ 08:00 – 17:00   ● ĐANG CHẠY  │ │
│ │ LDX-00042 · 29A-123.45       │ │
│ │ Đón đoàn ĐSQ 🔒  · 20 khách  │ │
│ │ ▶ Tiếp: Đến Bộ Ngoại giao    │ │
│ └──────────────────────────────┘ │
│ NGÀY MAI                         │
│ ┌──────────────────────────────┐ │
│ │ 07:30 – 12:00   ○ LỆNH MỚI   │ │
│ │ LDX-00051 · 29A-123.45       │ │
│ │ [ NHẬN LỆNH ]  [ Từ chối ]   │ │
│ └──────────────────────────────┘ │
└──────────────────────────────────┘
```

### 7.2 Chi tiết lệnh — một nút lớn cho bước tiếp theo
```
┌──────────────────────────────────┐
│ ← LDX-00042         ● ĐANG CHẠY  │
│ 29A-123.45 · 29 chỗ · 20 khách   │
│ Trưởng đoàn: Mr. Tanaka          │
│ [ 📞 Gọi trưởng đoàn ] [📞 Đội xe]│
├──────────────────────────────────┤
│ ✓ 1. Sân bay Nội Bài T2   08:00  │
│ ▶ 2. KS Daewoo            10:00  │
│   3. Bộ Ngoại giao        11:30  │
├──────────────────────────────────┤
│ ┌──────────────────────────────┐ │
│ │   📍 ĐÃ ĐẾN KS DAEWOO        │ │  ← nút 56px+
│ └──────────────────────────────┘ │
│ [ 💰 Chi phí ]  [ ⚠ Sự cố ]      │
│ [ 🏁 Kết thúc chuyến ]           │
└──────────────────────────────────┘
```

### 7.3 Kiểm tra xe
```
│ KIỂM TRA XE TRƯỚC CHUYẾN         │
│ Phanh ⭐            [Đạt] [Không]│
│ Lốp ⭐              [Đạt] [Không]│
│ Đèn, còi, gạt mưa   [Đạt] [Không]│
│ …                                │
│ (Không đạt ⇒ ô ghi chú + 📷)     │
│ [        HOÀN TẤT KIỂM TRA     ] │
```

### 7.4 Chụp đồng hồ km (camera trong app)
```
┌──────────────────────────────────┐
│ ╔══════════════════════════════╗ │
│ ║   (hình camera sau trực tiếp)║ │
│ ║        [ khung đồng hồ ]     ║ │
│ ╚══════════════════════════════╝ │
│          ( ◉ CHỤP )              │
├──────────────────────────────────┤
│ Số km trên đồng hồ               │
│ [   52 340   ]  (lần trước 52 210)│
│ [            LƯU               ] │
└──────────────────────────────────┘
```

### 7.5 Chi phí
```
│ CHI PHÍ PHÁT SINH                │
│ [⛽ Xăng dầu][🛣 Cầu đường][🅿 Gửi xe]│
│ [🏨 Lưu trú][🍜 Ăn uống][… Khác] │
│ Số tiền  [ 1 200 000 ] đ         │
│ Số lít   [ 50 ]                  │
│ 📷 Chụp hoá đơn (bắt buộc)  ✓ 1  │
│ Số HĐ [0001234] (không bắt buộc) │
│ [            LƯU               ] │
```

### 7.6 Khách xác nhận
```
│ KHÁCH XÁC NHẬN HOÀN THÀNH        │
│ Người ký  [Mr. Tanaka        ]   │
│ Chức danh [Đại sứ            ]   │
│ Giờ kết thúc [17:40]             │
│ ☑ Đồng ý phục vụ ngoài giờ       │
│ Đánh giá ★★★★★                   │
│ ┌──────────────────────────────┐ │
│ │      (ô ký bằng ngón tay)    │ │
│ └──────────────────────────────┘ │
│ [Ký lại]   [ XÁC NHẬN ]          │
│ Khách không ký được? [📷 Chụp phiếu giấy] │
```

### 7.7 Cán bộ (web — bổ sung trang Điều xe)
```
│ ⚠ Sự cố đang mở (1)   🧾 Chờ kiểm tra xác nhận (2)   ⏰ Thiếu xác nhận (3) │
│ LDX-00042 · 29A-123.45 · Hỏng xe — Điều hoà yếu · 10:15 · 📍  [Xử lý]     │
│ LDX-00039 · Phiếu giấy · Lê Văn C · 📷 [Xem] [Chấp nhận] [Không chấp nhận]│
│ LDX-00031 · Kết thúc 23/10 18:00 · hạn 25/10 18:00 · [Bổ sung] [Miễn (BGĐ)]│
│ Chi tiết lệnh › tab Nhật ký chuyến: thời gian · sự kiện · GPS · ảnh · cờ   │
```

---

## 8. API chính

| Method | Path | Request | Response |
|---|---|---|---|
| POST | `/rest/v1/rpc/tms_driver_my_orders` | `{p_from, p_to}` | `[{id, code, status, planned_*, plate_number, stops[], head{name,phone,title}, checklist_done, km_start, km_end, expense_total, confirmation_status, …}]` |
| PUT | Storage `tms-trip-photos/<order>/<kind>/<client_uuid>.jpg` | JPEG ≤ 3MB | |
| POST | `/rest/v1/rpc/tms_driver_photo` | `{p_order, p_kind, p_path, p_sha256, p_taken_at, p_lat, p_lng, p_client_uuid}` | photo id |
| POST | `/rest/v1/rpc/tms_driver_respond` | `{p_order, p_accept, p_reason, p_at, p_device, p_client_uuid}` | |
| POST | `/rest/v1/rpc/tms_driver_checklist` | `{p_order, p_items, p_photo_ids, p_at, p_lat, p_lng, p_device, p_client_uuid}` | event id |
| POST | `/rest/v1/rpc/tms_driver_start` · `tms_driver_end` | `{p_order, p_km, p_photo, p_at, p_lat, p_lng, p_acc, p_device, p_client_uuid}` | |
| POST | `/rest/v1/rpc/tms_driver_checkin` | `{p_order, p_stop, p_at, p_lat, p_lng, p_acc, p_device, p_client_uuid}` | event id |
| POST | `/rest/v1/rpc/tms_driver_handover_km` | `{p_order, p_km, p_photo, p_at, …}` | |
| POST | `/rest/v1/rpc/tms_driver_expense` | `{p_order, p_type, p_amount, p_quantity, p_unit, p_vendor, p_tax_code, p_invoice_no, p_invoice_date, p_paid_by, p_photo_ids, p_note, p_at, p_client_uuid}` | id |
| POST | `/rest/v1/rpc/tms_driver_expense_delete` | `{p_id}` | |
| POST | `/rest/v1/rpc/tms_driver_incident` | `{p_order, p_type, p_description, p_need_support, p_photo_ids, p_at, p_lat, p_lng, p_client_uuid}` | id |
| POST | `/rest/v1/rpc/tms_confirm_trip` | `{p_order, p_method, p_signer_name, p_signer_title, p_signature_photo, p_paper_photo, p_confirmed_end_at, p_overtime, p_rating, p_comment, p_at, p_lat, p_lng, p_client_uuid}` | id |
| POST | `/rest/v1/rpc/tms_confirmation_review` · `tms_confirmation_waive` · `tms_incident_handle` | | |
| GET | `/rest/v1/trip_events?order_id=eq.…` · `trip_photos` · `trip_expenses` · `trip_incidents` · `trip_confirmations` | | cán bộ / lái của lệnh |
| POST | Edge `send-push` | `{event: 'tms_driver_reject' \| 'tms_incident' \| 'tms_checklist_fail', id}` | push Đội xe / BDSC |

---

## 9. User story & tiêu chí nghiệm thu

**US-G4-01 – Nhận lệnh (lái)**
- Given push "Lệnh mới LDX-00051" When lái mở app và bấm "Nhận lệnh" Then lệnh "Lái đã nhận"; Đội xe thấy trên lịch.
- When bấm "Từ chối" không nhập lý do Then báo "Phải nhập lý do"; có lý do ⇒ lệnh về "Chờ gán", Đội xe nhận push.

**US-G4-02 – Bắt đầu chuyến**
- Given chưa kiểm tra xe When bấm "Bắt đầu" Then báo "Chưa kiểm tra xe trước chuyến".
- Given đã kiểm tra When chụp đồng hồ và nhập 52.340 Then chuyến "Đang chạy"; nếu nhập nhỏ hơn lần trước ⇒ báo số km lần trước.
- Màn hình chụp **không có** lựa chọn lấy ảnh từ thư viện.

**US-G4-03 – Mất sóng**
- Given máy mất mạng When lái check-in 2 điểm, khai 1 chi phí Then thanh trên cùng "Còn 3 mục chưa gửi"; có mạng ⇒ tự gửi, thanh biến mất; dữ liệu trên server có giờ máy và giờ nhận; không bị nhân đôi khi gửi lại.

**US-G4-04 – Chi phí**
- When khai chi phí không chụp hoá đơn Then không lưu được.
- Given hoá đơn 0001234 MST 0100107370 đã khai ở chuyến trước When khai lại Then lưu được nhưng có cờ "Số hoá đơn đã khai ở lệnh …" (KHKD/KTTC thấy).

**US-G4-05 – Khách xác nhận**
- When trưởng đoàn ký trên máy (tên gợi ý sẵn) Then lệnh "Đã xác nhận", hết khoá thanh toán.
- When chỉ chụp phiếu giấy Then "Chờ kiểm tra"; KHKD (khác người nhập) chấp nhận ⇒ "Đã xác nhận".
- Given kết thúc 23/10 18:00 không có xác nhận When qua 25/10 18:00 Then "Quá hạn", vẫn khoá thanh toán; BGĐ có thể miễn kèm lý do.

**US-G4-06 – Sự cố**
- When lái báo "Hỏng xe — cần hỗ trợ" kèm ảnh Then Đội xe + BDSC nhận push, thấy vị trí trên trang Điều xe; Đội xe đổi xe (GĐ3).

**US-G4-07 – Bảo mật**
- Given lái A không được gán lệnh X When gọi check-in lệnh X Then "Bạn không được gán lệnh này".
- Lái chỉ thấy trưởng đoàn, không thấy cả danh sách đoàn; mỗi lệnh ghi 1 dòng nhật ký.

---

## 10. Câu hỏi mở cần V75 xác nhận

1. **Danh mục kiểm tra xe**: 8 hạng mục [GIẢ ĐỊNH] đã đủ / cần thêm (VD dây an toàn, búa thoát hiểm, wifi xe)? Hạng mục nào lỗi thì **cấm chạy** (hiện chỉ cảnh báo)?
2. **Hạn bổ sung xác nhận** 48 giờ có phù hợp? **Mức phạt** chuyến thiếu xác nhận (theo Quy chế chi tiêu nội bộ): trừ % lương chuyến, số tiền cố định, hay chỉ khoá thanh toán?
3. **Phiếu xác nhận giấy**: V75 có mẫu phiếu in sẵn không (để in kèm mã lệnh / mã QR)?
4. **Chuyến nhiệm vụ nội bộ** (đưa lãnh đạo Bộ…) có cần trưởng đoàn ký không, hay BGĐ miễn mặc định cho loại này?
5. **Đánh giá của khách** (sao, góp ý) có cần không, ai xem?
6. **Khoảng cách check-in** 500 m có hợp lý (sân bay, khu ngoại giao đoàn rộng)?
7. **Điện thoại lái xe**: lái dùng máy cá nhân (Android/iPhone?) hay V75 cấp máy? Máy cũ có Android ≥ 9 / iOS ≥ 15 không (cần cho camera trong trang)?
8. **Chi phí lái ứng tiền mặt**: loại chi phí nào lái được tự chi (xăng, cầu đường, gửi xe, lưu trú…)? Có hạn mức mỗi khoản không (GĐ5 sẽ dùng)?
9. **Lái phụ** có được khai chi phí / chụp xác nhận không (hiện: có)?
10. **Gọi điện**: có muốn nút "Gọi trưởng đoàn" trên app không (lộ SĐT khách cho lái), hay chỉ "Gọi Đội xe"?
