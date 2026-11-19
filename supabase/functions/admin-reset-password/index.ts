// =====================================================================
// Edge Function: admin-reset-password (V75, phiên 11, v0.8.0)
// ---------------------------------------------------------------------
// Mục đích:
//   Cho phép admin_he_thong cấp MK tạm NGẪU NHIÊN (v0.48.2, trước là '8888V75')
//   + đặt cờ must_change_password = true (user phải đổi MK lần đăng nhập
//   kế tiếp). Trước đây phải chạy thủ công `seed-users.mjs` từ máy
//   admin → bất tiện và lộ service_role key.
//
// Bảo mật:
//   - Function dùng SERVICE_ROLE_KEY (lấy từ Supabase secrets, KHÔNG
//     hard-code, KHÔNG expose ra client).
//   - Verify caller bằng JWT (anon-key call có JWT của user đang login)
//     → query `users` lấy role → chỉ cho phép 'admin_he_thong'.
//   - Không cho admin tự reset chính mình (tránh phá phiên đăng nhập).
//
// Body request (JSON):
//   { "user_id": "<UUID của row trong public.users (KHÔNG phải auth.users)>" }
//
// Response (200):
//   { "ok": true, "cccd": "<cccd>", "message": "..." }
// Response (4xx/5xx):
//   { "ok": false, "error": "<message>" }
//
// Deploy:
//   supabase functions deploy admin-reset-password --project-ref qvcqkciobetttltlqqjq
//   (cần secret SUPABASE_SERVICE_ROLE_KEY đã set ở Project Settings →
//    Edge Functions → Secrets, hoặc chạy:
//    supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<key> --project-ref qvcqkciobetttltlqqjq)
// =====================================================================

// @ts-expect-error Deno imports — chạy trên Edge runtime, không phải Node
import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
// @ts-expect-error Deno imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { corsHeaders } from '../_shared/cors.ts'
import { genTempPassword, LEGACY_DEFAULT_PASSWORD } from '../_shared/tempPassword.ts'

// v0.48.2: KHÔNG còn reset về MK chung 8888V75. Mỗi lần reset sinh MK tạm
// ngẫu nhiên riêng, trả về CHỈ MỘT LẦN cho admin để in phiếu / báo trực tiếp.
//   - { user_id }                     : reset 1 tài khoản
//   - { mode: 'legacy_default' }      : cấp MK tạm cho MỌI tài khoản còn dùng
//                                       MK chung 8888V75 (trừ chính admin)
interface RequestBody {
  user_id?: string
  mode?: 'legacy_default'
}

interface IssuedRow {
  user_id: string
  cccd: string
  ho_ten: string | null
  department: string | null
  password: string
}

