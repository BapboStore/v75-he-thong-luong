/**
 * TMS GĐ2B — Sửa chữa, báo giá, phụ tùng & kho (v0.48, migration 051–052).
 * Thiết kế: docs/tms/GD2B_sua_chua_vat_tu.md
 * Quyền và mọi chuyển trạng thái do RPC/RLS/trigger quyết định; ở đây chỉ gọi và hiển thị.
 */
import { supabase } from '@/lib/supabase'
import { VEHICLE_BUCKET, compressImage, sha256Hex } from '@/lib/tmsFleet'

// =============================================================
// Nhãn + kiểu
// =============================================================

export const REPAIR_STATUS_LABEL = {
  yeu_cau: 'Yêu cầu', tiep_nhan: 'Đã tiếp nhận', cho_duyet: 'Chờ duyệt', da_duyet: 'Đã duyệt',
  dang_sua: 'Đang sửa', cho_nghiem_thu: 'Chờ nhận xe', hoan_thanh: 'Hoàn thành', huy: 'Đã huỷ',
} as const
export type RepairStatus = keyof typeof REPAIR_STATUS_LABEL
/** Các bước hiển thị trên thanh tiến trình (không gồm huỷ). */
export const REPAIR_STEPS: RepairStatus[] = ['yeu_cau', 'tiep_nhan', 'cho_duyet', 'da_duyet', 'dang_sua', 'cho_nghiem_thu', 'hoan_thanh']
export const REPAIR_OPEN: RepairStatus[] = ['yeu_cau', 'tiep_nhan', 'cho_duyet', 'da_duyet', 'dang_sua', 'cho_nghiem_thu']

export const REPAIR_KIND_LABEL = { sua_chua: 'Sửa chữa', bao_duong: 'Bảo dưỡng' } as const
export type RepairKind = keyof typeof REPAIR_KIND_LABEL
export const REPAIR_SOURCE_LABEL = {
  su_co: 'Sự cố lái xe báo', kiem_tra_xe: 'Kiểm tra xe trước chuyến', doi_xe: 'Đội xe đề nghị',
  bdsc: 'Trạm phát hiện', dinh_ky: 'Bảo dưỡng định kỳ',
} as const
export type RepairSource = keyof typeof REPAIR_SOURCE_LABEL
export const REPAIR_PLACE_LABEL = { tram: 'Trạm tự làm', gara_ngoai: 'Gara ngoài' } as const
export type RepairPlace = keyof typeof REPAIR_PLACE_LABEL
export const QUOTE_STATUS_LABEL = {
  nhap: 'Nháp', trinh: 'Chờ duyệt', duyet: 'Đã duyệt', tu_choi: 'Bị từ chối', khong_chon: 'Không chọn',
} as const
export type QuoteStatus = keyof typeof QUOTE_STATUS_LABEL
export const ITEM_TYPE_LABEL = {
  phu_tung: 'Phụ tùng', vat_tu: 'Vật tư', nhan_cong: 'Nhân công', dich_vu_ngoai: 'Dịch vụ ngoài',
} as const
export type ItemType = keyof typeof ITEM_TYPE_LABEL
export const FILE_KIND_LABEL = {
  hu_hong: 'Ảnh hư hỏng', bao_gia: 'Báo giá', phu_tung_cu: 'Phụ tùng cũ', phu_tung_moi: 'Phụ tùng mới',
  hoa_don: 'Hoá đơn', bien_ban: 'Biên bản', sau_sua: 'Sau khi sửa', khac: 'Khác',
} as const
export type FileKind = keyof typeof FILE_KIND_LABEL
export const DISPOSITION_LABEL = {
  nhap_phe_lieu: 'Nhập kho phế liệu', tra_bao_hanh: 'Trả bảo hành', gara_giu: 'Gara giữ', huy_bo: 'Huỷ bỏ',
} as const
export type Disposition = keyof typeof DISPOSITION_LABEL
export const FLAG_LABEL: Record<string, string> = {
  thay_som: 'Thay sớm', con_bao_hanh: 'Còn bảo hành', gia_cao: 'Giá cao', lap_lai: 'Lặp lại',
}
/** Cờ bắt buộc giải trình trước khi trình duyệt (khớp tms_repair_submit). */
export const FLAGS_NEED_JUSTIFY = ['thay_som', 'con_bao_hanh', 'lap_lai']
export const PART_CATEGORY_LABEL = {
  lop: 'Lốp', phanh: 'Phanh', ac_quy: 'Ắc quy', dau_mo: 'Dầu mỡ', loc: 'Lọc', dien: 'Điện',
  dieu_hoa: 'Điều hoà', gam: 'Gầm', dong_co: 'Động cơ', than_vo: 'Thân vỏ', khac: 'Khác',
} as const
export const POSITION_OPTIONS = [
  ['truoc_trai', 'Trước trái'], ['truoc_phai', 'Trước phải'], ['sau_trai', 'Sau trái'], ['sau_phai', 'Sau phải'],
  ['sau_trai_trong', 'Sau trái (trong)'], ['sau_phai_trong', 'Sau phải (trong)'], ['du_phong', 'Dự phòng'],
] as const
export const positionLabel = (p: string | null | undefined) => POSITION_OPTIONS.find(x => x[0] === p)?.[1] ?? p ?? ''
export const STOCK_MOVE_LABEL = { nhap: 'Nhập', xuat: 'Xuất', tra_lai: 'Trả lại kho', dieu_chinh: 'Điều chỉnh' } as const
export type StockMoveType = keyof typeof STOCK_MOVE_LABEL
export const VENDOR_KIND_LABEL = { cho_thue_xe: 'Cho thuê xe', gara: 'Gara', phu_tung: 'Bán phụ tùng' } as const

