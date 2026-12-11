/**
 * Module 10 — Quản lý tài sản & kiểm kê (v0.51, migration 064).
 * Kiểu dữ liệu, nhãn, hàm thuần (có test) và truy cập Supabase.
 * Thiết kế: docs/tai-san/THIET_KE.md
 */
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { compressImage } from '@/lib/tmsFleet'

// =============================================================
// Nhãn
// =============================================================
export const UNIT_LABEL = { TCHCKT: 'TCHC-KT', KHDV: 'KH-ĐV', KTDV: 'KT-DV' } as const
export const UNIT_FULL: Record<string, string> = {
  TCHCKT: 'Phòng Tổ chức Hành chính Kế toán', KHDV: 'Phòng Kế hoạch Điều vận', KTDV: 'Phòng Kỹ thuật Dịch vụ',
}
export type UnitCode = keyof typeof UNIT_LABEL
export const UNITS = Object.keys(UNIT_LABEL) as UnitCode[]

export const KIND_LABEL = { tscd_hh: 'TSCĐ hữu hình', tscd_vh: 'TSCĐ vô hình', ccdc: 'Công cụ dụng cụ' } as const
export type AssetKind = keyof typeof KIND_LABEL
export const FUNDING_LABEL = {
  nsnn: 'Ngân sách Nhà nước', quy_ptsn: 'Quỹ phát triển hoạt động sự nghiệp', dich_vu: 'Nguồn dịch vụ, tự chủ',
  vien_tro_dieu_chuyen: 'Viện trợ, điều chuyển', khac: 'Nguồn khác',
} as const
export type Funding = keyof typeof FUNDING_LABEL
export const ORIGIN_LABEL = { so_cu: 'Đã có trên sổ', mua_moi: 'Mua mới', nhan_dieu_chuyen: 'Nhận điều chuyển', thua_kiem_ke: 'Phát hiện thừa khi kiểm kê' } as const
export type Origin = keyof typeof ORIGIN_LABEL
export const STATUS_LABEL = { dang_dung: 'Đang sử dụng', nam_xuong: 'Đang nằm xưởng', tam_ngung: 'Tạm ngừng', cho_thanh_ly: 'Chờ thanh lý', da_giam: 'Đã ghi giảm' } as const
export type AssetStatus = keyof typeof STATUS_LABEL
export const DEP_LABEL = { hao_mon: 'Tính hao mòn', khau_hao: 'Trích khấu hao', hon_hop: 'Hỗn hợp (phân bổ)', khong_tinh: 'Không tính' } as const
export type DepMode = keyof typeof DEP_LABEL
export const MOVE_LABEL = { ghi_tang: 'Ghi tăng', ban_giao: 'Bàn giao người giữ', dieu_chuyen: 'Điều chuyển phòng', doi_nguyen_gia: 'Đổi nguyên giá', ghi_giam: 'Ghi giảm' } as const
export type MoveType = keyof typeof MOVE_LABEL
export const MOVE_STATUS_LABEL = { cho_duyet: 'Chờ duyệt', da_duyet: 'Đã duyệt', tu_choi: 'Từ chối', huy: 'Đã huỷ' } as const
export type MoveStatus = keyof typeof MOVE_STATUS_LABEL
export const REDUCE_LABEL: Record<string, string> = { thanh_ly: 'Thanh lý', dieu_chuyen_ngoai: 'Điều chuyển ra ngoài đơn vị', mat_huy_hoai: 'Mất, huỷ hoại', khac: 'Khác' }
export const INV_STATUS_LABEL = { chuan_bi: 'Chuẩn bị', dang_kiem_ke: 'Đang kiểm kê', doi_soat: 'Đối soát & ký chốt', da_khoa: 'Đã khoá kỳ', huy: 'Đã huỷ' } as const
export type InvStatus = keyof typeof INV_STATUS_LABEL
export const RESULT_LABEL = { tot: 'Đang sử dụng tốt', cong_tac: 'Đang đi công tác xa', nam_xuong: 'Đang nằm xưởng', sai_vi_tri: 'Sai vị trí', hong: 'Hư hỏng / Đề nghị ghi giảm', khong_thay: 'Không tìm thấy' } as const
export type InvResult = keyof typeof RESULT_LABEL
export const SETTLE_LABEL = { giu_lai: 'Giữ lại trên sổ', cho_quyet_dinh: 'Chờ quyết định thanh lý', ghi_giam: 'Ghi giảm' } as const
export type Settle = keyof typeof SETTLE_LABEL
export const DUTY_LABEL = { chu_tich: 'Chủ tịch Hội đồng', to_truong: 'Tổ trưởng', thu_ky: 'Thư ký', uy_vien: 'Uỷ viên' } as const
export type Duty = keyof typeof DUTY_LABEL
export const SERVICE_LABEL = { bao_hong: 'Báo hỏng', bao_duong: 'Bảo dưỡng', sua_chua: 'Sửa chữa', nang_cap: 'Nâng cấp, sửa chữa lớn' } as const
export type ServiceKind = keyof typeof SERVICE_LABEL
export const SERVICE_STATUS_LABEL = { moi: 'Mới', dang_xu_ly: 'Đang xử lý', xong: 'Xong', huy: 'Huỷ' } as const
export const FILE_LABEL: Record<string, string> = {
  dang_ky_xe: 'Đăng ký xe', dang_kiem: 'Đăng kiểm', hoa_don: 'Hoá đơn', quyet_dinh: 'Quyết định giao', bien_ban: 'Biên bản bàn giao', anh: 'Ảnh', khac: 'Khác',
}
export const ROLE_LABEL = { bgd: 'Ban Giám đốc', quan_tri: 'Quản trị tài sản (TCHC-KT)', truong_phong: 'Trưởng phòng', can_bo: 'Cán bộ theo dõi' } as const
export type AssetRole = keyof typeof ROLE_LABEL

