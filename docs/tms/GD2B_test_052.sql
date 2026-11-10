-- ===================== FIXTURE (postgres) =====================
create temp table _r (n int, name text, expect text, got text, detail text);
create temp table _ids (k text primary key, id uuid);
grant all on _r, _ids to public;

insert into tms_user_roles (user_id, role, department_id) values
  ('{A}', 'bdsc', null), ('{H}', 'bdsc', null), ('{D}', 'doi_xe', '{ND}'), ('{G}', 'bgd', null);
insert into vehicles (code, plate_number, vehicle_type_id, ownership, team_department_id, fuel_type, tank_capacity_l)
values ('XE-T01', '29A-991.11', '{VT16}', 'v75', '{ND}', 'xang', 80),
       ('XE-T02', '29A-991.22', '{VT16}', 'v75', (select id from departments where code = 'DX_NGOQUYEN'), 'xang', 80);
insert into _ids select 'v1', id from vehicles where code = 'XE-T01';
insert into _ids select 'v2', id from vehicles where code = 'XE-T02';
insert into vendors (code, name, kinds) values ('GR-T1', 'Gara thử 1', '{gara}'), ('GR-T2', 'Gara thử 2', '{gara}'),
                                            ('NCC-T1', 'NCC phụ tùng thử', '{phu_tung}');
insert into _ids select 'g1', id from vendors where code = 'GR-T1';
insert into _ids select 'g2', id from vendors where code = 'GR-T2';
insert into _ids select 'ncc', id from vendors where code = 'NCC-T1';
insert into odometer_readings (vehicle_id, reading_km, read_at, source, note)
values ((select id from _ids where k = 'v1'), 100000, now() - interval '30 days', 'nhap_tay', 'test');

-- 1. anon đọc phiếu
do $t$ begin perform set_config('role','anon',true);
  perform count(*) from repair_orders;
  insert into _r values (1,'anon đọc repair_orders','block','ok',null);
exception when others then insert into _r values (1,'anon đọc repair_orders','block','block',sqlerrm); end $t$;
reset role;

-- 2. user không vai trò lập phiếu
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{N}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_create((select id from _ids where k='v1'),'sua_chua','doi_xe',null,null,'thuong','Phanh kêu to',true);
  insert into _r values (2,'user không vai trò lập phiếu','block','ok',null);
exception when others then insert into _r values (2,'user không vai trò lập phiếu','block','block',sqlerrm); end $t$;
reset role;

-- 3. Đội xe lập phiếu xe đội khác
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_create((select id from _ids where k='v2'),'sua_chua','doi_xe',null,null,'thuong','Phanh kêu to',true);
  insert into _r values (3,'Đội xe lập phiếu xe đội khác','block','ok',null);
exception when others then insert into _r values (3,'Đội xe lập phiếu xe đội khác','block','block',sqlerrm); end $t$;
reset role;

-- 4. Đội xe lập phiếu 1 xe đội mình
do $t$ declare r jsonb; begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  r := tms_repair_create((select id from _ids where k='v1'),'sua_chua','doi_xe',null,null,'thuong','Phanh kêu to, lệch lái',true);
  insert into _ids values ('o1', (r->>'id')::uuid);
  insert into _r values (4,'Đội xe lập phiếu 1 → '||(r->>'code'),'ok','ok',r::text);
exception when others then insert into _r values (4,'Đội xe lập phiếu 1','ok','block',sqlerrm); end $t$;
reset role;

-- 5. Sửa thẳng trạng thái phiếu
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  update repair_orders set status = 'hoan_thanh' where id = (select id from _ids where k='o1');
  insert into _r values (5,'BDSC UPDATE thẳng status','block','ok',null);
exception when others then insert into _r values (5,'BDSC UPDATE thẳng status','block','block',sqlerrm); end $t$;
reset role;

-- 6. Tiếp nhận km lùi
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_receive((select id from _ids where k='o1'), 99000, 'Má phanh mòn', true);
  insert into _r values (6,'Tiếp nhận km 99.000 (lùi)','block','ok',null);
exception when others then insert into _r values (6,'Tiếp nhận km 99.000 (lùi)','block','block',sqlerrm); end $t$;
reset role;

