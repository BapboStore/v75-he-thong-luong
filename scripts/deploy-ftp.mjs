// =====================================================================
// V75 – Deploy frontend lên NVMe Hosting Nhân Hòa qua FTP/FTPS (v0.36)
// Chạy: npm run deploy  (build trước bằng npm run build)
//       npm run deploy:dangbo  (site Đảng bộ — build trước bằng npm run build:dangbo)
//       env thêm: DANGBO_REMOTE_DIR (mặc định <FTP_REMOTE_DIR>/dangbo), DANGBO_SITE_URL
// Env (file .env.deploy, KHÔNG commit):
//   FTP_HOST, FTP_USER, FTP_PASSWORD
//   FTP_REMOTE_DIR (mặc định /public_html) · FTP_SECURE (mặc định true = FTPS)
//   FTP_TLS_INSECURE=true nếu chứng chỉ FTPS của máy chủ không khớp tên host
//   SITE_URL (tuỳ chọn — kiểm tra trang live sau khi upload)
//
// Thứ tự an toàn: upload file mới (assets có hash) → index.html sau cùng →
// xoá asset cũ không còn dùng. Người đang mở app không bị lỗi giữa chừng.
// =====================================================================
import { Client } from 'basic-ftp'
import { readdirSync, statSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'

// Tham số dòng lệnh (Module 9): --site dangbo → deploy site Đảng bộ
//   dist-dangbo/ → thư mục con dangbo/ của web lương (mặc định <FTP_REMOTE_DIR>/dangbo,
//   tức https://v75.io.vn/dangbo/). Đổi bằng DANGBO_REMOTE_DIR / DANGBO_SITE_URL.
function arg (name) {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
const TARGET = arg('site') || 'luong'
if (!['luong', 'dangbo'].includes(TARGET)) {
  console.error(`--site không hợp lệ: ${TARGET} (luong | dangbo)`)
  process.exit(1)
}

const { FTP_HOST, FTP_USER, FTP_PASSWORD } = process.env
const mainRemote = (process.env.FTP_REMOTE_DIR || '/public_html').replace(/\/+$/, '')
const SITE_URL = TARGET === 'dangbo'
  ? (process.env.DANGBO_SITE_URL || 'https://v75.io.vn/dangbo/')
  : process.env.SITE_URL
const REMOTE = (TARGET === 'dangbo'
  ? (process.env.DANGBO_REMOTE_DIR || `${mainRemote}/dangbo`)
  : mainRemote).replace(/\/+$/, '')
const SECURE = (process.env.FTP_SECURE ?? 'true') !== 'false'
const TLS_INSECURE = process.env.FTP_TLS_INSECURE === 'true'
const DIST = TARGET === 'dangbo' ? 'dist-dangbo' : 'dist'

// Chống ghi đè nhầm: site Đảng bộ KHÔNG BAO GIỜ được đẩy vào thư mục web lương
// (bước dọn asset cũ sẽ xoá sạch assets/ của web lương).
if (TARGET === 'dangbo' && (REMOTE === mainRemote || REMOTE === '' || REMOTE === '/')) {
  console.error(`Thư mục đích ${REMOTE || '/'} trùng web lương — dừng. Đặt DANGBO_REMOTE_DIR trong .env.deploy.`)
  process.exit(1)
}
console.log(`Deploy site "${TARGET}": ${DIST}/ → ${REMOTE}`)

if (!FTP_HOST || !FTP_USER || !FTP_PASSWORD) {
  console.error('Thiếu FTP_HOST / FTP_USER / FTP_PASSWORD trong .env.deploy')
  process.exit(1)
}

function walk (dir) {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

const files = walk(DIST).map(p => relative(DIST, p).split(sep).join('/'))
if (!files.includes('index.html')) {
  console.error(`Không thấy ${DIST}/index.html — chạy npm run ${TARGET === 'dangbo' ? 'build:dangbo' : 'build'} trước.`)
  process.exit(1)
}
const LAST = new Set(['index.html', 'sw.js', '.htaccess'])
const ordered = [...files.filter(f => !LAST.has(f)), ...files.filter(f => LAST.has(f) && f !== 'index.html'), 'index.html']

const client = new Client(60_000)
const connect = () => client.access({
  host: FTP_HOST, user: FTP_USER, password: FTP_PASSWORD, secure: SECURE,
  secureOptions: { rejectUnauthorized: !TLS_INSECURE },
})
const AUTH_FAIL = /530|authentication/i

/** Máy chủ hosting hay ngắt kết nối giữa chừng → kết nối lại, thử lại tối đa 4 lần/file. */
async function withRetry (label, fn) {
  for (let attempt = 1; ; attempt++) {
    try {
      if (client.closed) await connect()
      return await fn()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (AUTH_FAIL.test(msg) || attempt >= 4) throw err
      console.log(`  ↻ ${label}: ${msg} — thử lại (${attempt})`)
      client.close()
      await new Promise(r => setTimeout(r, 2000 * attempt))
    }
  }
}

try {
  await connect()
  let n = 0
  for (const f of ordered) {
    await withRetry(f, async () => {
      await client.ensureDir(posix.join(REMOTE, posix.dirname(f)))
      await client.uploadFrom(join(DIST, f), posix.join(REMOTE, f))
    })
    n++
    if (n % 25 === 0) console.log(`  …${n}/${ordered.length}`)
  }
  console.log(`Đã upload ${n} file lên ${FTP_HOST}${REMOTE}`)

  // Dọn asset cũ (tên có hash) không còn trong bản build mới
  const keep = new Set(files.filter(f => f.startsWith('assets/')).map(f => f.slice('assets/'.length)))
  const remoteAssets = await withRetry('list assets', () => client.list(posix.join(REMOTE, 'assets')))
  let removed = 0
  for (const item of remoteAssets) {
    if (item.isFile && !keep.has(item.name)) {
      await withRetry(item.name, () => client.remove(posix.join(REMOTE, 'assets', item.name)))
      removed++
    }
  }
  if (removed) console.log(`Đã xoá ${removed} asset cũ`)
} catch (err) {
  console.error('Deploy FTP lỗi:', err instanceof Error ? err.message : err)
  process.exitCode = 1
} finally {
  client.close()
}

if (SITE_URL && !process.exitCode) {
  const r = await fetch(SITE_URL, { redirect: 'follow' }).catch(e => ({ ok: false, status: e.message }))
  console.log(`Kiểm tra ${SITE_URL}: ${r.ok ? 'OK' : 'LỖI'} (${r.status})`)
  if (r.ok) {
    const pp = r.headers.get('permissions-policy')
    console.log(`  Permissions-Policy: ${pp ?? '(thiếu — điểm danh GPS có thể không chạy)'}`)
  }
}
