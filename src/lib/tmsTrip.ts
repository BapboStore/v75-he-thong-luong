/**
 * TMS GĐ4 — phía cán bộ (v0.46): sự cố, xác nhận của khách (duyệt / bổ sung / miễn),
 * nhật ký chuyến (sự kiện, ảnh, chi phí) để xem trên trang Điều xe.
 */
import { supabase } from '@/lib/supabase'
import { compressImage, sha256Hex } from '@/lib/tmsFleet'

export const INCIDENT_LABEL: Record<string, string> = {
  hong_xe: 'Hỏng xe', tai_nan: 'Tai nạn', va_cham: 'Va chạm', khach_tre: 'Khách đến trễ', tac_duong: 'Tắc đường', khac: 'Khác',
}
export const EVENT_LABEL: Record<string, string> = {
  nhan_lenh: 'Nhận lệnh', tu_choi: 'Từ chối lệnh', kiem_tra_xe: 'Kiểm tra xe', bat_dau: 'Bắt đầu chuyến',
  check_in: 'Đến điểm', ban_giao: 'Km bàn giao', ket_thuc: 'Kết thúc chuyến', ghi_chu: 'Ghi chú',
}
export const EXPENSE_LABEL: Record<string, string> = {
  xang_dau: 'Xăng dầu', sac_dien: 'Sạc điện', cau_duong: 'Cầu đường', gui_xe: 'Gửi xe', luu_tru: 'Lưu trú',
  an_uong: 'Ăn uống', rua_xe: 'Rửa xe', sua_chua_nho: 'Sửa nhỏ', khac: 'Khác',
}
export const CONFIRM_STATUS_LABEL: Record<string, string> = {
  chua_co: 'Chưa có xác nhận', cho_kiem_tra: 'Chờ kiểm tra', da_xac_nhan: 'Đã xác nhận', cho_bo_sung: 'Chờ bổ sung',
  qua_han: 'Quá hạn bổ sung', mien: 'Được miễn',
}

export interface Incident {
  id: string; order_id: string; driver_id: string; vehicle_id: string | null; incident_type: string; description: string
  need_support: boolean; photo_ids: string[]; occurred_at: string; lat: number | null; lng: number | null
  status: 'mo' | 'dang_xu_ly' | 'da_xu_ly'; handled_note: string | null; trip_orders?: { code: string }
}
export interface Confirmation {
  id: string; order_id: string; method: 'ky_app' | 'phieu_giay' | 'xac_nhan_sau'; signer_name: string | null; signer_title: string | null
  signature_photo_id: string | null; paper_photo_id: string | null; confirmed_end_at: string | null; overtime_confirmed: boolean
  rating: number | null; occurred_at: string; review_status: 'hop_le' | 'cho_kiem_tra' | 'bi_tu_choi'; review_note: string | null
  created_by: string | null; trip_orders?: { code: string }
}
export interface MissingConfirm {
  id: string; code: string; actual_end_at: string | null; confirmation_status: string; confirmation_due_at: string | null; confirmation_note: string | null
}
export interface TripEvent {
  id: string; event_type: string; occurred_at: string; received_at: string; lat: number | null; lng: number | null
  distance_m: number | null; data: Record<string, unknown> | null; flag: string | null; driver_id: string; stop_id: string | null
}
export interface TripPhoto { id: string; kind: string; storage_path: string; taken_at: string; received_at: string; flag: string | null }
export interface TripExpense {
  id: string; expense_type: string; amount: number; quantity: number | null; unit: string | null; invoice_no: string | null
  seller_tax_code: string | null; photo_ids: string[]; occurred_at: string; status: string; flag: string | null; driver_id: string
}

export async function listOpenIncidents(): Promise<Incident[]> {
  const { data, error } = await supabase.from('trip_incidents').select('*, trip_orders(code)').neq('status', 'da_xu_ly')
    .order('received_at', { ascending: false }).limit(100)
  if (error) throw error
  return (data ?? []) as Incident[]
}

export async function handleIncident(id: string, status: Incident['status'], note: string): Promise<void> {
  const { error } = await supabase.rpc('tms_incident_handle', { p_id: id, p_status: status, p_note: note })
  if (error) throw error
}

