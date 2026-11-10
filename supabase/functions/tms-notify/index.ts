// =====================================================================
// Edge Function: tms-notify (V75, v0.44 — TMS GĐ2A)
// ---------------------------------------------------------------------
// Gửi cảnh báo vận tải MỚI (tms_alerts.notified_at IS NULL, chưa đóng):
//   - Web Push: 1 thông báo gộp / người nhận, định tuyến theo vai trò TMS:
//       giấy tờ xe, bảo dưỡng  → BDSC + Đội xe của đội xe đó
//       bằng lái, khám SK      → TCHC + Đội xe của đội lái xe
//       hợp đồng, HĐ nhà xe    → KHKD
//       mức expired            → thêm BGĐ
//   - Email: 1 thư tóm tắt tới ALERT_EMAIL_TO (Resend) nếu có RESEND_API_KEY.
//   - Đặt notified_at cho mọi cảnh báo đã xử lý.
//
// Gọi bởi:
//   - pg_cron v75_tms_daily 00:20 VN (migration 044) — header x-cron-secret khớp Vault
//     (cron đã chạy tms_daily_job trước).
//   - admin_he_thong đăng nhập (chạy tay để thử) — function tự chạy tms_daily_job trước.
//
// Deploy: supabase functions deploy tms-notify --no-verify-jwt --project-ref qvcqkciobetttltlqqjq
// Secrets dùng: VAPID_*, RESEND_API_KEY, ALERT_EMAIL_TO, ALERT_EMAIL_FROM (đã có)
// =====================================================================

// @ts-expect-error Deno imports
import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
// @ts-expect-error Deno imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
// @ts-expect-error npm compat trên Supabase Edge Runtime
import webpush from 'npm:web-push@3.6.7'
import { corsHeaders } from '../_shared/cors.ts'

// @ts-expect-error Deno global
const env = (k: string) => Deno.env.get(k)
const cors = { ...corsHeaders, 'Access-Control-Allow-Headers': corsHeaders['Access-Control-Allow-Headers'] + ', x-cron-secret' }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } })
}

type Role = 'khkd' | 'doi_xe' | 'bdsc' | 'kttc' | 'tchc' | 'bgd'
interface Alert {
  id: string; alert_type: string; level: string; message: string
  department_id: string | null; due_date: string | null
}
interface Grant { user_id: string; role: Role; department_id: string | null }

const LEVEL_ORDER: Record<string, number> = { expired: 0, missing: 1, urgent: 2, soon: 3, warn: 4 }
const LEVEL_TEXT: Record<string, string> = {
  expired: 'Quá hạn', missing: 'Chưa có', urgent: '≤ 7 ngày', soon: '≤ 15 ngày', warn: '≤ 30 ngày',
}