-- 7. Tiếp nhận đúng ⇒ xe sửa chữa, chặn gán
do $t$ declare r jsonb; c record; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  r := tms_repair_receive((select id from _ids where k='o1'), 100000, 'Má phanh trước mòn', true);
  select * into c from tms_vehicle_can_assign((select id from _ids where k='v1'), now() + interval '1 day', now() + interval '2 days');
  insert into _r values (7,'Tiếp nhận ⇒ tech_status + chặn gán','ok',
    case when (select tech_status from vehicles where id=(select id from _ids where k='v1')) = 'sua_chua' and array_to_string(c.blocks,'|') like '%sửa chữa%' then 'ok' else 'sai' end,
    array_to_string(c.blocks,' | '));
exception when others then insert into _r values (7,'Tiếp nhận','ok','block',sqlerrm); end $t$;
reset role;

-- 8. Báo giá Trạm Q1: má phanh từ kho + nhân công
do $t$ declare q uuid; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_quotes (order_id, code, place) values ((select id from _ids where k='o1'), 'x', 'tram') returning id into q;
  insert into _ids values ('q1', q);
  insert into repair_quote_items (quote_id, line_no, item_type, part_id, description, unit, qty, unit_price, from_stock)
  values (q, 1, 'phu_tung', (select id from parts where code='PT-MAPHANH-T'), 'Má phanh trước', 'bộ', 1, 800000, true)
  returning id into q; insert into _ids values ('i1', q);
  insert into repair_quote_items (quote_id, line_no, item_type, description, unit, qty, unit_price)
  values ((select id from _ids where k='q1'), 2, 'nhan_cong', 'Nhân công thay má phanh', 'công', 1, 200000);
  insert into _r values (8,'BDSC lập báo giá Q1 tổng '||(select total_amount from repair_quotes where id=(select id from _ids where k='q1')),
    'ok', case when (select total_amount from repair_quotes where id=(select id from _ids where k='q1')) = 1000000 then 'ok' else 'sai' end,
    (select code from repair_quotes where id=(select id from _ids where k='q1')));
exception when others then insert into _r values (8,'Báo giá Q1','ok','block',sqlerrm); end $t$;
reset role;

-- 9. Trình Q1
do $t$ declare r jsonb; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  r := tms_repair_submit((select id from _ids where k='q1'), null);
  insert into _r values (9,'Trình Q1 ⇒ cấp duyệt','ok', case when r->>'approver' = 'bdsc_head' then 'ok' else 'sai' end, r::text);
exception when others then insert into _r values (9,'Trình Q1','ok','block',sqlerrm); end $t$;
reset role;

-- 10. Sửa đơn giá khi đã trình
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  update repair_quote_items set unit_price = 1 where id = (select id from _ids where k='i1');
  insert into _r values (10,'Sửa đơn giá báo giá đã trình','block','ok',null);
exception when others then insert into _r values (10,'Sửa đơn giá báo giá đã trình','block','block',sqlerrm); end $t$;
reset role;

-- 11. BDSC thường duyệt
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_decide((select id from _ids where k='q1'), true, null);
  insert into _r values (11,'BDSC (không phải trưởng trạm) duyệt','block','ok',null);
exception when others then insert into _r values (11,'BDSC (không phải trưởng trạm) duyệt','block','block',sqlerrm); end $t$;
reset role;

-- 12. Trưởng trạm duyệt Q1
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{H}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_decide((select id from _ids where k='q1'), true, 'OK');
  insert into _r values (12,'Trưởng trạm duyệt Q1','ok',
    case when (select status||'/'||approved_total from repair_orders where id=(select id from _ids where k='o1')) = 'da_duyet/1000000' then 'ok' else 'sai' end,
    (select status||'/'||approved_total from repair_orders where id=(select id from _ids where k='o1')));
exception when others then insert into _r values (12,'Trưởng trạm duyệt Q1','ok','block',sqlerrm); end $t$;
reset role;

-- 13. Bắt đầu + ghi kết quả hạng mục
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_start((select id from _ids where k='o1'));
  perform tms_repair_item_done(i.id, i.qty, null, null, case when i.part_id is not null then 'nhap_phe_lieu'::old_part_disposition end)
     from repair_quote_items i where i.quote_id = (select id from _ids where k='q1');
  insert into _r values (13,'Bắt đầu sửa + ghi hạng mục','ok','ok',null);
exception when others then insert into _r values (13,'Bắt đầu sửa + ghi hạng mục','ok','block',sqlerrm); end $t$;
reset role;

