/**
 * TMS GĐ2A — Kỹ thuật xe (v0.44, migration 044): giấy tờ xe, bảo dưỡng,
 * số km, định mức nhiên liệu, trạng thái kỹ thuật, cảnh báo.
 * Thiết kế: docs/tms/GD2A_giay_to_bao_duong.md
 */
import { supabase } from '@/lib/supabase'

// =============================================================
// Kiểu + nhãn
// =============================================================

export const DOC_TYPE_LABEL = {
  dang_ky: 'Giấy đăng ký xe',
  dang_kiem: 'Đăng kiểm',
  bh_tnds: 'Bảo hiểm TNDS',
  bh_vat_chat: 'Bảo hiểm vật chất',
  phu_hieu: 'Phù hiệu',
  gsht: 'Thiết bị giám sát hành trình',
  phi_duong_bo: 'Phí sử dụng đường bộ',
  khac: 'Giấy tờ khác',
} as const
export type DocType = keyof typeof DOC_TYPE_LABEL
/** Loại giấy tờ không bắt buộc có hạn (khớp CHECK trong DB). */
export const DOC_NO_EXPIRY: DocType[] = ['dang_ky', 'khac']

export const TECH_STATUS_LABEL = {
  san_sang: 'Sẵn sàng', bao_duong: 'Bảo dưỡng', sua_chua: 'Sửa chữa', cho_dang_kiem: 'Chờ đăng kiểm',
} as const
export type TechStatus = keyof typeof TECH_STATUS_LABEL

export const AVAILABILITY_LABEL: Record<string, string> = {
  san_sang: 'Sẵn sàng', bi_chan: 'Bị chặn', sua_chua: 'Sửa chữa', bao_duong: 'Bảo dưỡng',
  cho_dang_kiem: 'Chờ đăng kiểm', ngung: 'Ngừng', dang_chay: 'Đang chạy',
}

export const ODO_SOURCE_LABEL = {
  nhap_tay: 'Nhập tay', bao_duong: 'Bảo dưỡng', dang_kiem: 'Đăng kiểm', lai_xe: 'Lái xe', gps: 'GPS',
} as const

export const ALERT_TYPE_LABEL = {
  vehicle_doc: 'Giấy tờ xe', maintenance: 'Bảo dưỡng', driver_license: 'Bằng lái',
  driver_health: 'Khám sức khoẻ', contract: 'Hợp đồng', vendor_contract: 'HĐ nhà xe', repair: 'Sửa chữa',
} as const
export const ALERT_LEVEL_LABEL = {
  expired: 'Quá hạn', missing: 'Chưa có', urgent: '≤ 7 ngày', soon: '≤ 15 ngày', warn: '≤ 30 ngày',
} as const
export type AlertLevel = keyof typeof ALERT_LEVEL_LABEL
export const ALERT_LEVEL_ORDER: Record<AlertLevel, number> = { expired: 0, missing: 1, urgent: 2, soon: 3, warn: 4 }

export interface FleetStatusRow {
  vehicle_id: string; availability: string; current_km: number | null; blocks: string[]; warnings: string[]
}
export interface VehicleDoc {
  id: string; vehicle_id: string; doc_type: DocType; doc_no: string | null; issuer: string | null
  issued_date: string | null; valid_from: string | null; expiry_date: string | null; amount: number | null
  file_path: string | null; file_sha256: string | null; note: string | null; created_at: string
}
export interface MaintenanceLevel { id: string; code: string; name: string; rank: number; interval_km: number | null; interval_months: number | null; checklist: string | null }
export interface MaintenancePlan {
  id: string; vehicle_id: string; level_id: string; interval_km: number | null; interval_months: number | null
  last_done_date: string | null; last_done_km: number | null; next_due_date: string | null; next_due_km: number | null
}
export interface MaintenanceRecord {
  id: string; code: string; vehicle_id: string; level_id: string; done_date: string; odometer_km: number
  workshop: string | null; cost: number | null; file_path: string | null; note: string | null
}
export interface OdometerReading {
  id: string; vehicle_id: string; reading_km: number; read_at: string; source: keyof typeof ODO_SOURCE_LABEL
  photo_path: string | null; is_reset: boolean; is_anomaly: boolean; anomaly_note: string | null; note: string | null
}
export interface FuelNorm {
  id: string; vehicle_id: string; effective_from: string; liters_per_100km: number | null; kwh_per_100km: number | null
  basis: string | null; decision_no: string | null; approved_by: string | null; approved_at: string | null
}
export interface TmsAlert {
  id: string; alert_type: keyof typeof ALERT_TYPE_LABEL; level: AlertLevel; message: string
  vehicle_id: string | null; driver_id: string | null; due_date: string | null
  created_at: string; acknowledged_at: string | null
}

// =============================================================
// Hàm thuần
// =============================================================