export interface RepairOrder {
  id: string; code: string; vehicle_id: string; team_department_id: string; kind: RepairKind; source: RepairSource
  incident_id: string | null; maintenance_level_id: string | null; priority: 'thuong' | 'khan'
  description: string; diagnosis: string | null; off_road: boolean; place: RepairPlace | null; vendor_id: string | null
  status: RepairStatus; in_at: string | null; odometer_in_km: number | null; approved_total: number
  started_at: string | null; finished_by: string | null; finished_at: string | null
  invoice_no: string | null; invoice_seller_tax: string | null; invoice_date: string | null; invoice_amount: number | null
  invoice_file_id: string | null; warranty_months: number | null; warranty_km: number | null
  accepted_by: string | null; accepted_at: string | null; out_at: string | null; odometer_out_km: number | null
  accept_note: string | null; actual_total: number | null; cancel_reason: string | null
  created_at: string; created_by: string | null
}
export interface QuoteItem {
  id: string; quote_id: string; line_no: number; item_type: ItemType; part_id: string | null; description: string
  position: string | null; unit: string; qty: number; unit_price: number; amount: number; from_stock: boolean
  warranty_months: number | null; warranty_km: number | null; flags: string[]; flag_note: string | null
  justification: string | null; done_qty: number | null; done_note: string | null; new_part_serial: string | null
  old_part_disposition: Disposition | null
}
export interface RepairQuote {
  id: string; order_id: string; code: string; round: number; is_supplement: boolean; place: RepairPlace
  vendor_id: string | null; quote_date: string; total_amount: number; file_id: string | null
  sole_source_reason: string | null; status: QuoteStatus; submitted_by: string | null; submitted_at: string | null
  decided_by: string | null; decided_at: string | null; decision_note: string | null; note: string | null
  created_by: string | null; repair_quote_items: QuoteItem[]
}
export interface RepairFile {
  id: string; order_id: string; item_id: string | null; kind: FileKind; storage_path: string; sha256: string
  taken_at: string | null; note: string | null; created_at: string
}
export interface Part {
  id: string; code: string; name: string; item_type: 'phu_tung' | 'vat_tu'; category: keyof typeof PART_CATEGORY_LABEL
  unit: string; life_km: number | null; life_months: number | null; max_per_year: number | null
  return_old_required: boolean; track_position: boolean; note: string | null; deleted_at: string | null
}
export interface PartStock { part_id: string; on_hand: number; avg_cost: number | null; stock_value: number | null }
export interface StockMove {
  id: string; code: string; part_id: string; move_type: StockMoveType; qty: number; unit_price: number | null
  vendor_id: string | null; invoice_no: string | null; invoice_seller_tax: string | null; invoice_date: string | null
  repair_order_id: string | null; moved_at: string; note: string | null
}
export interface PartHistoryRow {
  part_id: string | null; part_name: string | null; part_position: string | null; done_date: string | null
  odometer_km: number | null; qty: number; unit_price: number; order_code: string; vendor_name: string | null; flags: string[]
}
export interface PriceHistoryRow { ts: string | null; vendor_name: string | null; unit_price: number; source: string; ref_code: string }
export interface PendingMine { order_id: string; code: string; plate_number: string; action: 'duyet_bao_gia' | 'nghiem_thu'; amount: number | null; since: string | null }
export interface OpenIncident {
  id: string; order_id: string; vehicle_id: string | null; incident_type: string; description: string
  occurred_at: string; status: string; need_support: boolean
}
export interface ApprovalLevel { max: number | null; approver: 'bdsc_head' | 'bgd' }