-- 14. Báo hoàn thành thiếu ảnh phụ tùng cũ
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_finish((select id from _ids where k='o1'), null, null, null, null, null, 6::smallint, 10000);
  insert into _r values (14,'Hoàn thành thiếu ảnh phụ tùng cũ','block','ok',null);
exception when others then insert into _r values (14,'Hoàn thành thiếu ảnh phụ tùng cũ','block','block',sqlerrm); end $t$;
reset role;

-- 15. File chưa có trên bucket
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_files (order_id, item_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o1'), (select id from _ids where k='i1'), 'phu_tung_cu',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o1') || '/a.jpg', encode(sha256('a1'::bytea),'hex'));
  insert into _r values (15,'Ghi file chưa tải lên bucket','block','ok',null);
exception when others then insert into _r values (15,'Ghi file chưa tải lên bucket','block','block',sqlerrm); end $t$;
reset role;

insert into storage.objects (bucket_id, name) values
  ('tms-vehicle-docs', (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o1') || '/a.jpg'),
  ('tms-vehicle-docs', (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o1') || '/b.jpg');

-- 16. Ảnh phụ tùng cũ hợp lệ, rồi dùng lại cùng hash
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_files (order_id, item_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o1'), (select id from _ids where k='i1'), 'phu_tung_cu',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o1') || '/a.jpg', encode(sha256('a1'::bytea),'hex'));
  insert into _r values (16,'BDSC ghi ảnh phụ tùng cũ','ok','ok',null);
exception when others then insert into _r values (16,'BDSC ghi ảnh phụ tùng cũ','ok','block',sqlerrm); end $t$;
reset role;
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o1'), 'sau_sua',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o1') || '/b.jpg', encode(sha256('a1'::bytea),'hex'));
  insert into _r values (17,'Dùng lại ảnh trùng SHA-256','block','ok',null);
exception when others then insert into _r values (17,'Dùng lại ảnh trùng SHA-256','block','block',sqlerrm); end $t$;
reset role;

-- 18. Báo hoàn thành (Trạm: không cần hoá đơn)
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_finish((select id from _ids where k='o1'), null, null, null, null, null, 6::smallint, 10000);
  insert into _r values (18,'BDSC báo hoàn thành phiếu 1','ok','ok',(select status||' actual='||actual_total from repair_orders where id=(select id from _ids where k='o1')));
exception when others then insert into _r values (18,'BDSC báo hoàn thành phiếu 1','ok','block',sqlerrm); end $t$;
reset role;

-- 19. BDSC tự nghiệm thu
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_accept((select id from _ids where k='o1'), true, 100010, null);
  insert into _r values (19,'Người báo xong tự nghiệm thu','block','ok',null);
exception when others then insert into _r values (19,'Người báo xong tự nghiệm thu','block','block',sqlerrm); end $t$;
reset role;

-- 20. Đội xe nghiệm thu khi kho trống
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_accept((select id from _ids where k='o1'), true, 100010, null);
  insert into _r values (20,'Nghiệm thu khi kho không đủ','block','ok',null);
exception when others then insert into _r values (20,'Nghiệm thu khi kho không đủ','block','block',sqlerrm); end $t$;
reset role;

-- 21. Nhập kho 2 bộ má phanh có hoá đơn
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into part_stock_moves (code, part_id, move_type, qty, unit_price, vendor_id, invoice_no, invoice_seller_tax, invoice_date)
  values ('-', (select id from parts where code='PT-MAPHANH-T'), 'nhap', 2, 780000, (select id from _ids where k='ncc'),
          'HD001', '0101234567', current_date);
  insert into _r values (21,'BDSC nhập kho 2 bộ','ok','ok',null);
exception when others then insert into _r values (21,'BDSC nhập kho 2 bộ','ok','block',sqlerrm); end $t$;
reset role;

-- 22. BDSC thường điều chỉnh kho
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into part_stock_moves (code, part_id, move_type, qty, note) values ('-', (select id from parts where code='PT-MAPHANH-T'), 'dieu_chinh', -1, 'mất');
  insert into _r values (22,'BDSC thường điều chỉnh kho','block','ok',null);
exception when others then insert into _r values (22,'BDSC thường điều chỉnh kho','block','block',sqlerrm); end $t$;
reset role;

-- 23. Đội xe nghiệm thu ⇒ xong, xe sẵn sàng, xuất kho bình quân
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_accept((select id from _ids where k='o1'), true, 100010, 'Chạy thử tốt');
  insert into _r values (23,'Đội xe nghiệm thu phiếu 1','ok',
    case when (select status from repair_orders where id=(select id from _ids where k='o1')) = 'hoan_thanh'
          and (select tech_status from vehicles where id=(select id from _ids where k='v1')) = 'san_sang'
          and (select on_hand from tms_part_stock() where part_id=(select id from parts where code='PT-MAPHANH-T')) = 1
          and (select unit_price from part_stock_moves where repair_order_id=(select id from _ids where k='o1')) = 780000
         then 'ok' else 'sai' end,
    'tồn ' || (select on_hand from tms_part_stock() where part_id=(select id from parts where code='PT-MAPHANH-T')));
exception when others then insert into _r values (23,'Đội xe nghiệm thu phiếu 1','ok','block',sqlerrm); end $t$;
reset role;

-- 24. Phiếu 2 (cùng xe) + tiếp nhận 105.000 km
do $t$ declare r jsonb; begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  r := tms_repair_create((select id from _ids where k='v1'),'sua_chua','doi_xe',null,null,'thuong','Phanh lại kêu',true);
  insert into _ids values ('o2', (r->>'id')::uuid);
  perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true);
  perform tms_repair_receive((r->>'id')::uuid, 105000, 'Má phanh', true);
  insert into _r values (24,'Phiếu 2 lập + tiếp nhận','ok','ok',r->>'code');
