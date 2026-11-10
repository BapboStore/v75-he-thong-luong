// =====================================================================
// Edge Function: send-push (V75, v0.27)
// ---------------------------------------------------------------------
// Gửi Web Push tới các thiết bị đã đăng ký (bảng push_subscriptions).
//
// Bảo mật:
//   - verify_jwt = true (mặc định) — chỉ user đã đăng nhập gọi được.
//   - Body chỉ chứa { event, id }; function TỰ đọc DB suy ra người nhận,
//     KHÔNG tin payload từ client. Mỗi event kiểm tra caller đúng là
//     người tạo ra sự kiện đó (chống giả mạo thông báo).
//
// Sự kiện (chốt 2026-07-18):
//   - chat_message: tin nhắn mới → thành viên kênh (trừ người gửi)
//   - pin        : ghim mới     → theo scope all/department (trừ người tạo)
//   - news       : bài viết mới → mọi user active (trừ tác giả)
//   - leave      : đơn nghỉ phép — pending → TP phòng + admin;
//                  đã quyết → nhân viên gửi đơn
//   - tms_assignment (v0.45, TMS GĐ3): id = trip_assignments.id — người gán
//                  (assigned_by) hoặc người đổi/huỷ (ended_by) gọi; gửi lái chính/phụ.
//                  Không ghi tên đoàn (có thể là đoàn bảo mật).
//   - tms_driver_reject / tms_checklist_fail (v0.46, GĐ4): id = trip_events.id —
//                  lái gửi; nhận: Đội xe của đội thực hiện (+ KHKD nếu thuê ngoài; + BDSC nếu lỗi xe)
//   - tms_incident (v0.46): id = trip_incidents.id — lái gửi; nhận: Đội xe + BDSC + KHKD
//   - tms_repair_approval / tms_repair_decided (v0.48, GĐ2B): id = repair_quotes.id —
//                  người trình gọi → người duyệt đúng cấp; người duyệt gọi → người trình
//   - tms_repair_done / tms_repair_closed (v0.48): id = repair_orders.id —
//                  BDSC báo xong → Đội xe của xe; Đội xe nhận / không nhận → BDSC
//
// Deploy:  supabase functions deploy send-push --project-ref qvcqkciobetttltlqqjq
// Secrets: VAPID_PUBLIC_KEY · VAPID_PRIVATE_KEY · VAPID_SUBJECT
// =====================================================================

// @ts-expect-error Deno imports
import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
// @ts-expect-error Deno imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
// @ts-expect-error npm compat trên Supabase Edge Runtime
import webpush from 'npm:web-push@3.6.7'
import { corsHeaders } from '../_shared/cors.ts'

type PushEvent = 'chat_message' | 'pin' | 'news' | 'leave' | 'tms_assignment' | 'tms_driver_reject' | 'tms_checklist_fail' | 'tms_incident'
  | 'tms_repair_approval' | 'tms_repair_decided' | 'tms_repair_done' | 'tms_repair_closed'

interface RequestBody {
  event: PushEvent
  id: string
}

interface Payload {
  title: string
  body: string
  url: string
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  })
}

