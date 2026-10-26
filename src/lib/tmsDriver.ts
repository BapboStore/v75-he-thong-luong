/**
 * TMS GĐ4 — App lái xe (v0.46, migration 047): hàng đợi offline (IndexedDB),
 * gửi ảnh + thao tác theo thứ tự, idempotent theo client_uuid, đọc "lệnh của tôi".
 * Thiết kế: docs/tms/GD4_app_lai_xe.md
 */
import { supabase } from '@/lib/supabase'
import { sha256Hex } from '@/lib/tmsFleet'

// =============================================================
// Kiểu
// =============================================================

export interface DriverStop {
  id: string; seq: number; type: 'don' | 'tra' | 'dung'; name: string | null; address: string | null
  lat: number | null; lng: number | null; planned_at: string | null; checked_in: boolean
}
export interface DriverOrder {
  id: string; code: string; status: string; planned_start: string; planned_end: string
  actual_start_at: string | null; actual_end_at: string | null; pax_count: number
  my_role: 'lai_chinh' | 'lai_phu'; crew_status: string; vehicle_id: string; plate_number: string; vehicle_type: string
  note: string | null; confirmation_status: string; confirmation_due_at: string | null; title: string | null
  head: { name: string; phone: string | null; title: string | null } | null; co_driver: string | null
  stops: DriverStop[]; checklist_done: boolean; km_start: number | null; km_end: number | null; expense_total: number
}

export type PhotoKind = 'dong_ho_dau' | 'dong_ho_cuoi' | 'dong_ho_ban_giao' | 'chung_tu' | 'su_co' | 'kiem_tra_xe' | 'chu_ky' | 'phieu_xac_nhan'

/** Ảnh chụp chờ gửi: blob + sha256 tính ngay lúc chụp; id máy chủ điền sau khi ghi. */
export interface QueuedPhoto {
  key: string; kind: PhotoKind; blob: Blob; sha256: string; taken_at: string
  lat: number | null; lng: number | null; client_uuid: string; server_id?: string
}

export type ActionKind = 'respond' | 'checklist' | 'start' | 'checkin' | 'handover' | 'end' | 'expense' | 'incident' | 'confirm'

export interface QueueItem {
  client_uuid: string
  kind: ActionKind
  order_id: string
  order_code: string
  created_at: string           // giờ máy lúc thao tác
  /** Tham số RPC; giá trị dạng "@photo:<key>" / ["@photo:<key>"] được thay bằng id ảnh máy chủ khi gửi. */
  params: Record<string, unknown>
  photos: QueuedPhoto[]
  attempts: number
  error: string | null         // lỗi nghiệp vụ (máy chủ từ chối) — cần lái xem lại
}

export const ACTION_LABEL: Record<ActionKind, string> = {
  respond: 'Nhận / từ chối lệnh', checklist: 'Kiểm tra xe', start: 'Bắt đầu chuyến', checkin: 'Đến điểm',
  handover: 'Km bàn giao', end: 'Kết thúc chuyến', expense: 'Chi phí', incident: 'Sự cố', confirm: 'Khách xác nhận',
}

// =============================================================
// Hàm thuần (có test)
// =============================================================

/** Bước tiếp theo của lái trên một lệnh — quyết định nút lớn trên màn hình chi tiết. */
export type NextStep = 'respond' | 'checklist' | 'start' | 'checkin' | 'end' | 'confirm' | 'done' | 'wait'

export function nextStep(o: DriverOrder, pendingKinds: ActionKind[] = []): NextStep {
  const pend = (k: ActionKind) => pendingKinds.includes(k)
  if (o.crew_status !== 'active') return 'done'
  if (o.status === 'huy') return 'done'
  if (o.status === 'cho_gan') return 'wait'
  const started = o.status === 'dang_chay' || pend('start')
  const ended = o.status === 'hoan_thanh' || pend('end')
  if (ended) return ['da_xac_nhan', 'mien', 'cho_kiem_tra'].includes(o.confirmation_status) || pend('confirm') ? 'done' : 'confirm'
  if (!started) {
    // Lái phụ nhận lệnh không đổi trạng thái lệnh ⇒ chỉ chờ lái chính
    if (o.my_role !== 'lai_chinh') return 'wait'
    if (o.status === 'da_gan' && !pend('respond')) return 'respond'
    if (!o.checklist_done && !pend('checklist')) return 'checklist'
    return 'start'
  }
  if (o.my_role !== 'lai_chinh') return 'wait'
  if (o.stops.some(s => !s.checked_in)) return 'checkin'
  return 'end'
}

/** Điểm dừng tiếp theo chưa check-in (tính cả check-in đang chờ gửi). */
export function nextStop(o: DriverOrder, pendingStopIds: string[] = []): DriverStop | null {
  return o.stops.find(s => !s.checked_in && !pendingStopIds.includes(s.id)) ?? null
}