exception when others then insert into _r values (24,'Phiếu 2','ok','block',sqlerrm); end $t$;
reset role;

-- 25. Báo giá gara Q2: cờ thay sớm + giá cao
do $t$ declare q uuid; f text[]; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_quotes (order_id, code, place, vendor_id) values ((select id from _ids where k='o2'), 'x', 'gara_ngoai', (select id from _ids where k='g1')) returning id into q;
  insert into _ids values ('q2', q);
  insert into repair_quote_items (quote_id, line_no, item_type, part_id, description, unit, qty, unit_price)
  values (q, 1, 'phu_tung', (select id from parts where code='PT-MAPHANH-T'), 'Má phanh trước', 'bộ', 1, 1200000) returning id into q;
  insert into _ids values ('i2', q);
  insert into repair_quote_items (quote_id, line_no, item_type, description, unit, qty, unit_price)
  values ((select id from _ids where k='q2'), 2, 'nhan_cong', 'Đại tu hệ thống phanh', 'gói', 1, 10000000);
  select flags into f from repair_quote_items where id = (select id from _ids where k='i2');
  insert into _r values (25,'Cờ chống khai khống trên hạng mục','ok',
    case when f @> array['thay_som','gia_cao','con_bao_hanh'] then 'ok' else 'sai' end,
    (select array_to_string(flags,',') || ' :: ' || flag_note from repair_quote_items where id=(select id from _ids where k='i2')));
exception when others then insert into _r values (25,'Báo giá Q2','ok','block',sqlerrm); end $t$;
reset role;

-- 26. Trình Q2 thiếu file báo giá
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_submit((select id from _ids where k='q2'), null);
  insert into _r values (26,'Trình báo giá gara thiếu scan','block','ok',null);
exception when others then insert into _r values (26,'Trình báo giá gara thiếu scan','block','block',sqlerrm); end $t$;
reset role;

insert into storage.objects (bucket_id, name) select 'tms-vehicle-docs',
  (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/' || x || '.jpg'
  from unnest(array['bg1','bg2','cu','hd']) x;

-- 27. Gắn scan, trình khi chưa giải trình cờ
do $t$ declare fid uuid; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), 'bao_gia', (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/bg1.jpg',
          encode(sha256('bg1'::bytea),'hex')) returning id into fid;
  update repair_quotes set file_id = fid where id = (select id from _ids where k='q2');
  perform tms_repair_submit((select id from _ids where k='q2'), null);
  insert into _r values (27,'Trình khi hạng mục có cờ chưa giải trình','block','ok',null);
exception when others then insert into _r values (27,'Trình khi hạng mục có cờ chưa giải trình','block','block',sqlerrm); end $t$;
reset role;

