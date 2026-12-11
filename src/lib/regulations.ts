/**
 * Quy trình quy chế (v0.50.0, migration 063) — kiểu dữ liệu + hàm thuần
 * (đặt tên thư mục/file, hạn ban hành, tìm kiếm, sắp xếp cây).
 */

export type RegStatus = 'du_thao' | 'hien_hanh' | 'da_thay_the'

export const REG_STATUS_LABEL: Record<RegStatus, string> = {
  du_thao: 'Đang dự thảo',
  hien_hanh: 'Hiện hành',
  da_thay_the: 'Đã bị thay thế',
}

export interface RegInfo {
  so_hieu: string | null
  ten_van_ban: string | null
  ngay_ban_hanh: string | null
  ngay_hieu_luc: string | null
  nguoi_ky: string | null
  nguoi_phu_trach: string | null
  can_cu: string | null
  vb_bi_thay_the: string | null
  ghi_chu: string | null
}

export interface RegFolder extends RegInfo {
  id: string
  parent_id: string | null
  code: string
  short_name: string
  sort_order: number
  trang_thai: RegStatus
  han_ban_hanh: string | null
  created_at: string
  updated_at: string
}

export interface RegVersion {
  id: string
  folder_id: string
  name: string
  info: Partial<RegInfo> & { trang_thai?: RegStatus }
  created_at: string
}

export type Compartment = 1 | 2 | 3

export interface RegFile {
  id: string
  folder_id: string
  compartment: Compartment
  version_id: string | null
  file_name: string
  storage_path: string
  file_type: string | null
  file_size: number | null
  sort_order: number
  uploaded_at: string
}

export const COMPARTMENTS: { n: Compartment; title: string; hint: string }[] = [
  { n: 1, title: '01. Văn bản hiện hành', hint: 'Bản ký, bản scan PDF, file Word đang có hiệu lực.' },
  { n: 2, title: '02. Văn bản thời kỳ trước', hint: 'Quyết định cũ đã bị thay thế — mỗi văn bản cũ là một thư mục con, tên bắt đầu bằng năm ban hành.' },
  { n: 3, title: '03. Hồ sơ xây dựng', hint: 'Căn cứ pháp lý → tờ trình → dự thảo lần 1, 2, 3… → ý kiến góp ý → biên bản họp → bản trình ký.' },
]

/** Loại hồ sơ ngăn 03, theo thứ tự xếp hồ sơ. `{n}` = lần dự thảo. */
export const STEP_KINDS = [
  'Can cu phap ly',
  'To trinh',
  'Du thao lan {n}',
  'Y kien gop y',
  'Bien ban hop',
  'Ban trinh ky',
  'Khac',
] as const
export const STEP_KIND_LABEL: Record<(typeof STEP_KINDS)[number], string> = {
  'Can cu phap ly': 'Căn cứ pháp lý',
  'To trinh': 'Tờ trình',
  'Du thao lan {n}': 'Dự thảo lần…',
  'Y kien gop y': 'Ý kiến góp ý',
  'Bien ban hop': 'Biên bản họp',
  'Ban trinh ky': 'Bản trình ký',
  'Khac': 'Tài liệu khác',
}

export const ACCEPT_FILES = '.pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.tif,.tiff'

/** Bỏ dấu tiếng Việt (đ → d) — dùng cho tên thư mục/file và tìm kiếm. */
export function unaccent(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
}

/** Ký tự không hợp lệ trong tên file Windows. */
function safeName(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim()
}

/** Tên thư mục chính theo quy tắc: "số hiệu_tên ngắn không dấu" (VD 3575_Quy dinh chuc nang nhiem vu). */
export function folderDirName(f: Pick<RegFolder, 'code' | 'short_name'>): string {
  const name = safeName(unaccent(f.short_name))
  const code = safeName(f.code ?? '')
  return code ? `${code}_${name}` : name
}

export function fileExt(name: string): string {
  const m = /\.[a-z0-9]{1,6}$/i.exec(name)
  return m ? m[0].toLowerCase() : ''
}

/** Tên file ngăn 03: "NN_<loại>[_<mô tả>].ext", VD 03_Du thao lan 1.docx. */
export function stepFileName(index: number, kind: string, draftNo: number, note: string, original: string): string {
  const k = kind.replace('{n}', String(Math.max(1, draftNo)))
  const extra = safeName(unaccent(note))
  return `${String(index).padStart(2, '0')}_${k}${extra ? `_${extra}` : ''}${fileExt(original)}`
}

