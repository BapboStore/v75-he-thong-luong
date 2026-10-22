// =====================================================================
// Edge Function: checkin-sync-gsheet (V75, v0.35)
// ---------------------------------------------------------------------
// Đồng bộ nhật ký điểm danh Google Form (sheet "DiemDanh") vào
// attendance_checkins — chạy song song với điểm danh trong app V75.
//
// Đọc sheet bằng TÀI KHOẢN DỊCH VỤ Google (scope spreadsheets.readonly):
// file chỉ cần chia sẻ "Người xem" cho email tài khoản dịch vụ, KHÔNG mở
// công khai. Khoá đặt trong secret GOOGLE_SA_B64 (base64 của file JSON)
// hoặc GOOGLE_SERVICE_ACCOUNT_JSON.
//
// Gọi bởi:
//   - pg_cron 30 phút/lần (migration 030) — header x-cron-secret khớp Vault
//   - Admin bấm "Đồng bộ ngay" — JWT của admin_luong / admin_he_thong
// Mỗi lần đọc toàn bộ sheet; trùng lặp tự bỏ qua nhờ external_key.
//
// Deploy: supabase functions deploy checkin-sync-gsheet --no-verify-jwt --project-ref qvcqkciobetttltlqqjq
// =====================================================================

// @ts-expect-error Deno imports
import { serve } from 'https://deno.land/std@0.208.0/http/server.ts'
// @ts-expect-error Deno imports
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4'
import { corsHeaders } from '../_shared/cors.ts'

const cors = { ...corsHeaders, 'Access-Control-Allow-Headers': corsHeaders['Access-Control-Allow-Headers'] + ', x-cron-secret' }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } })
}

// @ts-expect-error Deno global
const env = (k: string): string | undefined => Deno.env.get(k)

interface ServiceAccount { client_email: string; private_key: string }

function loadServiceAccount(): ServiceAccount | null {
  const b64 = env('GOOGLE_SA_B64')
  const raw = b64 ? new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0))) : env('GOOGLE_SERVICE_ACCOUNT_JSON')
  if (!raw) return null
  const sa = JSON.parse(raw)
  return sa.client_email && sa.private_key ? sa : null
}

const b64url = (data: ArrayBuffer | string) => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}