-- 28. Giải trình xong, nhưng 11,2 tr gara chỉ 1 báo giá
do $t$ declare fid uuid; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), 'bao_gia', (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/bg1.jpg',
          encode(sha256('bg1'::bytea),'hex')) returning id into fid;
  update repair_quotes set file_id = fid where id = (select id from _ids where k='q2');
  update repair_quote_items set justification = 'Va chạm 02/11 làm vỡ guốc phanh' where id = (select id from _ids where k='i2');
  perform tms_repair_submit((select id from _ids where k='q2'), null);
  insert into _r values (28,'Gara ≥ 10 tr chỉ 1 báo giá','block','ok',null);
exception when others then insert into _r values (28,'Gara ≥ 10 tr chỉ 1 báo giá','block','block',sqlerrm); end $t$;
reset role;

-- 29. Thêm báo giá gara 2 rồi trình Q2 ⇒ cần BGĐ
do $t$ declare fid uuid; q uuid; r jsonb; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), 'bao_gia', (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/bg1.jpg',
          encode(sha256('bg1'::bytea),'hex')) returning id into fid;
  update repair_quotes set file_id = fid where id = (select id from _ids where k='q2');
  update repair_quote_items set justification = 'Va chạm 02/11 làm vỡ guốc phanh' where id = (select id from _ids where k='i2');
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), 'bao_gia', (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/bg2.jpg',
          encode(sha256('bg2'::bytea),'hex')) returning id into fid;
  insert into repair_quotes (order_id, code, place, vendor_id, file_id) values ((select id from _ids where k='o2'), 'x', 'gara_ngoai', (select id from _ids where k='g2'), fid) returning id into q;
  insert into _ids values ('q3', q);
  insert into repair_quote_items (quote_id, item_type, description, unit, qty, unit_price) values (q, 'nhan_cong', 'Trọn gói', 'gói', 1, 11500000);
  r := tms_repair_submit((select id from _ids where k='q2'), null);
  insert into _r values (29,'Có 2 báo giá ⇒ trình được, cấp duyệt','ok', case when r->>'approver'='bgd' then 'ok' else 'sai' end, r::text);
exception when others then insert into _r values (29,'Có 2 báo giá ⇒ trình','ok','block',sqlerrm); end $t$;
reset role;

-- 30. Trưởng trạm duyệt 11,2 tr
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{H}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_decide((select id from _ids where k='q2'), true, null);
  insert into _r values (30,'Trưởng trạm duyệt > ngưỡng','block','ok',null);
exception when others then insert into _r values (30,'Trưởng trạm duyệt > ngưỡng','block','block',sqlerrm); end $t$;
reset role;

-- 31. BGĐ duyệt ⇒ Q3 không chọn, phiếu gán gara 1
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{G}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_decide((select id from _ids where k='q2'), true, 'Đồng ý gara 1');
  insert into _r values (31,'BGĐ duyệt Q2','ok',
    case when (select status from repair_quotes where id=(select id from _ids where k='q3')) = 'khong_chon'
          and (select place||'/'||approved_total||'/'||status from repair_orders where id=(select id from _ids where k='o2')) = 'gara_ngoai/11200000/da_duyet'
         then 'ok' else 'sai' end,
    (select place||'/'||approved_total||'/'||status from repair_orders where id=(select id from _ids where k='o2')));
exception when others then insert into _r values (31,'BGĐ duyệt Q2','ok','block',sqlerrm); end $t$;
reset role;

-- 32. Làm xong, hoá đơn trùng với phiếu nhập kho
do $t$ declare fid uuid; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_start((select id from _ids where k='o2'));
  perform tms_repair_item_done(i.id, i.qty, null, 'SN-001', case when i.part_id is not null then 'gara_giu'::old_part_disposition end)
     from repair_quote_items i where i.quote_id = (select id from _ids where k='q2');
  insert into repair_files (order_id, item_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), (select id from _ids where k='i2'), 'phu_tung_cu',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/cu.jpg', encode(sha256('cu2'::bytea),'hex'));
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), 'hoa_don',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/hd.jpg', encode(sha256('hd2'::bytea),'hex'))
  returning id into fid;
  insert into _ids values ('hd2', fid);
  perform tms_repair_finish((select id from _ids where k='o2'), 'HD001', '0101234567', current_date, 11200000, fid, 6::smallint, 10000);
  insert into _r values (32,'Hoá đơn trùng phiếu nhập kho','block','ok',null);