/** Bỏ tiền tố số thứ tự "NN_" ở đầu tên. */
export function stripStepPrefix(name: string): string {
  return name.replace(/^\d{2,3}_/, '')
}

/**
 * Đánh số lại ngăn 03 theo thứ tự hiện có: trả về các file cần đổi
 * (tên mới có tiền tố 01_, 02_… và sort_order mới).
 */
export function renumberSteps(files: Pick<RegFile, 'id' | 'file_name' | 'sort_order'>[]): { id: string; file_name: string; sort_order: number }[] {
  const out: { id: string; file_name: string; sort_order: number }[] = []
  files.forEach((f, i) => {
    const file_name = `${String(i + 1).padStart(2, '0')}_${stripStepPrefix(f.file_name)}`
    const sort_order = i + 1
    if (file_name !== f.file_name || sort_order !== f.sort_order) out.push({ id: f.id, file_name, sort_order })
  })
  return out
}

/** Số lần dự thảo tiếp theo dựa vào tên file đã có ("Du thao lan N"). */
export function nextDraftNo(files: Pick<RegFile, 'file_name'>[]): number {
  let max = 0
  for (const f of files) {
    const m = /du thao lan (\d+)/i.exec(unaccent(f.file_name))
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max + 1
}

export const DEADLINE_WARN_DAYS = 30

/** Số ngày còn lại tới hạn ban hành (âm = quá hạn); null nếu không áp dụng. */
export function daysToDeadline(f: Pick<RegFolder, 'trang_thai' | 'han_ban_hanh'>, today: string): number | null {
  if (f.trang_thai !== 'du_thao' || !f.han_ban_hanh) return null
  const a = Date.parse(`${today}T00:00:00Z`)
  const b = Date.parse(`${f.han_ban_hanh}T00:00:00Z`)
  if (Number.isNaN(a) || Number.isNaN(b)) return null
  return Math.round((b - a) / 86_400_000)
}

/** Đánh dấu đỏ: đang dự thảo và hạn ban hành trong 30 ngày tới (hoặc đã quá hạn). */
export function isDeadlineNear(f: Pick<RegFolder, 'trang_thai' | 'han_ban_hanh'>, today: string, days = DEADLINE_WARN_DAYS): boolean {
  const d = daysToDeadline(f, today)
  return d !== null && d <= days
}

/** Chuỗi tìm kiếm chuẩn hoá (không dấu, chữ thường). */
export function norm(s: string | null | undefined): string {
  return unaccent(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/**
 * Khớp tìm kiếm theo số hiệu, tên văn bản/thư mục, người phụ trách, năm
 * (năm ban hành / hiệu lực / hạn, và tên thư mục con ngăn 02 bắt đầu bằng năm).
 * Mọi từ trong câu tìm phải khớp.
 */
export function matchesQuery(f: RegFolder, versions: RegVersion[], q: string): boolean {
  const words = norm(q).split(' ').filter(Boolean)
  if (!words.length) return true
  const hay = norm([
    f.so_hieu, f.ten_van_ban, f.short_name, f.code, folderDirName(f), f.nguoi_phu_trach, f.nguoi_ky,
    f.ngay_ban_hanh?.slice(0, 4), f.ngay_hieu_luc?.slice(0, 4), f.han_ban_hanh?.slice(0, 4),
    ...versions.flatMap(v => [v.name, v.info.so_hieu, v.info.ten_van_ban, v.info.nguoi_phu_trach]),
  ].filter(Boolean).join(' | '))
  return words.every(w => hay.includes(w))
}

export function sortFolders<T extends Pick<RegFolder, 'sort_order' | 'short_name'>>(list: T[]): T[] {
  return [...list].sort((a, b) => a.sort_order - b.sort_order || a.short_name.localeCompare(b.short_name, 'vi'))
}

/** Thư mục con ngăn 02 xếp theo thời kỳ — mới nhất lên đầu (tên bắt đầu bằng năm). */
export function sortVersions(list: RegVersion[]): RegVersion[] {
  return [...list].sort((a, b) => b.name.localeCompare(a.name, 'vi', { numeric: true }))
}

/** Đường dẫn từ gốc tới thư mục (để hiện breadcrumb). */
export function folderPath(id: string | null, byId: Map<string, RegFolder>): RegFolder[] {
  const out: RegFolder[] = []
  const seen = new Set<string>()
  let cur = id ? byId.get(id) : undefined
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    out.unshift(cur)
    cur = cur.parent_id ? byId.get(cur.parent_id) : undefined
  }
  return out
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return d && m && y ? `${d}/${m}/${y}` : iso
}

export function fmtSize(n: number | null | undefined): string {
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
