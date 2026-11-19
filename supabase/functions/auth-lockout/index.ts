// =====================================================================
// Edge Function: auth-lockout (V75, phiên 16, v0.12.0)
// ---------------------------------------------------------------------
// Mục đích:
//   Đếm số lần đăng nhập sai SERVER-SIDE (không bị bypass bằng F5/clear
//   localStorage như client-side cũ). Lưu vào `users.failed_attempts`
//   + `users.locked_until` + `users.lockout_count` (xem migration 009).
//
//   Lockout policy (ESCALATED — phiên 16):
//     - Lần khoá 1 → 5 phút
//     - Lần khoá 2 → 15 phút
//     - Lần khoá 3+ → 60 phút (1 giờ)
//   lockout_count reset về 0 khi login thành công (action='reset').
//
// Cách dùng:
//   - LoginPage gọi function này TRƯỚC khi gọi `auth.signInWithPassword`,
//     truyền action='check' + cccd → trả về { locked, remaining_seconds,
//     failed_attempts, lockout_count }. Nếu locked → block UI.
//   - Sau `auth.signInWithPassword`:
//     - Nếu OK: gọi action='reset' để xoá failed_attempts + lockout_count.
//     - Nếu fail: gọi action='increment' để tăng failed_attempts + tự lock
//       nếu đạt MAX.
//
// Body request (JSON):
//   { "action": "check" | "increment" | "reset", "cccd": "<cccd 9-12 số>" }
//
// Response (200):
//   {
//     "ok": true,
//     "locked": boolean,
//     "failed_attempts": number,
//     "remaining_seconds": number,   // > 0 nếu đang locked
//     "remaining_attempts": number,  // 5 - failed_attempts
//     "lockout_count": number,       // số lần bị khoá lũy tích
//   }
//
// Bảo mật:
//   - Function dùng SERVICE_ROLE_KEY để bypass RLS (cần update bảng users
//     của user chưa login). KHÔNG expose key ra client.
//   - KHÔNG verify JWT caller — function này phải gọi được trước khi user
//     đăng nhập. Bù lại: chỉ thao tác trên cột failed_attempts / locked_until,
//     không expose data sensitive. Rate limit của Edge runtime đủ chặn abuse.
//
// Deploy:
//   supabase functions deploy auth-lockout --no-verify-jwt --project-ref qvcqkciobetttltlqqjq
//
// QUAN TRỌNG: cờ --no-verify-jwt là bắt buộc vì caller chưa có JWT.
//
// Tiền đề: Migration 009 phải được apply trước (thêm cột lockout_count).
// =====================================================================

// @ts-expect-error Deno imports
import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
// @ts-expect-error Deno imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { corsHeaders } from '../_shared/cors.ts'

const MAX_FAILED = 5

/** Tính số phút khoá dựa trên số lần khoá trước đó (trước khi tăng) */
function lockMinutes(priorLockoutCount: number): number {
  if (priorLockoutCount === 0) return 5      // lần 1 → 5 phút
  if (priorLockoutCount === 1) return 15     // lần 2 → 15 phút
  return 60                                  // lần 3+ → 60 phút
}

type Action = 'check' | 'increment' | 'reset' | 'login'

/**
 * D2 (v0.19) — Ghi log đăng nhập vào activity_logs (best-effort, không làm
 * fail request chính). action='login.users' để LogsPage parse op='login'.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function logLoginEvent(admin: any, u: UserRow, result: 'success' | 'failed' | 'locked', extra: Record<string, unknown> = {}): Promise<void> {
  try {
    await admin.from('activity_logs').insert({
      user_id: u.id,
      user_cccd: u.cccd,
      action: 'login.users',
      entity_type: 'users',
      entity_id: u.id,
      old_value: null,
      new_value: { result, ...extra },
      description:
        result === 'success' ? 'Đăng nhập thành công'
        : result === 'locked' ? 'Đăng nhập sai quá số lần — tài khoản bị khoá'
        : 'Đăng nhập sai mật khẩu',
    })
  } catch {
    /* bỏ qua lỗi log */
  }
}

interface RequestBody {
  action: Action
  cccd: string
  password?: string
}

interface UserRow {
  id: string
  cccd: string
  failed_attempts: number | null
  locked_until: string | null
  lockout_count: number | null
  is_active: boolean
}