// =============================================================
// Kiểu
// =============================================================
export interface Category {
  id: string; code: string; name: string; group_name: string; kind: AssetKind; default_unit: UnitCode | null; uom: string
  life_years: number | null; rate_percent: number | null; legal_ref: string | null; is_vehicle: boolean; needs_tech: boolean; is_active: boolean; sort_order: number
}
export interface Asset {
  id: string; code: string; qr_token: string; name: string; category_id: string; category_code: string; category_name: string; group_name: string
  kind: AssetKind; unit_code: UnitCode; location: string | null; holder_employee_id: string | null; holder_name: string | null
  quantity: number; uom: string; brand: string | null; model: string | null; serial_no: string | null; country: string | null; made_year: number | null
  origin: Origin; funding: Funding; acquired_date: string | null; in_use_date: string | null
  original_cost: number; accum: number; residual: number
  dep_mode: DepMode; life_years: number | null; rate_percent: number | null; business_percent: number
  opening_accum: number | null; opening_year: number | null; is_transition: boolean; life_extended: boolean
  status: AssetStatus; status_note: string | null; reduced_date: string | null; note: string | null; created_at: string
  is_vehicle: boolean; needs_tech: boolean; vehicle_id: string | null; plate_number: string | null; vin: string | null; engine_no: string | null; seat_count: number | null
  dk_expiry: string | null; tnds_expiry: string | null; vc_expiry: string | null; fuel_norm: number | null; odometer_km: number | null; next_service_date: string | null
}
export interface Movement {
  id: string; code: string; asset_id: string; asset_code: string; asset_name: string; unit_code: UnitCode; needs_tech: boolean
  move_type: MoveType; status: MoveStatus; from_unit: UnitCode | null; to_unit: UnitCode | null; from_holder_name: string | null; to_holder_name: string | null
  old_cost: number | null; new_cost: number | null; reduce_kind: string | null; decision_no: string | null; decision_date: string | null; effective_date: string
  reason: string | null; session_id: string | null; tech_name: string | null; tech_at: string | null; tech_note: string | null
  requested_by: string | null; requested_name: string | null; requested_at: string; decided_name: string | null; decided_at: string | null; decide_note: string | null
}
export interface AssetFile { id: string; asset_id: string; doc_type: string; file_name: string; storage_path: string; uploaded_at: string }
export interface ServiceLog {
  id: string; asset_id: string; kind: ServiceKind; status: keyof typeof SERVICE_STATUS_LABEL; log_date: string; description: string; cost: number | null
  vendor: string | null; odometer_km: number | null; next_due_date: string | null; result_note: string | null; created_at: string
}
export interface Person { employee_id: string; user_id: string | null; ho_ten: string; chuc_vu: string | null; dept_name: string | null; unit_code: UnitCode | null }
export interface RoleRow { id: string; user_id: string; ho_ten: string; dept_name: string | null; role: AssetRole; unit_code: UnitCode | null }
export interface AssetAccess { is_admin: boolean; roles: { role: AssetRole; unit_code: UnitCode | null }[]; is_member: boolean; is_holder: boolean }
export interface DepYear { year: number; status: 'nhap' | 'da_chot'; calculated_at: string | null; closed_at: string | null }
export interface DepEntry {
  year: number; asset_id: string; unit_code: UnitCode; code: string; name: string; category_name: string; kind: AssetKind; funding: Funding; dep_mode: DepMode
  cost: number; rate_percent: number | null; life_years: number | null; accum_begin: number; hao_mon: number; khau_hao: number; accum_end: number; residual: number
  note: string | null; issue: string | null
}
export interface InvSession {
  id: string; code: string; name: string; year: number; count_date: string; start_date: string; end_date: string; decision_no: string | null; decision_date: string | null
  status: InvStatus; note: string | null; cancel_reason: string | null; snapshot_at: string | null; locked_at: string | null
}
export interface InvMember { id?: string; user_id: string | null; full_name: string; position: string | null; duty: Duty; unit_code: UnitCode | null }
export interface InvRow {
  asset_id: string; is_added: boolean; unit_code: UnitCode; code: string; name: string; category_name: string; group_name: string; kind: AssetKind; uom: string
  quantity: number; original_cost: number; accum: number; funding: Funding; origin: Origin; location: string | null; holder_name: string | null; plate_number: string | null
  is_vehicle: boolean; needs_tech: boolean; pre_mark: InvResult | null; pre_mark_note: string | null
  record_id: string | null; result: InvResult | null; counted_qty: number | null; found_location: string | null; odometer_km: number | null; odometer_warn: string | null
  photo_path: string | null; note: string | null; via_qr: boolean | null; counted_name: string | null; counted_at: string | null
  tech_ok: boolean | null; tech_note: string | null; tech_name: string | null; tech_at: string | null; settle: Settle | null; settle_note: string | null
  move_id: string | null; move_status: MoveStatus | null; is_removed: boolean
}
export type InvTotals = Record<'dau_ky_n' | 'dau_ky_ng' | 'tang_n' | 'tang_ng' | 'giam_n' | 'giam_ng' | 'cuoi_ky_n' | 'cuoi_ky_ng' | 'cuoi_ky_cl'
  | 'da_kiem' | 'chua_kiem' | 'hong' | 'thieu' | 'sai_vi_tri' | 'thua' | 'cho_xu_ly' | 'cho_ky_thuat' | 'cho_duyet', number>
