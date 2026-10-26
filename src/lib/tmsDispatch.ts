/**
 * TMS GĐ3 — Tiếp nhận yêu cầu & điều vận (v0.45, migration 046).
 * Phiếu yêu cầu, lệnh điều xe, điểm dừng, gán xe/lái (chỉ qua RPC), đoàn khách
 * (chỉ qua RPC, có nhật ký), lịch xe × ngày.
 * Thiết kế: docs/tms/GD3_dieu_van.md
 */
import { supabase } from '@/lib/supabase'

// =============================================================
// Nhãn + kiểu
// =============================================================

export const TRIP_KIND_LABEL = { nhiem_vu: 'Nhiệm vụ', dich_vu: 'Dịch vụ' } as const
export type TripKind = keyof typeof TRIP_KIND_LABEL
export const REQUEST_STATUS_LABEL = {
  moi: 'Mới', da_lap_lenh: 'Đã lập lệnh', hoan_thanh: 'Hoàn thành', huy: 'Huỷ', tu_choi: 'Từ chối',
} as const
export type RequestStatus = keyof typeof REQUEST_STATUS_LABEL
export const REQUEST_CHANNEL_LABEL = {
  cong_van: 'Công văn', dien_thoai: 'Điện thoại', email: 'Email', truc_tiep: 'Trực tiếp', khac: 'Khác',
} as const
export const ORDER_STATUS_LABEL = {
  nhap: 'Nháp', cho_gan: 'Chờ gán', da_gan: 'Đã gán', da_nhan: 'Lái đã nhận',
  dang_chay: 'Đang chạy', hoan_thanh: 'Hoàn thành', huy: 'Huỷ',
} as const
export type OrderStatus = keyof typeof ORDER_STATUS_LABEL
export const ORDER_STATUS_VARIANT: Record<OrderStatus, 'secondary' | 'warning' | 'success' | 'info' | 'destructive' | 'default'> = {
  nhap: 'secondary', cho_gan: 'warning', da_gan: 'success', da_nhan: 'info', dang_chay: 'info', hoan_thanh: 'default', huy: 'destructive',
}
export const STOP_TYPE_LABEL = { don: 'Đón', tra: 'Trả', dung: 'Dừng' } as const
export type StopType = keyof typeof STOP_TYPE_LABEL

export interface TripRequest {
  id: string; code: string; trip_kind: TripKind; customer_id: string; contract_id: string | null; mission_id: string | null
  request_channel: keyof typeof REQUEST_CHANNEL_LABEL; document_no: string | null; received_at: string
  requester_name: string | null; requester_phone: string | null; title: string; pax_count: number
  start_at: string; end_at: string; service_level: string | null; itinerary_note: string | null
  is_confidential: boolean; status: RequestStatus; cancel_reason: string | null; created_at: string
}
export interface RequestLine { id: string; request_id: string; vehicle_type_id: string; quantity: number; note: string | null }
export interface TripOrder {
  id: string; code: string; vehicle_type_id: string; team_department_id: string | null; is_outsourced: boolean
  pax_count: number; planned_start: string; planned_end: string; est_driving_minutes: number | null
  max_leg_minutes: number | null; status: OrderStatus; note: string | null; cancel_reason: string | null
  /** GĐ4 (mig 047) */
  actual_start_at?: string | null; actual_end_at?: string | null; confirmation_status?: string; payment_locked?: boolean
  trip_order_requests?: { request_id: string; pax_count: number }[]
}
export interface TripStop {
  id: string; order_id: string; seq: number; stop_type: StopType; location_id: string | null; address: string | null
  planned_at: string | null; note: string | null; added_after_dispatch: boolean
}
export interface Guest { id?: string; full_name: string; title: string | null; nationality: string | null; phone: string | null; is_head: boolean; note: string | null }
export interface CheckResult { ok: boolean; blocks: string[]; warnings: string[] }
export interface TimelineRow {
  vehicle_id: string | null; assignment_id: string | null; order_id: string; order_code: string; order_status: OrderStatus
  trip_kind: string | null; title: string | null; start_at: string; end_at: string; drivers: string | null
  team_department_id: string | null; pending_cross: boolean
}
export interface Assignment {
  id: string; order_id: string; vehicle_id: string; period: string; status: 'active' | 'replaced' | 'cancelled'
  outsource_price: number | null; note: string | null; end_reason: string | null
  trip_crew: { id: string; driver_id: string; role: 'lai_chinh' | 'lai_phu'; status: string; cross_team: boolean; cross_team_status: string | null }[]
}

