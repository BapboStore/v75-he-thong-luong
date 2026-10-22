// =====================================================================
// V75 – Tạo tài khoản cho mọi NV đang làm việc chưa có tài khoản (v0.36)
// Đăng nhập = CCCD (email kỹ thuật cccd@v75.local), MK mặc định 8888V75,
// must_change_password = true, vai trò 'user', gắn phòng ban + hồ sơ NV.
// Chạy: node supabase/scripts/create-employee-accounts.mjs [--dry-run]
// Yêu cầu env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// =====================================================================
import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = process.env.SUPABASE_URL
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY
const DRY_RUN = process.argv.includes('--dry-run')
const DEFAULT_PASSWORD = '8888V75'
const CCCD_REGEX = /^[0-9]{9,12}$/

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const mask = (cccd) => `***${cccd.slice(-4)}`

async function main () {
  const [{ data: emps, error: e1 }, { data: users, error: e2 }] = await Promise.all([
    supabase.from('employees').select('id, cccd, department_id').eq('status', 'dang_lam_viec'),
    supabase.from('users').select('cccd, employee_id'),
  ])
  if (e1) throw e1
  if (e2) throw e2

  const hasEmp = new Set(users.map(u => u.employee_id).filter(Boolean))
  const hasCccd = new Set(users.map(u => u.cccd))
  const targets = emps.filter(e => CCCD_REGEX.test(e.cccd ?? '') && !hasEmp.has(e.id) && !hasCccd.has(e.cccd))
  console.log(`NV đang làm việc: ${emps.length} · cần tạo tài khoản: ${targets.length}${DRY_RUN ? ' (dry-run)' : ''}`)
  if (DRY_RUN) return

  let ok = 0
  const fails = []
  for (const e of targets) {
    const { data: created, error: authErr } = await supabase.auth.admin.createUser({
      email: `${e.cccd}@v75.local`, password: DEFAULT_PASSWORD, email_confirm: true,
    })
    if (authErr || !created?.user) { fails.push(`${mask(e.cccd)}: auth — ${authErr?.message}`); continue }

    const { error: dbErr } = await supabase.from('users').insert({
      id: created.user.id, cccd: e.cccd, role: 'user', must_change_password: true,
      failed_attempts: 0, is_active: true, department_id: e.department_id, employee_id: e.id,
    })
    if (dbErr) {
      await supabase.auth.admin.deleteUser(created.user.id)
      fails.push(`${mask(e.cccd)}: users — ${dbErr.message} (đã rollback)`)
      continue
    }
    ok++
  }

  await supabase.from('activity_logs').insert({
    user_cccd: null, action: 'admin.bulk_create_users', entity_type: 'users', entity_id: null,
    old_value: null, new_value: { created: ok, failed: fails.length, source: 'create-employee-accounts.mjs' },
  })

  console.log(`Đã tạo ${ok}/${targets.length} tài khoản.`)
  if (fails.length) console.log(`Lỗi ${fails.length}:\n  ${fails.join('\n  ')}`)
}

main().catch(err => { console.error(err); process.exit(1) })