/** Thay "@photo:<key>" trong tham số bằng id ảnh máy chủ. Thiếu id ⇒ lỗi (ảnh chưa ghi). */
export function resolvePhotoRefs(params: Record<string, unknown>, photos: QueuedPhoto[]): Record<string, unknown> {
  const map = new Map(photos.map(p => [p.key, p.server_id]))
  const fix = (v: unknown): unknown => {
    if (typeof v === 'string' && v.startsWith('@photo:')) {
      const id = map.get(v.slice(7))
      if (!id) throw new Error('Ảnh chưa được ghi lên máy chủ')
      return id
    }
    return Array.isArray(v) ? v.map(fix) : v
  }
  return Object.fromEntries(Object.entries(params).map(([k, v]) => [k, fix(v)]))
}

/** Lỗi mạng (thử lại sau) hay lỗi nghiệp vụ (máy chủ từ chối — báo lái)? */
export function isNetworkError(e: unknown): boolean {
  const m = String((e as { message?: string })?.message ?? e).toLowerCase()
  return !navigator.onLine || m.includes('failed to fetch') || m.includes('network') || m.includes('load failed')
    || m.includes('timeout') || m.includes('fetch')
}

// =============================================================
// IndexedDB
// =============================================================

const DB_NAME = 'v75-driver'
const DB_VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('queue')) db.createObjectStore('queue', { keyPath: 'client_uuid' })
      if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode)
    const r = fn(t.objectStore(store))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export async function queueAll(): Promise<QueueItem[]> {
  const items = await tx<QueueItem[]>('queue', 'readonly', s => s.getAll() as IDBRequest<QueueItem[]>)
  return items.sort((a, b) => a.created_at.localeCompare(b.created_at))
}
export const queuePut = (item: QueueItem) => tx('queue', 'readwrite', s => s.put(item))
export const queueDelete = (id: string) => tx('queue', 'readwrite', s => s.delete(id))

export async function cacheGet<T>(key: string): Promise<T | null> {
  try { return ((await tx<T | undefined>('cache', 'readonly', s => s.get(key) as IDBRequest<T | undefined>)) ?? null) } catch { return null }
}
export const cacheSet = (key: string, v: unknown) => tx('cache', 'readwrite', s => s.put(v, key))

// =============================================================
// Thiết bị, GPS
// =============================================================

/** Cùng khoá với điểm danh (CheckinCard) — một mã cho một trình duyệt. */
export function deviceId(): string {
  try {
    let id = localStorage.getItem('v75_device_id')
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('v75_device_id', id) }
    return id
  } catch { return 'khong-ro' }
}

export interface Pos { lat: number; lng: number; acc: number }

/** Lấy GPS; lỗi / từ chối quyền / quá 15s ⇒ null (vẫn cho thao tác, máy chủ gắn cờ). */
export function getPos(): Promise<Pos | null> {
  return new Promise(resolve => {
    if (!navigator.geolocation) { resolve(null); return }
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy) }),
      () => resolve(null), { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 })
  })
}

export async function makePhoto(kind: PhotoKind, blob: Blob, pos: Pos | null): Promise<QueuedPhoto> {
  return {
    key: crypto.randomUUID(), kind, blob, sha256: await sha256Hex(blob), taken_at: new Date().toISOString(),
    lat: pos?.lat ?? null, lng: pos?.lng ?? null, client_uuid: crypto.randomUUID(),
  }
}

// =============================================================
// Thêm vào hàng đợi + gửi
// =============================================================

export async function enqueue(kind: ActionKind, order: Pick<DriverOrder, 'id' | 'code'>, params: Record<string, unknown>,
  photos: QueuedPhoto[] = []): Promise<QueueItem> {
  const item: QueueItem = {
    client_uuid: crypto.randomUUID(), kind, order_id: order.id, order_code: order.code,
    created_at: new Date().toISOString(), params, photos, attempts: 0, error: null,
  }
  await queuePut(item)
  return item
}

const RPC: Record<ActionKind, string> = {
  respond: 'tms_driver_respond', checklist: 'tms_driver_checklist', start: 'tms_driver_start', checkin: 'tms_driver_checkin',
  handover: 'tms_driver_handover_km', end: 'tms_driver_end', expense: 'tms_driver_expense', incident: 'tms_driver_incident',
  confirm: 'tms_confirm_trip',
}