serve(async (req: Request) => {
  // Preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ ok: false, error: 'Method not allowed' }, 405)
  }

  try {
    // ===== 1. Đọc env =====
    // @ts-expect-error Deno global
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')
    // @ts-expect-error Deno global
    const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    // @ts-expect-error Deno global
    const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')

    if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !ANON_KEY) {
      return json({ ok: false, error: 'Thiếu env. Cần SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY + SUPABASE_ANON_KEY.' }, 500)
    }

    // ===== 2. Lấy JWT caller từ header Authorization =====
    const authHeader = req.headers.get('Authorization') || ''
    if (!authHeader.startsWith('Bearer ')) {
      return json({ ok: false, error: 'Thiếu Authorization header.' }, 401)
    }

    // Client với JWT caller (RLS-aware) để verify caller
    const callerClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    })

    const { data: callerAuth, error: callerErr } = await callerClient.auth.getUser()
    if (callerErr || !callerAuth?.user) {
      return json({ ok: false, error: 'JWT không hợp lệ hoặc đã hết hạn.' }, 401)
    }
    const callerAuthId = callerAuth.user.id

    // ===== 3. Lấy role caller từ public.users =====
    // Dùng service client để bypass RLS (đảm bảo luôn đọc được role caller)
    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data: callerRow, error: roleErr } = await adminClient
      .from('users')
      .select('id, role, cccd')
      .eq('id', callerAuthId)
      .maybeSingle()

    if (roleErr) {
      return json({ ok: false, error: `Lỗi đọc role caller: ${roleErr.message}` }, 500)
    }
    if (!callerRow) {
      return json({ ok: false, error: 'Caller không có record trong bảng users.' }, 403)
    }
    if (callerRow.role !== 'admin_he_thong') {
      return json({ ok: false, error: `Role '${callerRow.role}' không có quyền reset mật khẩu. Chỉ admin_he_thong.` }, 403)
    }

    // ===== 4. Parse body =====
    let body: RequestBody
    try {
      body = await req.json() as RequestBody
    } catch {
      return json({ ok: false, error: 'Body không phải JSON hợp lệ.' }, 400)
    }
    let targetIds: string[]
    if (body?.mode === 'legacy_default') {
      const { data: cand, error: cErr } = await adminClient
        .from('users').select('id').eq('is_active', true).neq('id', callerAuthId)
      if (cErr) return json({ ok: false, error: `Lỗi đọc users: ${cErr.message}` }, 500)
      targetIds = []
      for (const c of cand ?? []) {
        const { data: same } = await adminClient.rpc('auth_verify_password', {
          p_user_id: c.id, p_password: LEGACY_DEFAULT_PASSWORD,
        })
        if (same === true) targetIds.push(c.id)
      }
    } else {
      if (!body?.user_id || typeof body.user_id !== 'string') {
        return json({ ok: false, error: 'Thiếu user_id (UUID).' }, 400)
      }
      if (body.user_id === callerAuthId) {
        return json({ ok: false, error: 'Không được reset mật khẩu của chính mình.' }, 400)
      }
      targetIds = [body.user_id]
    }

    // ===== 5. Thông tin hiển thị trên phiếu =====
    const { data: rows, error: tErr } = targetIds.length
      ? await adminClient
          .from('users')
          .select('id, cccd, employees:employee_id(ho_ten), departments:department_id(name)')
          .in('id', targetIds)
      : { data: [], error: null }
    if (tErr) return json({ ok: false, error: `Lỗi đọc target user: ${tErr.message}` }, 500)
    if (body?.mode !== 'legacy_default' && (!rows || rows.length === 0)) {
      return json({ ok: false, error: 'Target user không tồn tại.' }, 404)
    }

    // ===== 6–7. Đặt MK tạm + cờ bắt buộc đổi =====
    const issued: IssuedRow[] = []
    const failed: { cccd: string; error: string }[] = []
    // deno-lint-ignore no-explicit-any
    for (const r of (rows ?? []) as any[]) {
      const password = genTempPassword()
      const { error: updErr } = await adminClient.auth.admin.updateUserById(r.id, { password })
      if (updErr) { failed.push({ cccd: r.cccd, error: updErr.message }); continue }
      const { error: dbErr } = await adminClient.from('users').update({
        must_change_password: true, failed_attempts: 0, locked_until: null, lockout_count: 0,
      }).eq('id', r.id)
      if (dbErr) failed.push({ cccd: r.cccd, error: `Đã đổi MK nhưng chưa bật cờ đổi MK: ${dbErr.message}` })
      issued.push({
        user_id: r.id, cccd: r.cccd,
        ho_ten: r.employees?.ho_ten ?? null,
        department: r.departments?.name ?? null,
        password,
      })
    }

    // ===== 8. Audit (không ghi mật khẩu) =====
    await adminClient.from('activity_logs').insert({
      user_id: callerAuthId,
      user_cccd: callerRow.cccd,
      action: 'admin.password_reset',
      entity_type: 'users',
      entity_id: issued.length === 1 ? issued[0].user_id : null,
      new_value: { mode: body?.mode ?? 'single', reset_to: 'temp_random', count: issued.length, cccds: issued.map(i => i.cccd) },
      description: `Cấp mật khẩu tạm cho ${issued.length} tài khoản`,
    }).then(() => {/* ignore */}, () => {/* ignore */})

    return json({
      ok: true,
      cccd: issued[0]?.cccd ?? null,
      password: issued.length === 1 && body?.mode !== 'legacy_default' ? issued[0].password : undefined,
      issued,
      failed,
      message: `Đã cấp mật khẩu tạm cho ${issued.length} tài khoản. Người dùng phải đổi MK ở lần đăng nhập kế tiếp.`,
    }, 200)

  } catch (e) {
    return json({
      ok: false,
      error: e instanceof Error ? e.message : 'Lỗi không xác định ở Edge Function.',
    }, 500)
  }
})

function json(body: unknown, status: number = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  })
}