// =============================================================
// Hàm thuần (có test)
// =============================================================

/** Cấp duyệt theo tổng cộng dồn — khớp tms_repair_approval_level. */
export function approvalLevel(levels: ApprovalLevel[], approvedTotal: number, add: number, soleSource = false): 'bdsc_head' | 'bgd' {
  if (soleSource) return 'bgd'
  const total = approvedTotal + add
  return levels.find(l => l.max === null || l.max === undefined || total <= l.max)?.approver ?? 'bgd'
}
export const APPROVER_LABEL = { bdsc_head: 'Trưởng trạm BDSC', bgd: 'Ban Giám đốc' } as const

/** Hạng mục có cờ bắt buộc giải trình mà chưa giải trình (≥ 10 ký tự). */
export function itemsNeedingJustification(items: Pick<QuoteItem, 'flags' | 'justification' | 'description'>[]): string[] {
  return items
    .filter(i => i.flags.some(f => FLAGS_NEED_JUSTIFY.includes(f)) && (i.justification ?? '').trim().length < 10)
    .map(i => i.description)
}

/** Có đủ số báo giá gara khác nhau trong lượt để trình không (khớp BR-G2B-08). */
export function hasEnoughQuotes(
  quote: Pick<RepairQuote, 'place' | 'total_amount' | 'round'>,
  all: Pick<RepairQuote, 'place' | 'total_amount' | 'round' | 'status' | 'vendor_id'>[],
  rule: { amount: number; count: number },
): boolean {
  if (quote.place !== 'gara_ngoai' || quote.total_amount < rule.amount) return true
  const vendors = new Set(all
    .filter(q => q.round === quote.round && q.place === 'gara_ngoai' && (q.status === 'nhap' || q.status === 'trinh') && q.total_amount > 0)
    .map(q => q.vendor_id))
  return vendors.size >= rule.count
}

/** Số ngày xe đã nằm xưởng (làm tròn xuống); null nếu chưa vào. */
export function daysInShop(inAt: string | null, outAt: string | null, now: Date): number | null {
  if (!inAt) return null
  const end = outAt ? new Date(outAt).getTime() : now.getTime()
  return Math.max(0, Math.floor((end - new Date(inAt).getTime()) / 86_400_000))
}

/** Bảng so sánh báo giá cùng lượt: mỗi dòng = một hạng mục (gộp theo mô tả + vị trí), mỗi cột = một báo giá. */
export function compareQuotes(quotes: Pick<RepairQuote, 'id' | 'repair_quote_items'>[]): { key: string; label: string; flagged: boolean; cells: (number | null)[] }[] {
  const rows = new Map<string, { label: string; flagged: boolean; cells: (number | null)[] }>()
  quotes.forEach((q, qi) => {
    for (const it of q.repair_quote_items) {
      const key = `${it.part_id ?? it.description.trim().toLowerCase()}|${it.position ?? ''}`
      const label = it.description + (it.position ? ` (${positionLabel(it.position)})` : '')
      const r = rows.get(key) ?? { label, flagged: false, cells: quotes.map(() => null) }
      r.cells[qi] = (r.cells[qi] ?? 0) + Number(it.amount)
      r.flagged = r.flagged || it.flags.length > 0
      rows.set(key, r)
    }
  })
  return [...rows.entries()].map(([key, r]) => ({ key, ...r }))
}