export interface InvSignature { signer_name: string; signed_at: string; client_ip: string | null; data_hash: string }
export interface InvOverview { units: { unit_code: UnitCode; totals: InvTotals; signature: InvSignature | null }[]; total: InvTotals; bgd: InvSignature | null }
export interface ScanInfo {
  asset_id: string; code: string; name: string; category_name: string; is_vehicle: boolean; kind: AssetKind; unit_code: UnitCode; location: string | null; holder_name: string | null
  quantity: number; uom: string; status: AssetStatus; status_note: string | null; brand: string | null; model: string | null; plate_number: string | null; odometer_km: number | null
  dk_expiry: string | null; tnds_expiry: string | null; session_id: string | null; session_name: string | null; can_count: boolean; signed: boolean; in_session: boolean
  pre_mark: InvResult | null; pre_mark_note: string | null
  record: { result: InvResult; counted_qty: number; found_location: string | null; odometer_km: number | null; note: string | null; counted_at: string; counted_name: string; photo_path: string | null } | null
}

// =============================================================
// Hàm thuần
// =============================================================
/** Đường dẫn in trong QR — luôn là tên miền thật để tem in ra dùng được ở mọi máy. */
export const QR_BASE = 'https://v75.io.vn/ts/'

/** Nội dung quét được (URL tem, mã ngẫu nhiên, hoặc mã tài sản gõ tay) → khoá tra cứu; null = không phải tem V75. */
export function parseQr(text: string): string | null {
  const s = text.trim()
  const url = /\/ts\/([a-z0-9]{12})\/?$/i.exec(s)
  if (url) return url[1].toLowerCase()
  if (/^https?:/i.test(s)) return null
  return /^[a-z0-9][a-z0-9-]{2,30}$/i.test(s) ? s : null
}