exception when others then insert into _r values (32,'Hoá đơn trùng phiếu nhập kho','block','block',sqlerrm); end $t$;
reset role;

-- 33. (lặp bước chuẩn bị) hoá đơn vượt duyệt
do $t$ declare fid uuid; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_start((select id from _ids where k='o2'));
  perform tms_repair_item_done(i.id, i.qty, null, 'SN-001', case when i.part_id is not null then 'gara_giu'::old_part_disposition end)
     from repair_quote_items i where i.quote_id = (select id from _ids where k='q2');
  insert into repair_files (order_id, item_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), (select id from _ids where k='i2'), 'phu_tung_cu',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/cu.jpg', encode(sha256('cu2'::bytea),'hex'));
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), 'hoa_don',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/hd.jpg', encode(sha256('hd2'::bytea),'hex'))
  returning id into fid;
  perform tms_repair_finish((select id from _ids where k='o2'), 'G-0001', '0109999999', current_date, 12000000, fid, 6::smallint, 10000);
  insert into _r values (33,'Hoá đơn vượt tổng duyệt','block','ok',null);
exception when others then insert into _r values (33,'Hoá đơn vượt tổng duyệt','block','block',sqlerrm); end $t$;
reset role;

-- 34. Hoàn thành hợp lệ (giữ trạng thái — không rollback)
do $t$ declare fid uuid; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_start((select id from _ids where k='o2'));
  perform tms_repair_item_done(i.id, i.qty, null, 'SN-001', case when i.part_id is not null then 'gara_giu'::old_part_disposition end)
     from repair_quote_items i where i.quote_id = (select id from _ids where k='q2');
  insert into repair_files (order_id, item_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), (select id from _ids where k='i2'), 'phu_tung_cu',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/cu.jpg', encode(sha256('cu2'::bytea),'hex'));
  insert into repair_files (order_id, kind, storage_path, sha256)
  values ((select id from _ids where k='o2'), 'hoa_don',
          (select id from _ids where k='v1') || '/sua_chua/' || (select id from _ids where k='o2') || '/hd.jpg', encode(sha256('hd2'::bytea),'hex'))
  returning id into fid;
  insert into _ids values ('hd2', fid);
  perform tms_repair_finish((select id from _ids where k='o2'), 'G-0001', '0109999999', current_date, 11200000, fid, 6::smallint, 10000);
  insert into _r values (34,'Gara: báo hoàn thành hợp lệ','ok','ok',(select status from repair_orders where id=(select id from _ids where k='o2')));
exception when others then insert into _r values (34,'Gara: báo hoàn thành hợp lệ','ok','block',sqlerrm); end $t$;
reset role;

-- 35. Đội xe không nhận (thiếu lý do) / không nhận có lý do
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_accept((select id from _ids where k='o2'), false, null, null);
  insert into _r values (35,'Không nhận xe không ghi lý do','block','ok',null);
exception when others then insert into _r values (35,'Không nhận xe không ghi lý do','block','block',sqlerrm); end $t$;
reset role;
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_accept((select id from _ids where k='o2'), false, null, 'Phanh vẫn kêu');
  insert into _r values (36,'Không nhận xe ⇒ về Đang sửa','ok',
    case when (select status from repair_orders where id=(select id from _ids where k='o2'))='dang_sua' then 'ok' else 'sai' end, null);
exception when others then insert into _r values (36,'Không nhận xe ⇒ về Đang sửa','ok','block',sqlerrm); end $t$;
reset role;

-- 37. Phát sinh: báo giá bổ sung chờ duyệt ⇒ chặn hoàn thành
do $t$ declare q uuid; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_quotes (order_id, code, place) values ((select id from _ids where k='o2'), 'x', 'tram') returning id into q;
  insert into _ids values ('q4', q);
  insert into repair_quote_items (quote_id, item_type, part_id, description, unit, qty, unit_price)
  values (q, 'phu_tung', (select id from parts where code='VT-NUOCMAT'), 'Nước làm mát', 'lít', 1, 650000);
  perform tms_repair_submit(q, null);
  perform tms_repair_finish((select id from _ids where k='o2'), 'G-0001', '0109999999', current_date, 11200000, (select id from _ids where k='hd2'), 6::smallint, 10000);
  insert into _r values (37,'Còn báo giá bổ sung chờ duyệt ⇒ hoàn thành','block','ok',null);