export function repairFilePath(vehicleId: string, orderId: string, fileName: string): string {
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(fileName)?.[1] ?? 'bin').toLowerCase()
  return `${vehicleId}/sua_chua/${orderId}/${crypto.randomUUID()}.${ext}`
}

// =============================================================
// Truy cập dữ liệu — phiếu
// =============================================================

function unwrap<T>(r: { data: unknown; error: unknown }): T {
  if (r.error) throw r.error
  return r.data as T
}

export async function listRepairOrders(sinceIso: string): Promise<RepairOrder[]> {
  // Phiếu đang mở (mọi thời điểm) + phiếu đã đóng từ sinceIso
  const [open, closed] = await Promise.all([
    supabase.from('repair_orders').select('*').in('status', REPAIR_OPEN).order('created_at', { ascending: false }),
    supabase.from('repair_orders').select('*').in('status', ['hoan_thanh', 'huy']).gte('created_at', sinceIso)
      .order('created_at', { ascending: false }).limit(300),
  ])
  return [...unwrap<RepairOrder[]>(open), ...unwrap<RepairOrder[]>(closed)]
}
export async function getRepairOrder(id: string): Promise<RepairOrder | null> {
  return unwrap<RepairOrder | null>(await supabase.from('repair_orders').select('*').eq('id', id).maybeSingle())
}
export async function listVehicleRepairs(vehicleId: string): Promise<RepairOrder[]> {
  return unwrap<RepairOrder[]>(await supabase.from('repair_orders').select('*').eq('vehicle_id', vehicleId)
    .order('created_at', { ascending: false }).limit(100))
}
export async function listQuotes(orderId: string): Promise<RepairQuote[]> {
  const rows = unwrap<RepairQuote[]>(await supabase.from('repair_quotes').select('*, repair_quote_items(*)')
    .eq('order_id', orderId).order('created_at'))
  for (const q of rows) q.repair_quote_items.sort((a, b) => a.line_no - b.line_no)
  return rows
}
export async function listRepairFiles(orderId: string): Promise<RepairFile[]> {
  return unwrap<RepairFile[]>(await supabase.from('repair_files').select('*').eq('order_id', orderId).order('created_at'))
}
export async function listOpenIncidents(): Promise<OpenIncident[]> {
  return unwrap<OpenIncident[]>(await supabase.from('trip_incidents')
    .select('id, order_id, vehicle_id, incident_type, description, occurred_at, status, need_support')
    .is('repair_order_id', null).neq('status', 'da_xu_ly').not('vehicle_id', 'is', null)
    .in('incident_type', ['hong_xe', 'tai_nan', 'va_cham']).order('occurred_at', { ascending: false }).limit(50))
}
export async function getRepairSettings(): Promise<{ levels: ApprovalLevel[]; minQuotes: { amount: number; count: number }; overdueDays: number }> {
  const rows = unwrap<{ key: string; value: unknown }[]>(await supabase.from('tms_settings').select('key, value')
    .in('key', ['repair_approval_levels', 'repair_min_quotes', 'repair_overdue_days']))
  const get = (k: string) => rows.find(r => r.key === k)?.value
  return {
    levels: (get('repair_approval_levels') as ApprovalLevel[] | undefined) ?? [{ max: null, approver: 'bgd' }],
    minQuotes: (get('repair_min_quotes') as { amount: number; count: number } | undefined) ?? { amount: 10_000_000, count: 2 },
    overdueDays: Number(get('repair_overdue_days') ?? 7),
  }
}

const notify = (event: string, id: string) => {
  supabase.functions.invoke('send-push', { body: { event, id } }).catch(() => { /* phụ trợ */ })
}