export function hasRole(a: AssetAccess | null, role: AssetRole, unit?: UnitCode | null): boolean {
  if (!a) return false
  if (role === 'quan_tri' && a.is_admin) return true
  return a.roles.some(r => r.role === role && (!unit || !r.unit_code || r.unit_code === unit))
}
export const inUnit = (a: AssetAccess | null, unit: UnitCode) => hasRole(a, 'truong_phong', unit) || hasRole(a, 'can_bo', unit)
export const isAssetStaff = (a: AssetAccess | null) => !!a && (a.is_admin || a.roles.length > 0)

export type DueLevel = 'expired' | 'urgent' | 'soon' | 'warn'
export const DUE_LABEL: Record<DueLevel, string> = { expired: 'Quá hạn', urgent: 'Còn ≤ 7 ngày', soon: 'Còn ≤ 15 ngày', warn: 'Còn ≤ 30 ngày' }
export interface DueItem { asset: Asset; what: string; date: string; days: number; level: DueLevel }

/** Cảnh báo đăng kiểm, bảo hiểm, bảo dưỡng trong 30 ngày tới (gần nhất trước). */
export function dueItems(assets: Asset[], today: string): DueItem[] {
  const t = Date.parse(today)
  const out: DueItem[] = []
  for (const a of assets) {
    if (a.status === 'da_giam' || a.status === 'cho_thanh_ly') continue
    const list: [string, string | null][] = [['Đăng kiểm', a.dk_expiry], ['Bảo hiểm TNDS', a.tnds_expiry], ['Bảo hiểm vật chất', a.vc_expiry], ['Bảo dưỡng', a.next_service_date]]
    for (const [what, date] of list) {
      if (!date) continue
      const days = Math.round((Date.parse(date) - t) / 86_400_000)
      if (days > 30) continue
      out.push({ asset: a, what, date, days, level: days < 0 ? 'expired' : days <= 7 ? 'urgent' : days <= 15 ? 'soon' : 'warn' })
    }
  }
  return out.sort((x, y) => x.days - y.days)
}

export interface SumRow { key: string; n: number; cost: number; residual: number }
export function sumBy(assets: Asset[], key: (a: Asset) => string): SumRow[] {
  const m = new Map<string, SumRow>()
  for (const a of assets) {
    const k = key(a)
    const r = m.get(k) ?? { key: k, n: 0, cost: 0, residual: 0 }
    r.n += 1; r.cost += Number(a.original_cost); r.residual += Number(a.residual)
    m.set(k, r)
  }
  return [...m.values()]
}

/** Chênh lệch kiểm kê cần giải trình của 1 dòng; rỗng = khớp sổ. */
export function variances(r: InvRow): string[] {
  const v: string[] = []
  if (r.is_added && r.origin === 'thua_kiem_ke') v.push('Thừa')
  if (r.result === 'khong_thay') v.push('Thiếu')
  else if (r.result && Number(r.counted_qty) < Number(r.quantity)) v.push(`Thiếu ${Number(r.quantity) - Number(r.counted_qty)} ${r.uom}`)
  if (r.result === 'sai_vi_tri') v.push('Sai vị trí')
  if (r.odometer_warn) v.push('Km bất thường')
  return v
}

export const num = (s: string) => {
  const t = s.trim()
  if (!t) return null
  const n = Number(t.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}
/** Số từ CSDL → chuỗi cho ô nhập (dấu phẩy thập phân, để num() không hiểu 6.667 là 6667). */
export const numText = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v))
export const vnd = (n: number | null | undefined) => (n === null || n === undefined ? '' : Math.round(Number(n)).toLocaleString('vi-VN'))
export const dmy = (s: string | null | undefined) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '')
export const dt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }) : '')
export const isoToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })

export function assetError(e: unknown, fallback = 'Có lỗi, thử lại.'): string {
  const err = e as { code?: string; message?: string } | null
  const m = err?.message ?? ''
  if (err?.code === '23505') {
    if (m.includes('plate')) return 'Biển số này đã có ở tài sản khác.'
    if (m.includes('pending')) return 'Tài sản đang có phiếu cùng loại chờ duyệt.'
    if (m.includes('asset_user_roles')) return 'Người này đã có vai trò đó.'
    return 'Mã bị trùng với bản ghi đã có.'
  }
  if (err?.code === '23514') {
    if (m.includes('opening')) return 'Hao mòn luỹ kế phải kèm năm và không lớn hơn nguyên giá.'
    return 'Dữ liệu chưa hợp lệ, kiểm tra lại các ô số và ngày.'
  }
  if (err?.code === '42501' && /row-level|permission denied/.test(m)) return 'Bạn không có quyền thực hiện thao tác này.'
  if (/fetch|network/i.test(m)) return 'Mất kết nối mạng. Thử lại khi có mạng.'
  return m || fallback
}