/** Vai trò nhận theo loại cảnh báo; doi_xe lọc theo đội của cảnh báo. */
function rolesFor(a: Alert): Role[] {
  // v0.48 (GĐ2B): cảnh báo sửa chữa — nằm xưởng lâu / chờ duyệt lâu / sửa khẩn chưa báo giá
  if (a.alert_type === 'repair') return a.level === 'warn' ? ['bdsc', 'doi_xe'] : ['bdsc', 'doi_xe', 'bgd']
  const base: Role[] = a.alert_type === 'vehicle_doc' || a.alert_type === 'maintenance' ? ['bdsc', 'doi_xe']
    : a.alert_type === 'driver_license' || a.alert_type === 'driver_health' ? ['tchc', 'doi_xe']
    : ['khkd']
  return a.level === 'expired' ? [...base, 'bgd'] : base
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405)

  const SUPABASE_URL = env('SUPABASE_URL')!
  const SERVICE_ROLE_KEY = env('SUPABASE_SERVICE_ROLE_KEY')!
  const ANON_KEY = env('SUPABASE_ANON_KEY')!
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

  // ── Xác thực: cron (secret Vault) hoặc admin hệ thống đăng nhập ──
  const cronSecret = req.headers.get('x-cron-secret')
  let trigger = 'cron'
  if (cronSecret) {
    const { data: ok } = await admin.rpc('tms_cron_secret_ok', { p: cronSecret })
    if (ok !== true) return json({ ok: false, error: 'Sai secret.' }, 401)
  } else {
    const caller = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: u } = await caller.auth.getUser()
    if (!u?.user?.id) return json({ ok: false, error: 'Chưa xác thực.' }, 401)
    const { data: me } = await admin.from('users').select('role, is_active').eq('id', u.user.id).single()
    if (!me?.is_active || me.role !== 'admin_he_thong') return json({ ok: false, error: 'Chỉ admin hệ thống chạy tay.' }, 403)
    trigger = 'manual'
    const { error: jobErr } = await admin.rpc('tms_daily_job')
    if (jobErr) return json({ ok: false, error: 'tms_daily_job: ' + jobErr.message }, 500)
  }

  try {
    const { data: alertRows, error: aErr } = await admin.from('tms_alerts')
      .select('id, alert_type, level, message, department_id, due_date')
      .is('notified_at', null).is('resolved_at', null)
    if (aErr) throw aErr
    const alerts = ((alertRows ?? []) as Alert[])
      .sort((a, b) => (LEVEL_ORDER[a.level] ?? 9) - (LEVEL_ORDER[b.level] ?? 9))
    if (alerts.length === 0) return json({ ok: true, trigger, alerts: 0, push: 0, email: false })

    // ── Người nhận theo vai trò TMS (tài khoản còn hoạt động) ──
    const { data: grantRows, error: gErr } = await admin.from('tms_user_roles')
      .select('user_id, role, department_id, users!tms_user_roles_user_id_fkey!inner(is_active)')
      .is('deleted_at', null).eq('users.is_active', true)
    if (gErr) throw gErr
    const grants = (grantRows ?? []) as Grant[]

    const perUser = new Map<string, Alert[]>()
    for (const a of alerts) {
      const roles = rolesFor(a)
      for (const g of grants) {
        if (!roles.includes(g.role)) continue
        if (g.role === 'doi_xe' && g.department_id && a.department_id && g.department_id !== a.department_id) continue
        const list = perUser.get(g.user_id) ?? []
        if (!list.includes(a)) list.push(a)
        perUser.set(g.user_id, list)
      }
    }

    // ── Web Push ──
    let pushSent = 0
    const VAPID_PUBLIC = env('VAPID_PUBLIC_KEY'), VAPID_PRIVATE = env('VAPID_PRIVATE_KEY')
    if (VAPID_PUBLIC && VAPID_PRIVATE && perUser.size > 0) {
      webpush.setVapidDetails(env('VAPID_SUBJECT') ?? 'mailto:admin@v75.local', VAPID_PUBLIC, VAPID_PRIVATE)
      const { data: subs } = await admin.from('push_subscriptions')
        .select('id, user_id, endpoint, p256dh, auth').in('user_id', [...perUser.keys()])
      const stale: string[] = []
      await Promise.all(((subs ?? []) as Array<{ id: string; user_id: string; endpoint: string; p256dh: string; auth: string }>).map(async (s) => {
        const list = perUser.get(s.user_id) ?? []
        const payload = {
          title: `⚠ Cảnh báo vận tải (${list.length})`,
          body: list.slice(0, 3).map(a => a.message).join('\n') + (list.length > 3 ? `\n… và ${list.length - 3} cảnh báo khác` : ''),
          url: '/tms/fleet',
        }
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            JSON.stringify(payload), { TTL: 86400 })
          pushSent++
        } catch (e) {
          const code = (e as { statusCode?: number })?.statusCode
          if (code === 404 || code === 410) stale.push(s.id)
        }
      }))
      if (stale.length) await admin.from('push_subscriptions').delete().in('id', stale)
    }

    // ── Email tóm tắt ──
    let emailSent = false
    const RESEND_API_KEY = env('RESEND_API_KEY'), TO = env('ALERT_EMAIL_TO')
    if (RESEND_API_KEY && TO) {
      const rows = alerts.map(a => `<tr><td style="padding:4px 8px;border:1px solid #ddd">${esc(LEVEL_TEXT[a.level] ?? a.level)}</td>`
        + `<td style="padding:4px 8px;border:1px solid #ddd">${esc(a.message)}</td></tr>`).join('')
      const html = `<p>Hệ thống V75 — ${alerts.length} cảnh báo vận tải mới:</p>`
        + `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px">${rows}</table>`
        + `<p>Xem chi tiết: <a href="https://v75.io.vn/tms/fleet">Vận tải › Kỹ thuật xe</a></p>`
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env('ALERT_EMAIL_FROM') ?? 'onboarding@resend.dev',
          to: TO.split(',').map((e: string) => e.trim()).filter(Boolean),
          subject: `[V75] ${alerts.length} cảnh báo vận tải`,
          html,
        }),
      })
      emailSent = res.ok
    }

    const { error: uErr } = await admin.from('tms_alerts')
      .update({ notified_at: new Date().toISOString() }).in('id', alerts.map(a => a.id))
    if (uErr) throw uErr

    return json({ ok: true, trigger, alerts: alerts.length, recipients: perUser.size, push: pushSent, email: emailSent })
  } catch (e) {
    return json({ ok: false, trigger, error: e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e) }, 500)
  }
})