/** Phần trăm lệch của định mức so với trung bình xe cùng loại (null nếu không đủ dữ liệu). */
export function normDeviation(value: number, peers: number[]): number | null {
  const others = peers.filter(v => v > 0)
  if (others.length === 0) return null
  const avg = others.reduce((s, v) => s + v, 0) / others.length
  return Math.round(((value - avg) / avg) * 100)
}

/** Còn bao nhiêu km / ngày tới hạn bảo dưỡng (âm = quá). */
export function planRemaining(p: Pick<MaintenancePlan, 'next_due_date' | 'next_due_km'>, currentKm: number | null, today: Date) {
  let days: number | null = null
  if (p.next_due_date) {
    const [y, m, d] = p.next_due_date.split('-').map(Number)
    days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000)
  }
  const km = p.next_due_km !== null && currentKm !== null ? Math.round(p.next_due_km - currentKm) : null
  return { days, km }
}

/** Đường dẫn file trong bucket tms-vehicle-docs: <xe>/<loại>/<uuid>.<đuôi> (policy kiểm thư mục đầu). */
export function vehicleFilePath(vehicleId: string, kind: string, fileName: string): string {
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(fileName)?.[1] ?? 'bin').toLowerCase()
  return `${vehicleId}/${kind}/${crypto.randomUUID()}.${ext}`
}

// =============================================================
// File: nén ảnh + SHA-256 + upload
// =============================================================

export const VEHICLE_BUCKET = 'tms-vehicle-docs'

/** Ảnh → JPEG cạnh dài ≤ 1600px chất lượng 0.72 (~150–300KB); PDF giữ nguyên. */
export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) return file
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.72))
  if (!blob || blob.size >= file.size) return file
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

/** Nén (nếu ảnh) → upload → trả { path, sha256 }. */
export async function uploadVehicleFile(vehicleId: string, kind: string, file: File): Promise<{ path: string; sha256: string }> {
  const f = await compressImage(file)
  if (f.size > 5 * 1024 * 1024) throw new Error('File quá 5MB.')
  const path = vehicleFilePath(vehicleId, kind, f.name)
  const sha256 = await sha256Hex(f)
  const { error } = await supabase.storage.from(VEHICLE_BUCKET).upload(path, f, { contentType: f.type, upsert: false })
  if (error) throw error
  return { path, sha256 }
}

export async function vehicleFileUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(VEHICLE_BUCKET).createSignedUrl(path, 3600)
  if (error) throw error
  return data.signedUrl
}

// =============================================================
// Truy cập dữ liệu
// =============================================================

export async function fetchFleetStatus(): Promise<FleetStatusRow[]> {
  const { data, error } = await supabase.rpc('tms_fleet_status')
  if (error) throw error
  return (data ?? []) as FleetStatusRow[]
}

export async function setTechStatus(vehicleId: string, status: TechStatus, note: string): Promise<void> {
  const { error } = await supabase.rpc('tms_vehicle_set_tech_status', { p_vehicle: vehicleId, p_status: status, p_note: note })
  if (error) throw error
}

export async function listVehicleDocs(vehicleId: string): Promise<VehicleDoc[]> {
  const { data, error } = await supabase.from('vehicle_documents').select('*').eq('vehicle_id', vehicleId)
    .is('deleted_at', null).order('doc_type').order('expiry_date', { ascending: false, nullsFirst: true })
  if (error) throw error
  return (data ?? []) as VehicleDoc[]
}

export async function saveVehicleDoc(id: string | undefined, d: Partial<VehicleDoc>): Promise<void> {
  const { error } = id
    ? await supabase.from('vehicle_documents').update(d).eq('id', id)
    : await supabase.from('vehicle_documents').insert(d)
  if (error) throw error
}

export async function deleteVehicleDoc(id: string): Promise<void> {
  const { error } = await supabase.from('vehicle_documents').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}

export async function insertVehicleDocs(rows: Partial<VehicleDoc>[]): Promise<{ ok: number; errors: { code: string; message: string }[] }> {
  let ok = 0
  const errors: { code: string; message: string }[] = []
  for (const r of rows) {
    const { error } = await supabase.from('vehicle_documents').insert(r)
    if (error) errors.push({ code: `${r.doc_type ?? ''} ${r.doc_no ?? ''}`.trim(), message: error.message })
    else ok++
  }
  return { ok, errors }
}

export async function listMaintenanceLevels(): Promise<MaintenanceLevel[]> {
  const { data, error } = await supabase.from('maintenance_levels').select('*').is('deleted_at', null).order('rank')
  if (error) throw error
  return (data ?? []) as MaintenanceLevel[]
}

export async function listPlans(vehicleId?: string): Promise<MaintenancePlan[]> {
  let q = supabase.from('vehicle_maintenance_plans').select('*')
  if (vehicleId) q = q.eq('vehicle_id', vehicleId)
  const { data, error } = await q
  if (error) throw error
  return (data ?? []) as MaintenancePlan[]
}