// =============================================================
// Truy cập dữ liệu
// =============================================================
async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}
/** RPC trả nhiều dòng: PostgREST cắt ở 1000 dòng nên đọc từng trang. */
async function rpcAll<T>(fn: string, args?: Record<string, unknown>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await supabase.rpc(fn, args).range(i, i + 999)
    if (error) throw error
    out.push(...(data as T[]))
    if ((data as T[]).length < 1000) return out
  }
}

let cache: { key: string; value: Promise<AssetAccess> } | null = null
export const invalidateAssetAccess = () => { cache = null }
export function useAssetAccess(userId: string | undefined): AssetAccess | null {
  const [a, setA] = useState<AssetAccess | null>(null)
  useEffect(() => {
    if (!userId) { setA(null); return }
    if (!cache || cache.key !== userId) {
      cache = { key: userId, value: rpc<AssetAccess>('asset_my_context') }
      cache.value.catch(() => { cache = null })
    }
    let alive = true
    cache.value.then(v => { if (alive) setA(v) }).catch(() => { if (alive) setA({ is_admin: false, roles: [], is_member: false, is_holder: false }) })
    return () => { alive = false }
  }, [userId])
  return a
}

export const listAssets = () => rpcAll<Asset>('asset_list')
export async function listCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from('asset_categories').select('*').order('sort_order').order('code')
  if (error) throw error
  return data as Category[]
}
export async function saveCategory(id: string | null, c: Partial<Category>): Promise<void> {
  const { error } = id ? await supabase.from('asset_categories').update(c).eq('id', id) : await supabase.from('asset_categories').insert(c)
  if (error) throw error
}
export const listPeople = () => rpc<Person[]>('asset_people')
export const saveAsset = (p: Record<string, unknown>) => rpc<string>('asset_save', { p })
export const deleteAsset = (id: string) => rpc<void>('asset_delete', { p_id: id })
export const updateVehicle = (id: string, p: Record<string, unknown>) => rpc<void>('asset_vehicle_update', { p_asset: id, p })
export const setAssetStatus = (id: string, s: AssetStatus, note: string) => rpc<void>('asset_set_status', { p_asset: id, p_status: s, p_note: note })

export const listMovements = (asset?: string) => rpc<Movement[]>('asset_move_list', { p_asset: asset ?? null })
export const requestMove = (asset: string, type: MoveType, p: Record<string, unknown>) => rpc<string>('asset_move_request', { p_asset: asset, p_type: type, p })
export const decideMove = (id: string, ok: boolean, note: string) => rpc<void>('asset_move_decide', { p_move: id, p_approve: ok, p_note: note })
export const cancelMove = (id: string) => rpc<void>('asset_move_cancel', { p_move: id })
export const techConfirmMove = (id: string, note: string) => rpc<void>('asset_move_tech_confirm', { p_move: id, p_note: note })

export async function listService(asset?: string): Promise<ServiceLog[]> {
  let q = supabase.from('asset_service_logs').select('*').order('log_date', { ascending: false }).order('created_at', { ascending: false }).limit(500)
  q = asset ? q.eq('asset_id', asset) : q.in('status', ['moi', 'dang_xu_ly'])
  const { data, error } = await q
  if (error) throw error
  return data as ServiceLog[]
}
export const saveService = (id: string | null, asset: string, p: Record<string, unknown>) => rpc<string>('asset_service_save', { p_id: id, p_asset: asset, p })

const BUCKET = 'asset-docs'
export async function listFiles(asset: string): Promise<AssetFile[]> {
  const { data, error } = await supabase.from('asset_files').select('*').eq('asset_id', asset).order('uploaded_at', { ascending: false })
  if (error) throw error
  return data as AssetFile[]
}
export async function uploadAssetFile(asset: string, docType: string, file: File): Promise<void> {
  const f = await compressImage(file)
  if (f.size > 15 * 1024 * 1024) throw new Error('File quá 15 MB.')
  if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.type)) throw new Error('Chỉ nhận ảnh JPG, PNG, WEBP hoặc PDF.')
  const ext = f.type === 'application/pdf' ? 'pdf' : f.type.split('/')[1].replace('jpeg', 'jpg')
  const path = `${asset}/${crypto.randomUUID()}.${ext}`
  const up = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type })
  if (up.error) throw up.error
  const { error } = await supabase.from('asset_files').insert({ asset_id: asset, doc_type: docType, file_name: file.name.slice(0, 255), storage_path: path, file_size: f.size })
  if (error) throw error
}
export async function removeAssetFile(f: AssetFile): Promise<void> {
  const { error } = await supabase.from('asset_files').delete().eq('id', f.id)
  if (error) throw error
  await supabase.storage.from(BUCKET).remove([f.storage_path])
}
export async function fileUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600)
  if (error) throw error
  return data.signedUrl
}