exception when others then insert into _r values (37,'Còn báo giá bổ sung chờ duyệt ⇒ hoàn thành','block','block',sqlerrm); end $t$;
reset role;

-- 38. Bổ sung: round 2, cấp theo tổng cộng dồn (BGĐ); BGĐ duyệt
do $t$ declare q uuid; r jsonb; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into repair_quotes (order_id, code, place) values ((select id from _ids where k='o2'), 'x', 'tram') returning id into q;
  insert into _ids values ('q5', q);
  insert into repair_quote_items (quote_id, item_type, part_id, description, unit, qty, unit_price)
  values (q, 'phu_tung', (select id from parts where code='VT-NUOCMAT'), 'Nước làm mát', 'lít', 1, 650000);
  r := tms_repair_submit(q, null);
  perform set_config('request.jwt.claims','{"sub":"{G}","role":"authenticated"}',true);
  perform tms_repair_decide(q, true, null);
  insert into _r values (38,'Báo giá bổ sung round 2 ⇒ BGĐ duyệt','ok',
    case when r->>'approver'='bgd' and (select round from repair_quotes where id=q)=2
          and (select approved_total from repair_orders where id=(select id from _ids where k='o2'))=11850000 then 'ok' else 'sai' end,
    r::text || ' total=' || (select approved_total from repair_orders where id=(select id from _ids where k='o2')));
exception when others then insert into _r values (38,'Báo giá bổ sung round 2','ok','block',sqlerrm); end $t$;
reset role;

-- 39. Báo xong lại + Đội xe nhận
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_item_done(i.id, i.qty, null, null, null) from repair_quote_items i where i.quote_id = (select id from _ids where k='q5');
  perform tms_repair_finish((select id from _ids where k='o2'), 'G-0001', '0109999999', current_date, 11850000, (select id from _ids where k='hd2'), 6::smallint, 10000);
  perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true);
  perform tms_repair_accept((select id from _ids where k='o2'), true, 105020, null);
  insert into _r values (39,'Phiếu 2 hoàn thành, xe sẵn sàng','ok',
    case when (select status from repair_orders where id=(select id from _ids where k='o2'))='hoan_thanh'
          and (select tech_status from vehicles where id=(select id from _ids where k='v1'))='san_sang' then 'ok' else 'sai' end, null);
exception when others then insert into _r values (39,'Phiếu 2 hoàn thành','ok','block',sqlerrm); end $t$;
reset role;

-- 40. Phiếu bảo dưỡng BD1: Trưởng trạm tự lập tự duyệt (chặn) → BGĐ duyệt → nghiệm thu ⇒ maintenance_records
do $t$ declare r jsonb; q uuid; begin perform set_config('request.jwt.claims','{"sub":"{H}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  r := tms_repair_create((select id from _ids where k='v1'),'bao_duong','dinh_ky',null,(select id from maintenance_levels where code='BD1'),'thuong','Bảo dưỡng cấp 1',true);
  insert into _ids values ('o3', (r->>'id')::uuid);
  perform tms_repair_receive((r->>'id')::uuid, 105030, null, true);
  insert into repair_quotes (order_id, code, place) values ((r->>'id')::uuid, 'x', 'tram') returning id into q;
  insert into _ids values ('q6', q);
  insert into repair_quote_items (quote_id, item_type, part_id, description, unit, qty, unit_price)
  values (q, 'vat_tu', (select id from parts where code='VT-DAUMAY'), 'Dầu máy', 'lít', 5, 100000);
  perform tms_repair_submit(q, null);
  insert into _r values (40,'BD1: lập + trình (xe ⇒ bao_duong)','ok',
    case when (select tech_status from vehicles where id=(select id from _ids where k='v1'))='bao_duong' then 'ok' else 'sai' end, null);
exception when others then insert into _r values (40,'BD1: lập + trình','ok','block',sqlerrm); end $t$;
reset role;
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{H}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_decide((select id from _ids where k='q6'), true, null);
  insert into _r values (41,'Trưởng trạm tự duyệt báo giá mình lập','block','ok',null);
exception when others then insert into _r values (41,'Trưởng trạm tự duyệt báo giá mình lập','block','block',sqlerrm); end $t$;
reset role;
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{G}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_decide((select id from _ids where k='q6'), true, null);
  perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true);
  perform tms_repair_start((select id from _ids where k='o3'));
  perform tms_repair_item_done(i.id, i.qty, null, null, null) from repair_quote_items i where i.quote_id = (select id from _ids where k='q6');
  perform tms_repair_finish((select id from _ids where k='o3'), null, null, null, null, null, null, null);
  perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true);
  perform tms_repair_accept((select id from _ids where k='o3'), true, 105031, null);
  insert into _r values (42,'BD1 nghiệm thu ⇒ maintenance_records + xe sẵn sàng','ok',
    case when exists (select 1 from maintenance_records where work_order_ref=(select id from _ids where k='o3') and odometer_km=105031 and cost=500000)
          and (select tech_status from vehicles where id=(select id from _ids where k='v1'))='san_sang' then 'ok' else 'sai' end, null);