export async function createRepair(p: {
  vehicle_id: string; kind: RepairKind; source: RepairSource; incident_id?: string | null; level_id?: string | null
  priority: 'thuong' | 'khan'; description: string; off_road: boolean
}): Promise<{ id: string; code: string; warnings: string[] }> {
  return unwrap(await supabase.rpc('tms_repair_create', {
    p_vehicle: p.vehicle_id, p_kind: p.kind, p_source: p.source, p_incident: p.incident_id ?? null,
    p_level: p.level_id ?? null, p_priority: p.priority, p_description: p.description, p_off_road: p.off_road,
  }))
}
export async function receiveRepair(orderId: string, km: number, diagnosis: string, offRoad: boolean):
  Promise<{ affected_orders: { order_id: string; code: string; from: string; to: string }[] }> {
  return unwrap(await supabase.rpc('tms_repair_receive', { p_order: orderId, p_odometer_km: km, p_diagnosis: diagnosis, p_off_road: offRoad }))
}
export async function setDiagnosis(orderId: string, diagnosis: string): Promise<void> {
  unwrap(await supabase.rpc('tms_repair_set_diagnosis', { p_order: orderId, p_diagnosis: diagnosis }))
}
export async function submitQuote(quoteId: string, soleSourceReason: string | null): Promise<{ approver: 'bdsc_head' | 'bgd' }> {
  const r = unwrap<{ approver: 'bdsc_head' | 'bgd' }>(await supabase.rpc('tms_repair_submit', { p_quote: quoteId, p_sole_source_reason: soleSourceReason }))
  notify('tms_repair_approval', quoteId)
  return r
}
export async function decideQuote(quoteId: string, approve: boolean, note: string): Promise<void> {
  unwrap(await supabase.rpc('tms_repair_decide', { p_quote: quoteId, p_approve: approve, p_note: note }))
  notify('tms_repair_decided', quoteId)
}
export async function startRepair(orderId: string): Promise<void> {
  unwrap(await supabase.rpc('tms_repair_start', { p_order: orderId }))
}
export async function itemDone(itemId: string, doneQty: number, note: string, serial: string, disposition: Disposition | null): Promise<void> {
  unwrap(await supabase.rpc('tms_repair_item_done', {
    p_item: itemId, p_done_qty: doneQty, p_done_note: note, p_serial: serial, p_disposition: disposition,
  }))
}
export async function finishRepair(orderId: string, p: {
  invoice_no: string | null; seller_tax: string | null; invoice_date: string | null; invoice_amount: number | null
  invoice_file: string | null; warranty_months: number | null; warranty_km: number | null
}): Promise<void> {
  unwrap(await supabase.rpc('tms_repair_finish', {
    p_order: orderId, p_invoice_no: p.invoice_no, p_seller_tax: p.seller_tax, p_invoice_date: p.invoice_date,
    p_invoice_amount: p.invoice_amount, p_invoice_file: p.invoice_file,
    p_warranty_months: p.warranty_months, p_warranty_km: p.warranty_km,
  }))
  notify('tms_repair_done', orderId)
}
export async function acceptRepair(orderId: string, accept: boolean, km: number | null, note: string): Promise<void> {
  unwrap(await supabase.rpc('tms_repair_accept', { p_order: orderId, p_accept: accept, p_odometer_out_km: km, p_note: note }))
  notify('tms_repair_closed', orderId)
}
export async function cancelRepair(orderId: string, reason: string): Promise<void> {
  unwrap(await supabase.rpc('tms_repair_cancel', { p_order: orderId, p_reason: reason }))
}
export async function fetchPendingMine(): Promise<PendingMine[]> {
  return unwrap<PendingMine[]>(await supabase.rpc('tms_repair_pending_mine')) ?? []
}

// =============================================================
// Báo giá + hạng mục (BDSC ghi khi báo giá còn nháp)
// =============================================================

export async function createQuote(orderId: string, place: RepairPlace, vendorId: string | null, note: string): Promise<string> {
  const r = unwrap<{ id: string }>(await supabase.from('repair_quotes')
    .insert({ order_id: orderId, code: '-', place, vendor_id: place === 'tram' ? null : vendorId, note: note || null })
    .select('id').single())
  return r.id
}
export async function deleteQuote(id: string): Promise<void> {
  unwrap(await supabase.from('repair_quotes').delete().eq('id', id))
}
export async function setQuoteFile(quoteId: string, fileId: string): Promise<void> {
  unwrap(await supabase.from('repair_quotes').update({ file_id: fileId }).eq('id', quoteId))
}
export type QuoteItemInput = Pick<QuoteItem, 'item_type' | 'part_id' | 'description' | 'position' | 'unit' | 'qty' | 'unit_price'
  | 'from_stock' | 'warranty_months' | 'warranty_km' | 'justification'>