interface ResponseBody {
  ok: true
  locked: boolean
  failed_attempts: number
  remaining_seconds: number
  remaining_attempts: number
  lockout_count: number
  /** Chỉ có ở action='login' */
  login?: boolean
  /** Email đăng nhập Supabase Auth — CHỈ trả khi đúng mật khẩu */
  email?: string
  inactive?: boolean
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, 405)
  }

  try {
    // @ts-expect-error Deno global
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    // @ts-expect-error Deno global
    const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    // @ts-expect-error Deno global
    const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')

    if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
      return json({ ok: false, error: 'Thiếu env SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY.' }, 500)
    }

    let body: RequestBody
    try {
      body = await req.json() as RequestBody
    } catch {
      return json({ ok: false, error: 'Body không phải JSON hợp lệ.' }, 400)
    }

    if (!body?.cccd || !/^\d{9,12}$/.test(body.cccd)) {
      return json({ ok: false, error: 'CCCD phải là 9-12 chữ số.' }, 400)
    }
    if (!['check', 'increment', 'reset', 'login'].includes(body.action)) {
      return json({ ok: false, error: 'action phải là check / login / reset.' }, 400)
    }
    if (body.action === 'login' && (typeof body.password !== 'string' || body.password.length < 1 || body.password.length > 200)) {
      return json({ ok: false, error: 'Thiếu mật khẩu.' }, 400)
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    // Lấy user theo CCCD
    const { data: u, error: uErr } = await admin
      .from('users')
      .select('id, cccd, failed_attempts, locked_until, lockout_count, is_active')
      .eq('cccd', body.cccd)
      .maybeSingle<UserRow>()

    if (uErr) {
      return json({ ok: false, error: `Lỗi đọc users: ${uErr.message}` }, 500)
    }

    // CCCD không tồn tại → vẫn trả response neutral để tránh enumerate user
    if (!u) {
      return jsonOk({
        locked: false,
        failed_attempts: 0,
        remaining_seconds: 0,
        remaining_attempts: MAX_FAILED,
        lockout_count: 0,
        ...(body.action === 'login' ? { login: false } : {}),
      })
    }

    const now = Date.now()
    const lockedUntilMs = u.locked_until ? new Date(u.locked_until).getTime() : 0
    const stillLocked = lockedUntilMs > now
    const curFailed = u.failed_attempts ?? 0
    const curLockoutCount = u.lockout_count ?? 0

    // ---------- action = check ----------
    if (body.action === 'check') {
      return jsonOk({
        locked: stillLocked,
        failed_attempts: curFailed,
        remaining_seconds: stillLocked ? Math.ceil((lockedUntilMs - now) / 1000) : 0,
        remaining_attempts: Math.max(0, MAX_FAILED - curFailed),
        lockout_count: curLockoutCount,
      })
    }

    // ---------- action = increment (CŨ — vô hiệu, v0.48.1) ----------
    // Trước đây ai biết CCCD cũng gọi increment để khoá người khác mà không
    // cần đoán mật khẩu. Nay chỉ tăng bộ đếm khi action='login' sai MK thật.
    // Giữ action để client cũ không lỗi: trả trạng thái hiện tại, không sửa.
    if (body.action === 'increment') {
      return jsonOk({
        locked: stillLocked,
        failed_attempts: curFailed,
        remaining_seconds: stillLocked ? Math.ceil((lockedUntilMs - now) / 1000) : 0,
        remaining_attempts: Math.max(0, MAX_FAILED - curFailed),
        lockout_count: curLockoutCount,
      })
    }

    // ---------- action = login (v0.48.1) ----------
    // Kiểm tra mật khẩu PHÍA MÁY CHỦ. Đúng → trả email đăng nhập (ngẫu nhiên,
    // không suy ra từ CCCD) để client gọi auth.signInWithPassword. Sai → tăng
    // bộ đếm / khoá. Không biết email thì không gọi thẳng Supabase Auth để dò
    // mật khẩu được → không lách được cơ chế khoá.
    if (body.action === 'login') {
      if (!u.is_active) {
        return jsonOk({ locked: false, failed_attempts: curFailed, remaining_seconds: 0,
          remaining_attempts: Math.max(0, MAX_FAILED - curFailed), lockout_count: curLockoutCount,
          login: false, inactive: true })
      }
      if (stillLocked) {
        return jsonOk({ locked: true, failed_attempts: curFailed,
          remaining_seconds: Math.ceil((lockedUntilMs - now) / 1000), remaining_attempts: 0,
          lockout_count: curLockoutCount, login: false })
      }
      const { data: okPw, error: vErr } = await admin.rpc('auth_verify_password', {
        p_user_id: u.id, p_password: body.password,
      })
      if (vErr) return json({ ok: false, error: `Lỗi kiểm tra mật khẩu: ${vErr.message}` }, 500)
      if (okPw === true) {
        const { data: au, error: aErr } = await admin.auth.admin.getUserById(u.id)
        if (aErr || !au?.user?.email) {
          return json({ ok: false, error: 'Không đọc được tài khoản đăng nhập.' }, 500)
        }
        await admin.from('users').update({
          failed_attempts: 0, locked_until: null, lockout_count: 0,
          last_login_at: new Date().toISOString(),
        }).eq('id', u.id)
        await logLoginEvent(admin, u, 'success')
        return jsonOk({ locked: false, failed_attempts: 0, remaining_seconds: 0,
          remaining_attempts: MAX_FAILED, lockout_count: 0, login: true, email: au.user.email })
      }
      // Sai mật khẩu → rơi xuống nhánh tăng bộ đếm bên dưới
    }

    // ---------- action = reset ----------
    if (body.action === 'reset') {
      // BẢO MẬT: reset xoá bộ đếm khoá → chỉ cho phép khi request được xác
      // thực đúng là chính user đó (JWT sau khi login thành công) hoặc là
      // system call bằng service_role. Nếu không, kẻ tấn công chỉ cần biết
      // CCCD là bypass được cơ chế chống brute-force.
      const authHeader = req.headers.get('Authorization') || ''
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : ''
      let authorized = false
      if (bearer && bearer === SERVICE_ROLE_KEY) {
        authorized = true
      } else if (bearer && ANON_KEY) {
        const callerClient = createClient(SUPABASE_URL, ANON_KEY, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false, autoRefreshToken: false },
        })
        const { data: caller } = await callerClient.auth.getUser()
        if (caller?.user?.id === u.id) authorized = true
      }
      if (!authorized) {
        return json({ ok: false, error: 'Reset yêu cầu xác thực (JWT của chính tài khoản).' }, 401)
      }

      const { error: rErr } = await admin
        .from('users')
        .update({
          failed_attempts: 0,
          locked_until: null,
          lockout_count: 0,          // reset lockout escalation khi login thành công
          last_login_at: new Date().toISOString(),
        })
        .eq('id', u.id)
      if (rErr) {
        return json({ ok: false, error: `Reset thất bại: ${rErr.message}` }, 500)
      }
      await logLoginEvent(admin, u, 'success')
      return jsonOk({
        locked: false,
        failed_attempts: 0,
        remaining_seconds: 0,
        remaining_attempts: MAX_FAILED,
        lockout_count: 0,
      })
    }

    // ---------- action = increment ----------
    // Nếu đang locked thì không tăng nữa (trả số liệu hiện tại)
    if (stillLocked) {
      return jsonOk({
        locked: true,
        failed_attempts: curFailed,
        remaining_seconds: Math.ceil((lockedUntilMs - now) / 1000),
        remaining_attempts: 0,
        lockout_count: curLockoutCount,
      })
    }

    const newFailed = curFailed + 1
    let newLockedUntil: string | null = null
    let newLockoutCount = curLockoutCount

    if (newFailed >= MAX_FAILED) {
      // Tính thời gian khoá dựa trên số lần khoá trước (escalated)
      const mins = lockMinutes(curLockoutCount)
      newLockedUntil = new Date(now + mins * 60_000).toISOString()
      newLockoutCount = curLockoutCount + 1
    }

    const { error: iErr } = await admin
      .from('users')
      .update({
        failed_attempts: newFailed,
        locked_until: newLockedUntil,
        lockout_count: newLockoutCount,
      })
      .eq('id', u.id)
    if (iErr) {
      return json({ ok: false, error: `Increment thất bại: ${iErr.message}` }, 500)
    }

    await logLoginEvent(admin, u, newLockedUntil !== null ? 'locked' : 'failed', {
      failed_attempts: newFailed,
      locked_until: newLockedUntil,
    })

    const lockedNow = newLockedUntil !== null
    return jsonOk({
      locked: lockedNow,
      failed_attempts: newFailed,
      remaining_seconds: lockedNow ? lockMinutes(curLockoutCount) * 60 : 0,
      remaining_attempts: Math.max(0, MAX_FAILED - newFailed),
      lockout_count: newLockoutCount,
      ...(body.action === 'login' ? { login: false } : {}),
    })
  } catch (e) {
    return json({
      ok: false,
      error: e instanceof Error ? e.message : 'Lỗi không xác định.',
    }, 500)
  }
})

function jsonOk(payload: Omit<ResponseBody, 'ok'>): Response {
  return json({ ok: true, ...payload }, 200)
}

function json(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  })
}