exception when others then insert into _r values (42,'BD1 nghiệm thu','ok','block',sqlerrm); end $t$;
reset role;

-- 43. Huỷ phiếu đã duyệt bởi BDSC thường / Đội xe huỷ phiếu "Yêu cầu"
do $t$ declare r jsonb; begin perform set_config('request.jwt.claims','{"sub":"{D}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  r := tms_repair_create((select id from _ids where k='v1'),'sua_chua','doi_xe',null,null,'thuong','Điều hoà yếu',false);
  perform tms_repair_cancel((r->>'id')::uuid, 'Lập nhầm');
  insert into _r values (43,'Đội xe huỷ phiếu "Yêu cầu"','ok',
    case when (select status from repair_orders where id=(r->>'id')::uuid)='huy' then 'ok' else 'sai' end, null);
exception when others then insert into _r values (43,'Đội xe huỷ phiếu','ok','block',sqlerrm); end $t$;
reset role;

-- 44. Vendor: BDSC thêm gara được, thêm nhà xe bị chặn
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into vendors (code, name, kinds) values ('GR-T9', 'Gara BDSC thêm', '{gara}');
  insert into _r values (44,'BDSC thêm gara','ok','ok',null);
exception when others then insert into _r values (44,'BDSC thêm gara','ok','block',sqlerrm); end $t$;
reset role;
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  insert into vendors (code, name, kinds) values ('NX-T9', 'Nhà xe BDSC thêm', '{cho_thue_xe}');
  insert into _r values (45,'BDSC thêm nhà xe cho thuê','block','ok',null);
exception when others then insert into _r values (45,'BDSC thêm nhà xe cho thuê','block','block',sqlerrm); end $t$;
reset role;

-- 46. Lịch sử phụ tùng + chờ tôi duyệt
do $t$ declare n int; begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  select count(*) into n from tms_part_history((select id from _ids where k='v1'));
  insert into _r values (46,'tms_part_history xe thử','ok', case when n >= 3 then 'ok' else 'sai' end, n::text || ' dòng');
exception when others then insert into _r values (46,'tms_part_history','ok','block',sqlerrm); end $t$;
reset role;

-- 47. user không vai trò: đọc phiếu = 0 dòng; anon gọi RPC
do $t$ declare n int; begin perform set_config('request.jwt.claims','{"sub":"{N}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  select count(*) into n from repair_orders;
  insert into _r values (47,'User không vai trò đọc phiếu','ok', case when n = 0 then 'ok' else 'sai' end, n::text);
exception when others then insert into _r values (47,'User không vai trò đọc phiếu','ok','block',sqlerrm); end $t$;
reset role;
do $t$ begin perform set_config('role','anon',true);
  perform tms_repair_create((select id from _ids where k='v1'),'sua_chua','doi_xe',null,null,'thuong','Phanh kêu to',true);
  insert into _r values (48,'anon gọi tms_repair_create','block','ok',null);
exception when others then insert into _r values (48,'anon gọi tms_repair_create','block','block',sqlerrm); end $t$;
reset role;
do $t$ begin perform set_config('request.jwt.claims','{"sub":"{A}","role":"authenticated"}',true); perform set_config('role','authenticated',true);
  perform tms_repair_alerts();
  insert into _r values (49,'authenticated gọi tms_repair_alerts','block','ok',null);
exception when others then insert into _r values (49,'authenticated gọi tms_repair_alerts','block','block',sqlerrm); end $t$;
reset role;

select n, case when expect = got then '✓' else '✗' end as pass, name, expect, got, left(coalesce(detail,''), 220) as detail
  from _r order by n;
