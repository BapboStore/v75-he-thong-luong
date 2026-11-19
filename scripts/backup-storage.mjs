// Sao lưu FILE trên Supabase Storage (hoá đơn Mia, ảnh bản tin, văn bản, ảnh chuyến...)
// về thư mục máy. Chạy tăng dần: file đã có cùng kích thước thì bỏ qua.
// Dùng: node --env-file=.env.backup scripts/backup-storage.mjs
import { createClient } from '@supabase/supabase-js'
import { mkdirSync, existsSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'

const URL = process.env.SUPABASE_URL
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY
const OUT = join(process.env.BACKUP_DIR || 'G:\\Data\\V75-Backup', 'storage')
if (!URL || !KEY) { console.error('Thiếu SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY trong .env.backup'); process.exit(1) }

const sb = createClient(URL, KEY, { auth: { persistSession: false } })

async function listAll(bucket, prefix = '') {
  const files = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset })
    if (error) throw new Error(`${bucket}/${prefix}: ${error.message}`)
    for (const it of data) {
      const p = prefix ? `${prefix}/${it.name}` : it.name
      if (it.id === null) files.push(...await listAll(bucket, p))   // thư mục
      else files.push({ path: p, size: it.metadata?.size ?? -1 })
    }
    if (data.length < 1000) break
  }
  return files
}

const { data: buckets, error } = await sb.storage.listBuckets()
if (error) { console.error('Không đọc được danh sách bucket:', error.message); process.exit(1) }

let total = 0, downloaded = 0, failed = 0
for (const b of buckets) {
  const files = await listAll(b.name)
  for (const f of files) {
    total++
    const dest = join(OUT, b.name, ...f.path.split('/'))
    if (existsSync(dest) && statSync(dest).size === f.size) continue
    const { data, error: dErr } = await sb.storage.from(b.name).download(f.path)
    if (dErr) { failed++; console.error(`  LỖI ${b.name}/${f.path}: ${dErr.message}`); continue }
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, Buffer.from(await data.arrayBuffer()))
    downloaded++
  }
}
console.log(`Storage: ${buckets.length} bucket, ${total} file, tải mới ${downloaded}, lỗi ${failed}`)
if (failed) process.exit(2)