export async function listDepYears(): Promise<DepYear[]> {
  const { data, error } = await supabase.from('asset_dep_years').select('*').order('year', { ascending: false })
  if (error) throw error
  return data as DepYear[]
}
export async function listDepEntries(year: number): Promise<DepEntry[]> {
  const out: DepEntry[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await supabase.from('asset_dep_entries').select('*').eq('year', year).order('unit_code').order('code').range(i, i + 999)
    if (error) throw error
    out.push(...(data as DepEntry[]))
    if (data.length < 1000) return out
  }
}
export const calcDep = (year: number) => rpc<number>('asset_dep_calculate', { p_year: year })
export const closeDep = (year: number) => rpc<void>('asset_dep_close', { p_year: year })
export const reopenDep = (year: number, reason: string) => rpc<void>('asset_dep_reopen', { p_year: year, p_reason: reason })

export const listRoles = () => rpc<RoleRow[]>('asset_roles_list')
export async function addRole(user_id: string, role: AssetRole, unit_code: UnitCode | null): Promise<void> {
  const { error } = await supabase.from('asset_user_roles').insert({ user_id, role, unit_code })
  if (error) throw error
}
export async function removeRole(id: string): Promise<void> {
  const { error } = await supabase.from('asset_user_roles').delete().eq('id', id)
  if (error) throw error
}

export async function listSessions(): Promise<InvSession[]> {
  const { data, error } = await supabase.from('asset_inv_sessions').select('*').order('created_at', { ascending: false })
  if (error) throw error
  return data as InvSession[]
}
export async function listMembers(session: string): Promise<InvMember[]> {
  const { data, error } = await supabase.from('asset_inv_members').select('*').eq('session_id', session).order('sort_order')
  if (error) throw error
  return data as InvMember[]
}
export const saveSession = (id: string | null, p: Record<string, unknown>) => rpc<string>('asset_inv_save', { p_id: id, p })
export const startSession = (id: string) => rpc<number>('asset_inv_start', { p_session: id })
export const invRows = (id: string) => rpcAll<InvRow>('asset_inv_rows', { p_session: id })
export const invOverview = (id: string) => rpc<InvOverview>('asset_inv_overview', { p_session: id })
export const invPremark = (s: string, a: string, mark: InvResult | null, note: string) => rpc<void>('asset_inv_premark', { p_session: s, p_asset: a, p_mark: mark, p_note: note })
export const invStep = (s: string, step: InvStatus, reason?: string) => rpc<void>('asset_inv_set_step', { p_session: s, p_step: step, p_reason: reason ?? null })
export const invTech = (s: string, a: string, ok: boolean, note: string) => rpc<void>('asset_inv_tech', { p_session: s, p_asset: a, p_ok: ok, p_note: note })
export const invSettle = (s: string, assets: string[], settle: Settle, p: Record<string, unknown>) =>
  rpc<number>('asset_inv_settle_rows', { p_session: s, p_assets: assets, p_settle: settle, p })
export const invSign = (s: string, unit: UnitCode | null) => rpc<void>('asset_inv_sign', { p_session: s, p_unit: unit })
export const invUnsign = (s: string, unit: UnitCode, reason: string) => rpc<void>('asset_inv_unsign', { p_session: s, p_unit: unit, p_reason: reason })
export const scanAsset = (token: string) => rpc<ScanInfo | null>('asset_scan', { p_token: token })
export const invRecord = (s: string, a: string, p: Record<string, unknown>) => rpc<{ id: string; warn: string | null }>('asset_inv_record', { p_session: s, p_asset: a, p })
export async function uploadInvPhoto(session: string, blob: Blob): Promise<string> {
  const path = `kiem-ke/${session}/${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw error
  return path
}