/** Sự kiện push sau khi gửi thành công (Đội xe / BDSC nhận). */
async function notifyAfter(item: QueueItem, resultId: unknown): Promise<void> {
  let event: string | null = null
  let id: unknown = resultId
  if (item.kind === 'respond' && item.params.p_accept === false) {
    // Từ chối xong thì RLS không cho đọc lệnh nữa ⇒ hỏi id sự kiện qua RPC riêng
    const { data } = await supabase.rpc('tms_driver_event_id', { p_client_uuid: item.client_uuid })
    event = 'tms_driver_reject'; id = data
  } else if (item.kind === 'checklist') {
    const { data } = await supabase.from('trip_events').select('id, flag').eq('id', String(resultId)).maybeSingle()
    if ((data as { flag: string | null } | null)?.flag) event = 'tms_checklist_fail'
  } else if (item.kind === 'incident') {
    event = 'tms_incident'
  }
  if (event && id) supabase.functions.invoke('send-push', { body: { event, id } }).catch(() => { /* bỏ qua */ })
}

async function sendPhoto(orderId: string, p: QueuedPhoto): Promise<string> {
  if (p.server_id) return p.server_id
  const path = `${orderId}/${p.kind}/${p.client_uuid}.${p.blob.type === 'image/png' ? 'png' : 'jpg'}`
  const up = await supabase.storage.from('tms-trip-photos').upload(path, p.blob, { contentType: p.blob.type || 'image/jpeg', upsert: false })
  if (up.error && !/exist|duplicate/i.test(up.error.message)) throw up.error
  const { data, error } = await supabase.rpc('tms_driver_photo', {
    p_order: orderId, p_kind: p.kind, p_path: path, p_sha256: p.sha256, p_taken_at: p.taken_at,
    p_lat: p.lat, p_lng: p.lng, p_client_uuid: p.client_uuid,
  })
  if (error) throw error
  return String(data)
}

export interface FlushResult { sent: number; failed: number; offline: boolean }

let flushing: Promise<FlushResult> | null = null

/** Gửi lần lượt hàng đợi. Lỗi mạng ⇒ dừng, giữ nguyên. Lỗi nghiệp vụ ⇒ ghi lỗi vào mục, đi tiếp. */
export function flushQueue(): Promise<FlushResult> {
  if (flushing) return flushing
  flushing = (async () => {
    let sent = 0, failed = 0
    for (const item of await queueAll()) {
      if (item.error) { failed++; continue }
      try {
        for (const p of item.photos) {
          if (!p.server_id) { p.server_id = await sendPhoto(item.order_id, p); await queuePut(item) }
        }
        const { data, error } = await supabase.rpc(RPC[item.kind], {
          ...resolvePhotoRefs(item.params, item.photos), p_client_uuid: item.client_uuid,
        })
        if (error) throw error
        await queueDelete(item.client_uuid)
        notifyAfter(item, data)
        sent++
      } catch (e) {
        if (isNetworkError(e)) return { sent, failed, offline: true }
        item.attempts++
        item.error = String((e as { message?: string })?.message ?? e)
        await queuePut(item)
        failed++
      }
    }
    return { sent, failed, offline: false }
  })().finally(() => { flushing = null })
  return flushing
}

/** Lệnh của tôi: lấy từ máy chủ (lưu bản sao cho lúc mất mạng); lỗi mạng ⇒ đọc bản sao. */
export async function fetchMyOrders(): Promise<{ orders: DriverOrder[]; fromCache: boolean; savedAt: string | null }> {
  const today = new Date()
  const d = (n: number) => new Date(today.getTime() + n * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })
  try {
    const { data, error } = await supabase.rpc('tms_driver_my_orders', { p_from: d(-3), p_to: d(14) })
    if (error) throw error
    const orders = ((data ?? []) as DriverOrder[]).sort((a, b) => a.planned_start.localeCompare(b.planned_start))
    const savedAt = new Date().toISOString()
    await cacheSet('orders', { orders, savedAt }).catch(() => {})
    return { orders, fromCache: false, savedAt }
  } catch (e) {
    const c = await cacheGet<{ orders: DriverOrder[]; savedAt: string }>('orders')
    if (c && isNetworkError(e)) return { orders: c.orders, fromCache: true, savedAt: c.savedAt }
    throw e
  }
}

export async function fetchChecklistTemplate(): Promise<{ code: string; label: string; critical: boolean }[]> {
  try {
    const { data, error } = await supabase.rpc('tms_driver_checklist_template')
    if (error) throw error
    const v = (data ?? []) as { code: string; label: string; critical: boolean }[]
    await cacheSet('checklist', v).catch(() => {})
    return v
  } catch {
    return (await cacheGet<{ code: string; label: string; critical: boolean }[]>('checklist')) ?? []
  }
}

export async function deleteExpense(id: string): Promise<void> {
  const { error } = await supabase.rpc('tms_driver_expense_delete', { p_id: id })
  if (error) throw error
}