const trunc = (s: string, n = 120) => (s.length <= n ? s : s.slice(0, n - 1) + '…')

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405)

  try {
    // @ts-expect-error Deno global
    const env = (k: string) => Deno.env.get(k)
    const SUPABASE_URL = env('SUPABASE_URL')
    const SERVICE_ROLE_KEY = env('SUPABASE_SERVICE_ROLE_KEY')
    const ANON_KEY = env('SUPABASE_ANON_KEY')
    const VAPID_PUBLIC = env('VAPID_PUBLIC_KEY')
    const VAPID_PRIVATE = env('VAPID_PRIVATE_KEY')
    const VAPID_SUBJECT = env('VAPID_SUBJECT') ?? 'mailto:admin@v75.local'

    if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !VAPID_PUBLIC || !VAPID_PRIVATE) {
      return json({ ok: false, error: 'Thiếu env (SUPABASE_* hoặc VAPID_*).' }, 500)
    }
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE)

    // Xác thực caller từ JWT (mẫu auth-lockout)
    const authHeader = req.headers.get('Authorization') ?? ''
    const callerClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: callerData } = await callerClient.auth.getUser()
    const callerId: string | undefined = callerData?.user?.id
    if (!callerId) return json({ ok: false, error: 'Chưa xác thực.' }, 401)

    let body: RequestBody
    try { body = await req.json() as RequestBody }
    catch { return json({ ok: false, error: 'Body không hợp lệ.' }, 400) }
    if (!body?.id || !['chat_message', 'pin', 'news', 'leave', 'tms_assignment', 'tms_driver_reject', 'tms_checklist_fail', 'tms_incident',
      'tms_repair_approval', 'tms_repair_decided', 'tms_repair_done', 'tms_repair_closed'].includes(body?.event)) {
      return json({ ok: false, error: 'event/id không hợp lệ.' }, 400)
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    /** users active theo điều kiện — trả mảng id. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userIds = async (filter: (q: any) => any): Promise<string[]> => {
      const { data } = await filter(
        admin.from('users').select('id').eq('is_active', true),
      )
      return ((data ?? []) as Array<{ id: string }>).map((r) => r.id)
    }

    // ── Suy người nhận + nội dung theo event ────────────────────────────
    let recipients: string[] = []
    let payload: Payload | null = null

    if (body.event === 'chat_message') {
      const { data: m } = await admin.from('chat_messages')
        .select('sender_id, sender_name, content, channel_id')
        .eq('id', body.id).maybeSingle()
      if (!m) return json({ ok: false, error: 'Tin nhắn không tồn tại.' }, 404)
      if (m.sender_id !== callerId) return json({ ok: false, error: 'Không phải tin của bạn.' }, 403)
      const { data: c } = await admin.from('chat_channels')
        .select('type, name, department_id, dm_user_a, dm_user_b')
        .eq('id', m.channel_id).maybeSingle()
      if (!c) return json({ ok: false, error: 'Kênh không tồn tại.' }, 404)

      if (c.type === 'general') {
        recipients = await userIds((q: unknown) => q)
      } else if (c.type === 'department') {
        const dept = await userIds((q) => q.eq('department_id', c.department_id))
        const admins = await userIds((q) => q.in('role', ['admin_luong', 'admin_he_thong']))
        recipients = [...new Set([...dept, ...admins])]
      } else {
        recipients = [c.dm_user_a, c.dm_user_b].filter(Boolean) as string[]
      }
      payload = {
        title: c.type === 'dm' ? `💬 ${m.sender_name ?? 'Tin nhắn riêng'}` : `💬 #${c.name}`,
        body: c.type === 'dm' ? trunc(m.content) : `${m.sender_name ?? '—'}: ${trunc(m.content)}`,
        url: '/chat',
      }
    } else if (body.event === 'pin') {
      const { data: n } = await admin.from('pinned_notes')
        .select('created_by, created_by_name, title, scope, department_id')
        .eq('id', body.id).maybeSingle()
      if (!n) return json({ ok: false, error: 'Ghi chú không tồn tại.' }, 404)
      if (n.created_by !== callerId) return json({ ok: false, error: 'Không phải ghim của bạn.' }, 403)
      recipients = n.scope === 'all'
        ? await userIds((q: unknown) => q)
        : [...new Set([
            ...await userIds((q) => q.eq('department_id', n.department_id)),
            ...await userIds((q) => q.in('role', ['admin_luong', 'admin_he_thong'])),
          ])]
      payload = { title: '📌 Ghim mới', body: trunc(n.title), url: '/chat' }
    } else if (body.event === 'news') {
      const { data: p } = await admin.from('news_posts')
        .select('created_by, title')
        .eq('id', body.id).maybeSingle()
      if (!p) return json({ ok: false, error: 'Bài viết không tồn tại.' }, 404)
      if (p.created_by !== callerId) return json({ ok: false, error: 'Không phải bài của bạn.' }, 403)
      recipients = await userIds((q: unknown) => q)
      payload = { title: '📰 Bản tin mới', body: trunc(p.title), url: '/news' }
    } else if (body.event === 'tms_assignment') {
      const { data: a } = await admin.from('trip_assignments')
        .select('status, period, assigned_by, ended_by, vehicles(plate_number), trip_orders(code), trip_crew(driver_id, drivers(employee_id))')
        .eq('id', body.id).maybeSingle()
      if (!a) return json({ ok: false, error: 'Lệnh gán không tồn tại.' }, 404)
      if (a.assigned_by !== callerId && a.ended_by !== callerId) {
        return json({ ok: false, error: 'Không phải thao tác của bạn.' }, 403)
      }
      const empIds = ((a.trip_crew ?? []) as Array<{ drivers: { employee_id: string | null } | null }>)
        .map(c => c.drivers?.employee_id).filter(Boolean) as string[]
      recipients = empIds.length ? await userIds((q) => q.in('employee_id', empIds)) : []
      // period dạng "[2026-10-26 01:00:00+00,2026-10-26 10:00:00+00)"
      const start = String(a.period ?? '').replace(/^[[(]"?/, '').split(',')[0].replace(/"/g, '')
        .replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')
      const when = start && !Number.isNaN(Date.parse(start)) ? new Date(start).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : ''
      // deno-lint-ignore no-explicit-any
      const code = (a.trip_orders as any)?.code ?? ''
      // deno-lint-ignore no-explicit-any
      const plate = (a.vehicles as any)?.plate_number ?? ''
      payload = a.status === 'active'
        ? { title: '🚐 Lệnh điều xe mới', body: `${code} · ${when} · xe ${plate}`, url: '/lai-xe' }
        : { title: a.status === 'replaced' ? '🔁 Lệnh điều xe đã đổi' : '❌ Lệnh điều xe đã huỷ', body: `${code} · ${when} · xe ${plate}`, url: '/lai-xe' }
    } else if (body.event === 'tms_driver_reject' || body.event === 'tms_checklist_fail' || body.event === 'tms_incident') {
      // Người gọi phải chính là lái xe của bản ghi
      const isIncident = body.event === 'tms_incident'
      const { data: ev } = await admin.from(isIncident ? 'trip_incidents' : 'trip_events')
        .select(isIncident ? 'order_id, driver_id, incident_type, description, need_support' : 'order_id, driver_id, event_type, data, flag')
        .eq('id', body.id).maybeSingle()
      if (!ev) return json({ ok: false, error: 'Không tìm thấy bản ghi.' }, 404)
      const { data: drv } = await admin.from('drivers').select('employee_id, full_name').eq('id', ev.driver_id).maybeSingle()
      const { data: callerRow } = await admin.from('users').select('employee_id').eq('id', callerId).maybeSingle()
      if (!drv?.employee_id || drv.employee_id !== callerRow?.employee_id) {
        return json({ ok: false, error: 'Không phải thao tác của bạn.' }, 403)
      }
      const { data: ord } = await admin.from('trip_orders').select('code, team_department_id, is_outsourced').eq('id', ev.order_id).maybeSingle()
      // deno-lint-ignore no-explicit-any
      const roleUsers = async (roles: string[], dept: string | null): Promise<string[]> => {
        const { data } = await admin.from('tms_user_roles')
          .select('user_id, role, department_id, users!tms_user_roles_user_id_fkey!inner(is_active)')
          .is('deleted_at', null).in('role', roles).eq('users.is_active', true)
        return ((data ?? []) as Array<{ user_id: string; role: string; department_id: string | null }>)
          .filter(r => r.role !== 'doi_xe' || !dept || !r.department_id || r.department_id === dept)
          .map(r => r.user_id)
      }
      const roles = ['doi_xe']
      if (ord?.is_outsourced || isIncident) roles.push('khkd')
      if (body.event === 'tms_checklist_fail' || (isIncident && ['hong_xe', 'tai_nan', 'va_cham'].includes(String(ev.incident_type)))) roles.push('bdsc')
      recipients = [...new Set(await roleUsers(roles, ord?.team_department_id ?? null))]
      const who = drv.full_name ?? 'Lái xe'
      const code = ord?.code ?? ''
      if (body.event === 'tms_driver_reject') {
        // deno-lint-ignore no-explicit-any
        payload = { title: '⛔ Lái xe từ chối lệnh', body: `${code} · ${who}: ${trunc(String((ev.data as any)?.reason ?? ''))}`, url: '/tms/dispatch' }
      } else if (body.event === 'tms_checklist_fail') {
        payload = { title: '🔧 Kiểm tra xe không đạt', body: `${code} · ${who}: ${trunc(String(ev.flag ?? ''))}`, url: '/tms/dispatch' }
      } else {
        payload = { title: ev.need_support ? '🚨 Sự cố — cần hỗ trợ' : '⚠ Báo sự cố', body: `${code} · ${who}: ${trunc(String(ev.description ?? ''))}`, url: '/tms/dispatch' }
      }
    } else if (body.event === 'tms_repair_approval' || body.event === 'tms_repair_decided'
            || body.event === 'tms_repair_done' || body.event === 'tms_repair_closed') {
      const tmsUsers = async (roles: string[], dept: string | null, headOnly = false): Promise<string[]> => {
        const { data } = await admin.from('tms_user_roles')
          .select('user_id, role, department_id, users!tms_user_roles_user_id_fkey!inner(is_active, role)')
          .is('deleted_at', null).in('role', roles).eq('users.is_active', true)
        // deno-lint-ignore no-explicit-any
        return ((data ?? []) as any[])
          .filter(r => r.role !== 'doi_xe' || !dept || !r.department_id || r.department_id === dept)
          .filter(r => !headOnly || r.role !== 'bdsc' || r.users?.role === 'truong_phong')
          .map(r => r.user_id as string)
      }
      const money = (n: unknown) => Number(n ?? 0).toLocaleString('vi-VN') + ' đ'
      if (body.event === 'tms_repair_approval' || body.event === 'tms_repair_decided') {
        const { data: q } = await admin.from('repair_quotes')
          .select('code, status, total_amount, sole_source_reason, submitted_by, decided_by, order_id, repair_orders(approved_total, vehicles(plate_number))')
          .eq('id', body.id).maybeSingle()
        if (!q) return json({ ok: false, error: 'Báo giá không tồn tại.' }, 404)
        // deno-lint-ignore no-explicit-any
        const ord = q.repair_orders as any
        const plate = ord?.vehicles?.plate_number ?? ''
        const url = `/tms/repairs?phieu=${q.order_id}`
        if (body.event === 'tms_repair_approval') {
          if (q.submitted_by !== callerId || q.status !== 'trinh') return json({ ok: false, error: 'Không phải thao tác của bạn.' }, 403)
          const { data: st } = await admin.from('tms_settings').select('value').eq('key', 'repair_approval_levels').maybeSingle()
          const total = Number(ord?.approved_total ?? 0) + Number(q.total_amount ?? 0)
          // deno-lint-ignore no-explicit-any
          const lv = ((st?.value ?? []) as any[]).find(l => l.max === null || l.max === undefined || total <= Number(l.max))
          const head = !q.sole_source_reason && lv?.approver === 'bdsc_head'
          recipients = [...new Set([...(await tmsUsers(['bgd'], null)), ...(head ? await tmsUsers(['bdsc'], null, true) : [])])]
          payload = { title: '🧾 Báo giá sửa chữa chờ duyệt', body: `${q.code} · xe ${plate} · ${money(q.total_amount)}`, url }
        } else {
          if (q.decided_by !== callerId || !q.submitted_by) return json({ ok: false, error: 'Không phải thao tác của bạn.' }, 403)
          recipients = [q.submitted_by]
          payload = { title: q.status === 'duyet' ? '✅ Báo giá sửa chữa được duyệt' : '❌ Báo giá sửa chữa bị từ chối',
            body: `${q.code} · xe ${plate} · ${money(q.total_amount)}`, url }
        }
      } else {
        const { data: o } = await admin.from('repair_orders')
          .select('code, status, team_department_id, finished_by, accepted_by, updated_by, vehicles(plate_number)')
          .eq('id', body.id).maybeSingle()
        if (!o) return json({ ok: false, error: 'Phiếu không tồn tại.' }, 404)
        // deno-lint-ignore no-explicit-any
        const plate = (o.vehicles as any)?.plate_number ?? ''
        const url = `/tms/repairs?phieu=${body.id}`
        if (body.event === 'tms_repair_done') {
          if (o.finished_by !== callerId || o.status !== 'cho_nghiem_thu') return json({ ok: false, error: 'Không phải thao tác của bạn.' }, 403)
          recipients = await tmsUsers(['doi_xe'], o.team_department_id)
          payload = { title: '🔧 Xe sửa xong — chờ nhận xe', body: `${o.code} · xe ${plate}`, url }
        } else {
          const accepted = o.status === 'hoan_thanh' && o.accepted_by === callerId
          const refused = o.status === 'dang_sua' && o.updated_by === callerId
          if (!accepted && !refused) return json({ ok: false, error: 'Không phải thao tác của bạn.' }, 403)
          recipients = await tmsUsers(['bdsc'], null)
          payload = { title: accepted ? '✅ Đội xe đã nhận xe' : '↩ Đội xe không nhận xe', body: `${o.code} · xe ${plate}`, url }
        }
      }
    } else {
      // leave — 2 pha: đơn mới (pending, caller = chủ đơn) hoặc đã quyết (caller = người duyệt)
      const { data: r } = await admin.from('leave_requests')
        .select('employee_id, employee_name, department_id, type, so_ngay, status, decided_by')
        .eq('id', body.id).maybeSingle()
      if (!r) return json({ ok: false, error: 'Đơn không tồn tại.' }, 404)

      const { data: callerRow } = await admin.from('users')
        .select('employee_id').eq('id', callerId).maybeSingle()

      if (r.status === 'pending') {
        if (callerRow?.employee_id !== r.employee_id) {
          return json({ ok: false, error: 'Không phải đơn của bạn.' }, 403)
        }
        const tps = await userIds((q) => q.eq('role', 'truong_phong').eq('department_id', r.department_id))
        const admins = await userIds((q) => q.in('role', ['admin_luong', 'admin_he_thong']))
        recipients = [...new Set([...tps, ...admins])]
        payload = {
          title: '📋 Đơn nghỉ phép mới',
          body: `${r.employee_name ?? '—'} xin nghỉ ${r.so_ngay} ngày — chờ duyệt`,
          url: '/leave',
        }
      } else if (r.status === 'approved' || r.status === 'rejected') {
        if (r.decided_by !== callerId) {
          return json({ ok: false, error: 'Không phải quyết định của bạn.' }, 403)
        }
        recipients = await userIds((q) => q.eq('employee_id', r.employee_id))
        payload = {
          title: r.status === 'approved' ? '✅ Đơn nghỉ phép được duyệt' : '❌ Đơn nghỉ phép bị từ chối',
          body: `Đơn xin nghỉ ${r.so_ngay} ngày của bạn đã ${r.status === 'approved' ? 'được duyệt' : 'bị từ chối'}.`,
          url: '/leave',
        }
      } else {
        return json({ ok: true, sent: 0, note: 'Đơn đã huỷ — không gửi.' })
      }
    }

    recipients = recipients.filter((id) => id !== callerId)
    if (!payload || recipients.length === 0) return json({ ok: true, sent: 0 })

    // ── Gửi tới mọi thiết bị của người nhận ─────────────────────────────
    const { data: subs } = await admin.from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .in('user_id', recipients)

    const stale: string[] = []
    let sent = 0
    await Promise.all(((subs ?? []) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>).map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          { TTL: 3600 },
        )
        sent++
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode
        if (code === 404 || code === 410) stale.push(s.id) // thiết bị đã huỷ đăng ký
      }
    }))

    if (stale.length > 0) {
      await admin.from('push_subscriptions').delete().in('id', stale)
    }

    return json({ ok: true, sent, recipients: recipients.length, cleaned: stale.length })
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : 'Lỗi không xác định.' }, 500)
  }
})