// =============================================================
// Hàm thuần
// =============================================================

/** "[2026-10-26 01:00:00+00,2026-10-26 10:00:00+00)" → [Date, Date] */
export function parseRange(r: string): [Date, Date] {
  const m = /^[[(]"?([^",]+)"?,"?([^")\]]+)"?[)\]]$/.exec(r.trim())
  if (!m) throw new Error('Khoảng thời gian không hợp lệ: ' + r)
  return [new Date(m[1].replace(' ', 'T').replace(/\+(\d\d)$/, '+$1:00')), new Date(m[2].replace(' ', 'T').replace(/\+(\d\d)$/, '+$1:00'))]
}

const VN_OFFSET_MS = 7 * 3600_000

/** Ngày (yyyy-mm-dd) theo giờ VN của một thời điểm. */
export function vnDate(d: Date | string): string {
  return new Date(new Date(d).getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

/** Thứ Hai của tuần chứa ngày (yyyy-mm-dd). */
export function weekStart(day: string): string {
  const d = new Date(day + 'T00:00:00Z')
  const dow = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - dow)
  return d.toISOString().slice(0, 10)
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * Vị trí thanh lịch trong cửa sổ [fromDay 00:00, fromDay + days) giờ VN: % trái + % rộng.
 * Trả null nếu ngoài cửa sổ. Dùng cho lưới xe × ngày.
 */
export function barPosition(start: string, end: string, fromDay: string, days: number): { left: number; width: number } | null {
  const w0 = new Date(fromDay + 'T00:00:00Z').getTime() - VN_OFFSET_MS
  const w1 = w0 + days * 86_400_000
  const s = Math.max(new Date(start).getTime(), w0)
  const e = Math.min(new Date(end).getTime(), w1)
  if (e <= s) return null
  return { left: ((s - w0) / (w1 - w0)) * 100, width: Math.max(((e - s) / (w1 - w0)) * 100, 0.4) }
}

/** Chia số khách cho n xe (dồn phần dư vào các xe đầu). */
export function splitPax(total: number, n: number): number[] {
  if (n <= 0) return []
  const base = Math.floor(total / n)
  return Array.from({ length: n }, (_, i) => base + (i < total % n ? 1 : 0))
}

/** <input type="datetime-local"> ↔ ISO (theo giờ máy, máy dùng giờ VN). */
export const toLocalInput = (iso: string | null | undefined) =>
  iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
export const fromLocalInput = (v: string) => new Date(v).toISOString()

export const fmtDT = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'

// =============================================================
// Truy cập dữ liệu
// =============================================================

export async function listRequests(fromIso: string, toIso: string): Promise<TripRequest[]> {
  const { data, error } = await supabase.from('trip_requests').select('*').is('deleted_at', null)
    .lt('start_at', toIso).gt('end_at', fromIso).order('start_at')
  if (error) throw error
  return (data ?? []) as TripRequest[]
}

export async function saveRequest(id: string | undefined, r: Partial<TripRequest>): Promise<TripRequest> {
  const q = id ? supabase.from('trip_requests').update(r).eq('id', id) : supabase.from('trip_requests').insert(r)
  const { data, error } = await q.select().single()
  if (error) throw error
  return data as TripRequest
}

export async function listRequestLines(requestId: string): Promise<RequestLine[]> {
  const { data, error } = await supabase.from('trip_request_lines').select('*').eq('request_id', requestId)
  if (error) throw error
  return (data ?? []) as RequestLine[]
}

export async function replaceRequestLines(requestId: string, lines: { vehicle_type_id: string; quantity: number }[]): Promise<void> {
  const d = await supabase.from('trip_request_lines').delete().eq('request_id', requestId)
  if (d.error) throw d.error
  if (lines.length) {
    const { error } = await supabase.from('trip_request_lines').insert(lines.map(l => ({ ...l, request_id: requestId })))
    if (error) throw error
  }
}

export async function cancelRequest(id: string, reason: string, reject: boolean): Promise<void> {
  const { error } = await supabase.rpc('tms_request_cancel', { p_request: id, p_reason: reason, p_reject: reject })
  if (error) throw error
}

export async function listGuests(requestId: string): Promise<Guest[]> {
  const { data, error } = await supabase.rpc('tms_guest_list', { p_request: requestId })
  if (error) throw error
  return (data ?? []) as Guest[]
}

export async function saveGuests(requestId: string, guests: Guest[]): Promise<number> {
  const { data, error } = await supabase.rpc('tms_guest_save', { p_request: requestId, p_guests: guests })
  if (error) throw error
  return Number(data ?? 0)
}

const ORDER_SELECT = '*, trip_order_requests(request_id, pax_count)'

export async function listOrdersForRequest(requestId: string): Promise<TripOrder[]> {
  const { data: links, error: e1 } = await supabase.from('trip_order_requests').select('order_id').eq('request_id', requestId)
  if (e1) throw e1
  const ids = (links ?? []).map(l => l.order_id as string)
  if (!ids.length) return []
  const { data, error } = await supabase.from('trip_orders').select(ORDER_SELECT).in('id', ids).order('code')
  if (error) throw error
  return (data ?? []) as TripOrder[]
}

export async function listOrdersByStatus(statuses: OrderStatus[], fromIso: string, toIso: string): Promise<TripOrder[]> {
  const { data, error } = await supabase.from('trip_orders').select(ORDER_SELECT).is('deleted_at', null)
    .in('status', statuses).lt('planned_start', toIso).gt('planned_end', fromIso).order('planned_start')
  if (error) throw error
  return (data ?? []) as TripOrder[]
}

export async function getOrder(id: string): Promise<TripOrder> {
  const { data, error } = await supabase.from('trip_orders').select(ORDER_SELECT).eq('id', id).single()
  if (error) throw error
  return data as TripOrder
}

export async function saveOrder(id: string | undefined, o: Partial<TripOrder>): Promise<TripOrder> {
  const q = id ? supabase.from('trip_orders').update(o).eq('id', id) : supabase.from('trip_orders').insert(o)
  const { data, error } = await q.select(ORDER_SELECT).single()
  if (error) throw error
  return data as TripOrder
}

export async function linkOrderRequest(orderId: string, requestId: string, pax: number): Promise<void> {
  const { error } = await supabase.from('trip_order_requests').insert({ order_id: orderId, request_id: requestId, pax_count: pax })
  if (error) throw error
}

export async function unlinkOrderRequest(orderId: string, requestId: string): Promise<void> {
  const { error } = await supabase.from('trip_order_requests').delete().eq('order_id', orderId).eq('request_id', requestId)
  if (error) throw error
}

/** Lập n lệnh nháp từ các dòng loại xe của yêu cầu, chia khách theo số chỗ. */
export async function createOrdersFromRequest(r: TripRequest, lines: RequestLine[], teamId: string | null): Promise<number> {
  const total = lines.reduce((s, l) => s + l.quantity, 0)
  const pax = splitPax(r.pax_count, total)
  let i = 0
  for (const l of lines) {
    for (let k = 0; k < l.quantity; k++, i++) {
      const o = await saveOrder(undefined, {
        vehicle_type_id: l.vehicle_type_id, team_department_id: teamId, is_outsourced: !teamId,
        pax_count: pax[i], planned_start: r.start_at, planned_end: r.end_at,
      })
      await linkOrderRequest(o.id, r.id, pax[i])
    }
  }
  return total
}

export async function listStops(orderId: string): Promise<TripStop[]> {
  const { data, error } = await supabase.from('trip_stops').select('*').eq('order_id', orderId).order('seq')
  if (error) throw error
  return (data ?? []) as TripStop[]
}

export async function addStop(s: Partial<TripStop>): Promise<void> {
  const { error } = await supabase.from('trip_stops').insert(s)
  if (error) throw error
}

export async function deleteStop(id: string): Promise<void> {
  const { error } = await supabase.from('trip_stops').delete().eq('id', id)
  if (error) throw error
}

export async function sendOrder(id: string): Promise<void> {
  const { error } = await supabase.rpc('tms_order_send', { p_order: id })
  if (error) throw error
}

export async function cancelOrder(id: string, reason: string): Promise<void> {
  const before = await activeAssignmentId(id)
  const { error } = await supabase.rpc('tms_order_cancel', { p_order: id, p_reason: reason })
  if (error) throw error
  if (before) notifyDriver(before)
}

export async function setOrderPeriod(id: string, start: string, end: string, reason: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('tms_order_set_period', { p_order: id, p_start: start, p_end: end, p_reason: reason })
  if (error) throw error
  return (data ?? []) as string[]
}

export async function checkAssignment(orderId: string, vehicleId: string, driverId: string, coDriverId: string | null,
  start?: string, end?: string, excludeAssignment?: string): Promise<CheckResult> {
  const { data, error } = await supabase.rpc('tms_check_assignment', {
    p_order: orderId, p_vehicle: vehicleId, p_driver: driverId, p_co_driver: coDriverId,
    p_start: start ?? null, p_end: end ?? null, p_exclude_assignment: excludeAssignment ?? null,
  })
  if (error) throw error
  const r = (data as CheckResult[])[0]
  return { ok: r.ok, blocks: r.blocks ?? [], warnings: r.warnings ?? [] }
}

/** Gửi push tới lái xe — không chặn thao tác nếu lỗi (thiết bị chưa đăng ký…). */
function notifyDriver(assignmentId: string): void {
  supabase.functions.invoke('send-push', { body: { event: 'tms_assignment', id: assignmentId } }).catch(() => { /* bỏ qua */ })
}

async function activeAssignmentId(orderId: string): Promise<string | null> {
  const { data } = await supabase.from('trip_assignments').select('id').eq('order_id', orderId).eq('status', 'active').maybeSingle()
  return (data as { id: string } | null)?.id ?? null
}

export async function assign(orderId: string, vehicleId: string, driverId: string, coDriverId: string | null,
  price: number | null, note: string | null): Promise<void> {
  const { data, error } = await supabase.rpc('tms_assign', {
    p_order: orderId, p_vehicle: vehicleId, p_driver: driverId, p_co_driver: coDriverId,
    p_outsource_price: price, p_note: note,
  })
  if (error) throw error
  notifyDriver(String(data))
}

export async function reassign(orderId: string, at: string, vehicleId: string, driverId: string, coDriverId: string | null,
  reason: string, price: number | null): Promise<void> {
  const old = await activeAssignmentId(orderId)
  const { data, error } = await supabase.rpc('tms_reassign', {
    p_order: orderId, p_at: at, p_vehicle: vehicleId, p_driver: driverId, p_co_driver: coDriverId,
    p_reason: reason, p_outsource_price: price,
  })
  if (error) throw error
  if (old) notifyDriver(old)
  notifyDriver(String(data))
}

export async function decideCrossTeam(crewId: string, approve: boolean, note: string | null): Promise<void> {
  const { error } = await supabase.rpc('tms_cross_team_decide', { p_crew: crewId, p_approve: approve, p_note: note })
  if (error) throw error
}

export async function listAssignments(orderId: string): Promise<Assignment[]> {
  const { data, error } = await supabase.from('trip_assignments')
    .select('id, order_id, vehicle_id, period, status, outsource_price, note, end_reason, trip_crew(id, driver_id, role, status, cross_team, cross_team_status)')
    .eq('order_id', orderId).order('assigned_at')
  if (error) throw error
  return (data ?? []) as Assignment[]
}

/** Các lái đang chờ đội gốc (của người xem) duyệt điều chéo. */
export async function listPendingCross(): Promise<{ id: string; driver_id: string; assignment_id: string; order_id: string; order_code: string; start: string }[]> {
  const { data, error } = await supabase.from('trip_crew')
    .select('id, driver_id, assignment_id, period, trip_assignments!inner(order_id, status, trip_orders!inner(code))')
    .eq('status', 'active').eq('cross_team_status', 'cho_duyet')
  if (error) throw error
  type R = { id: string; driver_id: string; assignment_id: string; period: string; trip_assignments: { order_id: string; trip_orders: { code: string } } }
  return ((data ?? []) as unknown as R[]).map(r => ({
    id: r.id, driver_id: r.driver_id, assignment_id: r.assignment_id, order_id: r.trip_assignments.order_id,
    order_code: r.trip_assignments.trip_orders.code, start: parseRange(r.period)[0].toISOString(),
  }))
}

export async function fetchTimeline(fromDay: string, toDay: string): Promise<TimelineRow[]> {
  const { data, error } = await supabase.rpc('tms_timeline', { p_from: fromDay, p_to: toDay })
  if (error) throw error
  return (data ?? []) as TimelineRow[]
}