async function googleToken(sa: ServiceAccount): Promise<string> {
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  }))}`
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  })
  const j = await res.json()
  if (!res.ok) throw new Error(`Google token: ${j.error_description ?? j.error}`)
  return j.access_token
}

/** Bỏ dấu + chữ thường để nhận diện tiêu đề cột. */
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim()

const COLS: Record<string, RegExp> = {
  checked_at: /^(thoi gian ghi nhan|dau thoi gian|timestamp|thoi gian)/,
  name: /^(ho ten|ho va ten|ten)/,
  email: /email/,
  unit: /don vi/,
  lat: /^vi do|latitude/,
  lng: /^kinh do|longitude/,
  accuracy: /sai so/,
  distance: /khoang cach/,
  status: /trang thai/,
}

/** "Sat Oct 10 2026 08:52:01 GMT+0700 (Indochina Time)" | "10/10/2026 8:52:01" (giờ VN) → ISO. */
function parseTimestamp(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  // dd/mm/yyyy phải xử lý TRƯỚC Date.parse (V8 hiểu "11/10/2026" là 10/11)
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) {
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${(m[4] ?? '0').padStart(2, '0')}:${m[5] ?? '00'}:${m[6] ?? '00'}+07:00`
    const t = Date.parse(iso)
    return Number.isNaN(t) ? null : new Date(t).toISOString()
  }
  const js = Date.parse(s.replace(/\s*\(.*\)\s*$/, ''))
  return Number.isNaN(js) ? null : new Date(js).toISOString()
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405)

  const SUPABASE_URL = env('SUPABASE_URL')!
  const SERVICE_ROLE_KEY = env('SUPABASE_SERVICE_ROLE_KEY')!
  const ANON_KEY = env('SUPABASE_ANON_KEY')!
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

  // ── Xác thực: cron (secret Vault) hoặc admin đăng nhập ──
  const cronSecret = req.headers.get('x-cron-secret')
  let trigger = 'manual'
  if (cronSecret) {
    const { data: ok } = await admin.rpc('checkin_sync_secret_ok', { p: cronSecret })
    if (ok !== true) return json({ ok: false, error: 'Sai secret.' }, 401)
    trigger = 'cron'
  } else {
    const caller = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: u } = await caller.auth.getUser()
    if (!u?.user?.id) return json({ ok: false, error: 'Chưa xác thực.' }, 401)
    const { data: me } = await admin.from('users').select('role, is_active').eq('id', u.user.id).single()
    if (!me?.is_active || !['admin_luong', 'admin_he_thong'].includes(me.role)) {
      return json({ ok: false, error: 'Chỉ quản trị lương/hệ thống được đồng bộ.' }, 403)
    }
  }

  const { data: cfg } = await admin.from('attendance_sync_config').select('*').eq('id', 1).single()
  const finish = async (result: Record<string, unknown>, status = 200) => {
    await admin.from('attendance_sync_config')
      .update({ last_synced_at: new Date().toISOString(), last_result: { ...result, trigger } }).eq('id', 1)
    return json(result, status)
  }

  try {
    if (!cfg?.spreadsheet_id) return await finish({ ok: false, error: 'Chưa cấu hình ID Google Sheets.' }, 400)
    if (trigger === 'cron' && !cfg.enabled) return json({ ok: true, skipped: 'disabled' })
    const sa = loadServiceAccount()
    if (!sa) {
      return await finish({ ok: false, error: 'Chưa gắn khoá tài khoản dịch vụ Google (secret GOOGLE_SA_B64).' }, 400)
    }

    const token = await googleToken(sa)
    const range = encodeURIComponent(`'${String(cfg.sheet_name).replace(/'/g, "''")}'`)
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${cfg.spreadsheet_id}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
      { headers: { Authorization: `Bearer ${token}` } },
    )
    const body = await res.json()
    if (!res.ok) {
      const hint = res.status === 403 || res.status === 404
        ? ` — hãy chia sẻ file (Người xem) cho ${sa.client_email} và bật Google Sheets API.` : ''
      return await finish({ ok: false, error: `Google Sheets ${res.status}: ${body.error?.message ?? ''}${hint}` }, 502)
    }

    const values: string[][] = body.values ?? []
    if (values.length < 2) return await finish({ ok: true, inserted: 0, duplicate: 0, unmatched: 0, invalid: 0, rows: 0 })
    const header = values[0].map(h => norm(String(h)))
    const idx: Record<string, number> = {}
    for (const [k, re] of Object.entries(COLS)) idx[k] = header.findIndex(h => re.test(h))
    if (idx.checked_at < 0 || (idx.name < 0 && idx.email < 0)) {
      return await finish({ ok: false, error: 'Không nhận ra cột thời gian / họ tên trong sheet.' }, 422)
    }

    const cell = (r: string[], k: string) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '')
    const rows = values.slice(1).map(r => ({
      checked_at: parseTimestamp(cell(r, 'checked_at')),
      name: cell(r, 'name'), email: cell(r, 'email'), unit: cell(r, 'unit'),
      lat: cell(r, 'lat').replace(',', '.'), lng: cell(r, 'lng').replace(',', '.'),
      accuracy: cell(r, 'accuracy').replace(',', '.'), distance: cell(r, 'distance').replace(',', '.'),
      status: cell(r, 'status'),
    })).filter(r => r.checked_at && (r.name || r.email))

    const total = { inserted: 0, duplicate: 0, unmatched: 0, invalid: 0 }
    for (let i = 0; i < rows.length; i += 500) {
      const { data, error } = await admin.rpc('checkin_import_rows', { p_rows: rows.slice(i, i + 500), p_source: 'google_form' })
      if (error) throw new Error(error.message)
      for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += Number(data?.[k] ?? 0)
    }
    return await finish({ ok: true, rows: rows.length, ...total })
  } catch (e) {
    return await finish({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