export async function saveQuoteItem(quoteId: string, id: string | undefined, lineNo: number, p: QuoteItemInput): Promise<void> {
  if (id) unwrap(await supabase.from('repair_quote_items').update(p).eq('id', id))
  else unwrap(await supabase.from('repair_quote_items').insert({ ...p, quote_id: quoteId, line_no: lineNo }))
}
export async function deleteQuoteItem(id: string): Promise<void> {
  unwrap(await supabase.from('repair_quote_items').delete().eq('id', id))
}

// =============================================================
// File bằng chứng
// =============================================================

/** Nén → kiểm trùng SHA-256 → tải lên → ghi repair_files. Ảnh đã dùng ở phiếu khác bị từ chối. */
export async function uploadRepairFile(order: Pick<RepairOrder, 'id' | 'vehicle_id'>, kind: FileKind, file: File, itemId?: string | null): Promise<RepairFile> {
  const f = await compressImage(file)
  if (f.size > 5 * 1024 * 1024) throw new Error('File quá 5MB.')
  const sha256 = await sha256Hex(f)
  const dup = unwrap<{ id: string; repair_orders: { code: string } | null }[]>(await supabase.from('repair_files')
    .select('id, repair_orders(code)').eq('sha256', sha256).limit(1))
  if (dup.length) throw new Error(`Ảnh/file này đã dùng ở phiếu ${dup[0].repair_orders?.code ?? 'khác'} — không dùng lại.`)
  const path = repairFilePath(order.vehicle_id, order.id, f.name)
  const up = await supabase.storage.from(VEHICLE_BUCKET).upload(path, f, { contentType: f.type, upsert: false })
  if (up.error) throw up.error
  return unwrap<RepairFile>(await supabase.from('repair_files')
    .insert({ order_id: order.id, item_id: itemId ?? null, kind, storage_path: path, sha256, taken_at: new Date(file.lastModified || Date.now()).toISOString() })
    .select('*').single())
}

// =============================================================
// Phụ tùng + kho
// =============================================================

export async function listParts(includeDeleted = false): Promise<Part[]> {
  let q = supabase.from('parts').select('*').order('category').order('name')
  if (!includeDeleted) q = q.is('deleted_at', null)
  return unwrap<Part[]>(await q)
}
export async function savePart(id: string | undefined, p: Partial<Part>): Promise<void> {
  if (id) unwrap(await supabase.from('parts').update(p).eq('id', id))
  else unwrap(await supabase.from('parts').insert(p))
}
export async function fetchPartStock(): Promise<PartStock[]> {
  return (unwrap<PartStock[]>(await supabase.rpc('tms_part_stock')) ?? []).map(s => ({ ...s, on_hand: Number(s.on_hand) }))
}
export async function listStockMoves(limit = 200): Promise<StockMove[]> {
  return unwrap<StockMove[]>(await supabase.from('part_stock_moves').select('*').order('moved_at', { ascending: false }).limit(limit))
}
export async function insertStockMove(m: {
  part_id: string; move_type: 'nhap' | 'tra_lai' | 'dieu_chinh'; qty: number; unit_price?: number | null; vendor_id?: string | null
  invoice_no?: string | null; invoice_seller_tax?: string | null; invoice_date?: string | null; note?: string | null
}): Promise<void> {
  unwrap(await supabase.from('part_stock_moves').insert({ ...m, code: '-' }))
}
export async function fetchPartHistory(vehicleId: string): Promise<PartHistoryRow[]> {
  return unwrap<PartHistoryRow[]>(await supabase.rpc('tms_part_history', { p_vehicle: vehicleId })) ?? []
}
export async function fetchPriceHistory(partId: string): Promise<PriceHistoryRow[]> {
  return unwrap<PriceHistoryRow[]>(await supabase.rpc('tms_part_price_history', { p_part: partId })) ?? []
}