export async function listPendingConfirmations(): Promise<Confirmation[]> {
  const { data, error } = await supabase.from('trip_confirmations').select('*, trip_orders(code)').eq('review_status', 'cho_kiem_tra')
    .order('received_at').limit(100)
  if (error) throw error
  return (data ?? []) as Confirmation[]
}

export async function listMissingConfirmations(): Promise<MissingConfirm[]> {
  const { data, error } = await supabase.from('trip_orders')
    .select('id, code, actual_end_at, confirmation_status, confirmation_due_at, confirmation_note')
    .eq('status', 'hoan_thanh').in('confirmation_status', ['chua_co', 'cho_bo_sung', 'qua_han'])
    .order('confirmation_due_at').limit(200)
  if (error) throw error
  return (data ?? []) as MissingConfirm[]
}

export async function reviewConfirmation(id: string, approve: boolean, note: string | null): Promise<void> {
  const { error } = await supabase.rpc('tms_confirmation_review', { p_id: id, p_approve: approve, p_note: note })
  if (error) throw error
}

export async function waiveConfirmation(orderId: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('tms_confirmation_waive', { p_order: orderId, p_reason: reason })
  if (error) throw error
}

/** KHKD bổ sung xác nhận (scan công văn / email xác nhận của khách) — chờ người khác kiểm tra. */
export async function addLateConfirmation(orderId: string, file: File, signer: string | null): Promise<void> {
  const f = await compressImage(file)
  if (!f.type.startsWith('image/')) throw new Error('Chọn ảnh (chụp / scan) của văn bản xác nhận.')
  const uuid = crypto.randomUUID()
  const path = `${orderId}/phieu_xac_nhan/${uuid}.jpg`
  const up = await supabase.storage.from('tms-trip-photos').upload(path, f, { contentType: f.type })
  if (up.error) throw up.error
  const { data: photoId, error: e1 } = await supabase.rpc('tms_driver_photo', {
    p_order: orderId, p_kind: 'phieu_xac_nhan', p_path: path, p_sha256: await sha256Hex(f),
    p_taken_at: new Date().toISOString(), p_lat: null, p_lng: null, p_client_uuid: uuid,
  })
  if (e1) throw e1
  const { error } = await supabase.rpc('tms_confirm_trip', {
    p_order: orderId, p_method: 'xac_nhan_sau', p_signer_name: signer, p_signer_title: null, p_signature_photo: null,
    p_paper_photo: photoId, p_confirmed_end_at: null, p_overtime: false, p_rating: null, p_comment: null,
    p_at: new Date().toISOString(), p_lat: null, p_lng: null, p_client_uuid: crypto.randomUUID(),
  })
  if (error) throw error
}

export async function getTripLog(orderId: string) {
  const [ev, ph, ex, inc, cf] = await Promise.all([
    supabase.from('trip_events').select('*').eq('order_id', orderId).order('occurred_at'),
    supabase.from('trip_photos').select('id, kind, storage_path, taken_at, received_at, flag').eq('order_id', orderId).order('taken_at'),
    supabase.from('trip_expenses').select('*').eq('order_id', orderId).is('deleted_at', null).order('occurred_at'),
    supabase.from('trip_incidents').select('*').eq('order_id', orderId).order('occurred_at'),
    supabase.from('trip_confirmations').select('*').eq('order_id', orderId).order('received_at'),
  ])
  for (const r of [ev, ph, ex, inc, cf]) if (r.error) throw r.error
  return {
    events: (ev.data ?? []) as TripEvent[], photos: (ph.data ?? []) as TripPhoto[], expenses: (ex.data ?? []) as TripExpense[],
    incidents: (inc.data ?? []) as Incident[], confirmations: (cf.data ?? []) as Confirmation[],
  }
}

const urlCache = new Map<string, string>()
export async function tripPhotoUrl(path: string): Promise<string> {
  const hit = urlCache.get(path)
  if (hit) return hit
  const { data, error } = await supabase.storage.from('tms-trip-photos').createSignedUrl(path, 3600)
  if (error) throw error
  urlCache.set(path, data.signedUrl)
  return data.signedUrl
}

export async function photoPathsByIds(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const { data, error } = await supabase.from('trip_photos').select('id, storage_path').in('id', ids)
  if (error) throw error
  return new Map((data ?? []).map(r => [r.id as string, r.storage_path as string]))
}