export async function savePlan(id: string | undefined, p: Partial<MaintenancePlan>): Promise<void> {
  const { error } = id
    ? await supabase.from('vehicle_maintenance_plans').update(p).eq('id', id)
    : await supabase.from('vehicle_maintenance_plans').insert(p)
  if (error) throw error
}

/** Tạo kế hoạch mọi cấp cho các xe V75 chưa có (mốc trống — BDSC điền lần làm gần nhất). */
export async function applyStandardPlans(vehicleIds: string[], levels: MaintenanceLevel[]): Promise<number> {
  const existing = await listPlans()
  const have = new Set(existing.map(p => `${p.vehicle_id}:${p.level_id}`))
  const rows = vehicleIds.flatMap(v => levels.filter(l => !have.has(`${v}:${l.id}`))
    .map(l => ({ vehicle_id: v, level_id: l.id, interval_km: l.interval_km, interval_months: l.interval_months })))
  if (rows.length === 0) return 0
  const { error } = await supabase.from('vehicle_maintenance_plans').insert(rows)
  if (error) throw error
  return rows.length
}

export async function listMaintenanceRecords(vehicleId: string): Promise<MaintenanceRecord[]> {
  const { data, error } = await supabase.from('maintenance_records').select('*').eq('vehicle_id', vehicleId)
    .is('deleted_at', null).order('done_date', { ascending: false })
  if (error) throw error
  return (data ?? []) as MaintenanceRecord[]
}

export async function insertMaintenanceRecord(r: Partial<MaintenanceRecord> & { file_sha256?: string | null }): Promise<void> {
  const { error } = await supabase.from('maintenance_records').insert(r)
  if (error) throw error
}

export async function nextMaintenanceCode(year: number): Promise<string> {
  const prefix = `BD-${year}-`
  const { data } = await supabase.from('maintenance_records').select('code').like('code', `${prefix}%`)
  const max = (data ?? []).reduce((m, r) => Math.max(m, Number(String(r.code).slice(prefix.length)) || 0), 0)
  return prefix + String(max + 1).padStart(4, '0')
}

export async function listOdometer(vehicleId: string, limit = 50): Promise<OdometerReading[]> {
  const { data, error } = await supabase.from('odometer_readings').select('*').eq('vehicle_id', vehicleId)
    .order('read_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data ?? []) as OdometerReading[]
}

export async function insertOdometer(r: Partial<OdometerReading> & { photo_sha256?: string | null }): Promise<void> {
  const { error } = await supabase.from('odometer_readings').insert(r)
  if (error) throw error
}

export async function listFuelNorms(vehicleId?: string): Promise<FuelNorm[]> {
  let q = supabase.from('vehicle_fuel_norms').select('*').is('deleted_at', null)
  if (vehicleId) q = q.eq('vehicle_id', vehicleId)
  const { data, error } = await q.order('effective_from', { ascending: false })
  if (error) throw error
  return (data ?? []) as FuelNorm[]
}

export async function saveFuelNorm(id: string | undefined, n: Partial<FuelNorm>): Promise<void> {
  const { error } = id
    ? await supabase.from('vehicle_fuel_norms').update(n).eq('id', id)
    : await supabase.from('vehicle_fuel_norms').insert(n)
  if (error) throw error
}

export async function deleteFuelNorm(id: string): Promise<void> {
  const { error } = await supabase.from('vehicle_fuel_norms').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  if (error) throw error
}

export async function approveFuelNorm(id: string): Promise<void> {
  const { error } = await supabase.rpc('tms_fuel_norm_approve', { p_id: id })
  if (error) throw error
}

export async function listOpenAlerts(): Promise<TmsAlert[]> {
  const { data, error } = await supabase.from('tms_alerts')
    .select('id, alert_type, level, message, vehicle_id, driver_id, due_date, created_at, acknowledged_at')
    .is('resolved_at', null).order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  return ((data ?? []) as TmsAlert[])
    .sort((a, b) => ALERT_LEVEL_ORDER[a.level] - ALERT_LEVEL_ORDER[b.level] || (a.due_date ?? '').localeCompare(b.due_date ?? ''))
}

export async function ackAlert(id: string): Promise<void> {
  const { error } = await supabase.rpc('tms_alert_ack', { p_id: id })
  if (error) throw error
}

/** Admin chạy tay: sinh cảnh báo + gửi push/email ngay (Edge Function tms-notify). */
export async function runAlertsNow(): Promise<{ alerts: number; push: number; email: boolean }> {
  const { data, error } = await supabase.functions.invoke('tms-notify', { body: {} })
  if (error) throw error
  const r = data as { ok: boolean; error?: string; alerts: number; push: number; email: boolean }
  if (!r.ok) throw new Error(r.error ?? 'Chạy cảnh báo thất bại.')
  return r
}
