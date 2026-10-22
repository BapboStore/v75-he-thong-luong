/**
 * Đọc Google Sheets chấm công bằng TÀI KHOẢN DỊCH VỤ của hệ thống V75
 * (quyền CHỈ ĐỌC — scope spreadsheets.readonly). File chỉ cần chia sẻ cho
 * email tài khoản dịch vụ với vai trò "Người xem", không cần mở công khai.
 *
 * Dùng:  node supabase/scripts/read-gsheet.mjs <spreadsheetId> <thư mục xuất>
 * Khoá:  secrets/google-sa.json (đã .gitignore) hoặc biến môi trường
 *        GOOGLE_SERVICE_ACCOUNT_JSON. Script KHÔNG in khoá ra màn hình.
 * Xuất:  <thư mục xuất>/<tên sheet>.json (mảng dòng) + _meta.json
 */
import { createSign } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [, , spreadsheetId, outDir] = process.argv
if (!spreadsheetId || !outDir) {
  console.error('Cách dùng: node supabase/scripts/read-gsheet.mjs <spreadsheetId> <thư mục xuất>')
  process.exit(1)
}

const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? readFileSync('secrets/google-sa.json', 'utf8')
const sa = JSON.parse(raw)

const b64url = (b) => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

async function accessToken() {
  const now = Math.floor(Date.now() / 1000)
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claim}`)
  const jwt = `${header}.${claim}.${b64url(signer.sign(sa.private_key))}`
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })
  const j = await res.json()
  if (!res.ok) throw new Error(`Không lấy được token Google: ${j.error_description ?? j.error}`)
  return j.access_token
}

const token = await accessToken()
const api = async (path) => {
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const j = await res.json()
  if (!res.ok) {
    const hint = res.status === 403 || res.status === 404
      ? ` — kiểm tra đã chia sẻ file cho ${sa.client_email} (Người xem) và đã bật Google Sheets API.`
      : ''
    throw new Error(`Sheets API ${res.status}: ${j.error?.message ?? ''}${hint}`)
  }
  return j
}

const meta = await api('?fields=properties.title,sheets(properties(sheetId,title,index,gridProperties),merges)')
mkdirSync(outDir, { recursive: true })
writeFileSync(join(outDir, '_meta.json'), JSON.stringify(meta, null, 2))
console.log(`Bảng tính: ${meta.properties.title} — ${meta.sheets.length} sheet`)
for (const s of meta.sheets) {
  const p = s.properties
  const range = encodeURIComponent(`'${p.title.replace(/'/g, "''")}'`)
  const v = await api(`/values/${range}?valueRenderOption=FORMATTED_VALUE`)
  const rows = v.values ?? []
  const safe = p.title.replace(/[\\/:*?"<>|]+/g, '_')
  writeFileSync(join(outDir, `${safe}.json`), JSON.stringify(rows, null, 1))
  console.log(`  • [gid ${p.sheetId}] ${p.title}: ${rows.length} dòng × ${Math.max(0, ...rows.map(r => r.length))} cột`)
}
