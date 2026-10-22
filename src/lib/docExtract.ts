/**
 * Văn phòng cá nhân — bóc tách thông tin văn bản đến (v0.33).
 *
 * Văn bản hành chính VN trình bày theo Nghị định 30/2020/NĐ-CP (và Hướng
 * dẫn 36-HD/VPTW với văn bản Đảng): góc trái là cơ quan chủ quản + cơ quan
 * ban hành + "Số: 12/QĐ-UBND" (+ "V/v ..." với công văn); góc phải là quốc
 * hiệu/tiêu ngữ + "Hà Nội, ngày 05 tháng 10 năm 2026"; giữa trang là tên
 * loại (QUYẾT ĐỊNH, KẾ HOẠCH...) + trích yếu. Toàn bộ phần dưới chỉ là
 * GỢI Ý theo cấu trúc đó — người dùng luôn xem lại & sửa được trên UI.
 *
 * Phần parse là hàm thuần (nhận text) để test được bằng vitest; phần đọc
 * file (PDF qua pdfjs, DOCX qua SheetJS CFB) nạp động khi cần.
 */

export interface DocFields {
  noi_ban_hanh: string | null
  so_ky_hieu: string | null
  /** yyyy-mm-dd */
  ngay_van_ban: string | null
  trich_yeu: string | null
  /** yyyy-mm-dd */
  deadline: string | null
  /** Câu chứa hạn xử lý — để người dùng đối chiếu nhanh. */
  deadline_note: string | null
}

export interface CategoryForMatch {
  id: string
  name: string
  keywords: string[]
}

/** Trần lưu văn bản trích được trong DB (đủ để tìm kiếm/phân loại lại). */
export const CONTENT_TEXT_MAX = 60_000

// ─── Tiện ích ngày ───────────────────────────────────────────────────────────

function pad2(n: number): string { return String(n).padStart(2, '0') }

function toIso(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCMonth() !== m - 1) return null // 31/02...
  return `${y}-${pad2(m)}-${pad2(d)}`
}

function normYear(y: number): number { return y < 100 ? 2000 + y : y }

function addDays(iso: string, n: number, workingOnly: boolean): string {
  const dt = new Date(iso + 'T00:00:00Z')
  if (!workingOnly) {
    dt.setUTCDate(dt.getUTCDate() + n)
  } else {
    let left = n
    while (left > 0) {
      dt.setUTCDate(dt.getUTCDate() + 1)
      const wd = dt.getUTCDay()
      if (wd !== 0 && wd !== 6) left--
    }
  }
  return dt.toISOString().slice(0, 10)
}

function lastDayOfMonth(y: number, m: number): string {
  const dt = new Date(Date.UTC(y, m, 0))
  return dt.toISOString().slice(0, 10)
}

// ─── Chuẩn hoá text ──────────────────────────────────────────────────────────

const MOTTO_RES: RegExp[] = [
  /C[ỘO]NG\s+H[ÒOÓ]A\s+X[ÃA]\s+H[ỘO]I\s+CH[ỦU]\s+NGH[ĨI]A\s+VI[ỆE]T\s+NAM/giu,
  /Đ[ộo]c\s+l[ậa]p\s*[-–—]\s*T[ựu]\s+do\s*[-–—]\s*H[ạa]nh\s+ph[úu]c/giu,
  /ĐẢNG\s+CỘNG\s+SẢN\s+VIỆT\s+NAM/gu,
]
/** "Hà Nội, ngày 05 tháng 10 năm 2026" / ", ngày   tháng  năm 2026" ở cuối dòng. */
const PLACE_DATE_TAIL = /[\p{L}\s.]{0,40},\s*ngày\b.*$/iu
const DATE_VN_RE = /ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})\s+năm\s+(\d{4})/iu

/** Dấu cách không ngắt (NBSP…) hay gặp trong PDF/DOCX — dựng bằng mã để tránh ký tự ẩn trong mã nguồn. */
const NBSP_RE = new RegExp('[' + String.fromCharCode(0xa0, 0x2007, 0x202f) + ']', 'g')

function cleanLines(text: string): string[] {
  return text
    .replace(NBSP_RE, ' ')
    .split(/\r?\n/)
    .map(l => l.replace(/[ \t]+/g, ' ').trim())
    .filter(l => l !== '')
}

function stripMotto(line: string): string {
  let s = line
  for (const re of MOTTO_RES) s = s.replace(re, ' ')
  return s.replace(/\s+/g, ' ').trim()
}

/** Dòng chỉ gồm gạch/sao/chấm (đường kẻ dưới tên cơ quan, quốc hiệu). */
function isRule(line: string): boolean {
  return /^[\s\-–—_*.=~·•]+$/.test(line)
}

function isMostlyUpper(s: string): boolean {
  const letters = s.match(/\p{L}/gu) ?? []
  if (letters.length < 2) return false
  const upper = letters.filter(c => c === c.toLocaleUpperCase('vi') && c !== c.toLocaleLowerCase('vi'))
  return upper.length / letters.length >= 0.75
}

function sentenceCase(s: string): string {
  const lower = s.toLocaleLowerCase('vi')
  return lower.charAt(0).toLocaleUpperCase('vi') + lower.slice(1)
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLocaleLowerCase('vi') + s.slice(1)
}

// ─── Các trường đầu văn bản ──────────────────────────────────────────────────

const SO_LINE_RE = /(?:^|\s)Số\s*[:：.]?\s*(\d.*)$/u

function findSoKyHieu(lines: string[]): { value: string | null; index: number } {
  const limit = Math.min(lines.length, 25)
  for (let i = 0; i < limit; i++) {
    const m = lines[i].match(SO_LINE_RE)
    if (!m) continue
    // PDF hay chèn dấu cách quanh "/" và "-": "12 / QĐ - UBND" → "12/QĐ-UBND"
    const v = m[1].replace(/\s*([/-])\s*/g, '$1').split(/\s/)[0].replace(/[.,;:]+$/, '')
    if (/\d/.test(v) && v.includes('/')) return { value: v, index: i }
  }
  return { value: null, index: -1 }
}

function findNgayVanBan(lines: string[]): string | null {
  const head = lines.slice(0, 25).join('\n')
  const m = head.match(DATE_VN_RE) ?? lines.join('\n').match(DATE_VN_RE)
  if (m) return toIso(Number(m[3]), Number(m[2]), Number(m[1]))
  const m2 = head.match(/,\s*ngày\s+(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})/iu)
  if (m2) return toIso(Number(m2[3]), Number(m2[2]), Number(m2[1]))
  return null
}

function findNoiBanHanh(lines: string[], soIndex: number): string | null {
  const end = soIndex >= 0 ? soIndex : Math.min(lines.length, 4)
  const parts: string[] = []
  for (let i = 0; i < end && i < 12; i++) {
    let s = stripMotto(lines[i]).replace(PLACE_DATE_TAIL, '').trim()
    // Phần trước "Số:" nếu Số nằm cùng dòng
    s = s.replace(/\bSố\s*[:：].*$/u, '').trim()
    if (!s || isRule(s)) continue
    s = s.replace(/[\s\-–—_*]+$/, '').trim()
    if (s && isMostlyUpper(s)) parts.push(s)
  }
  if (parts.length === 0) return null
  // Dòng trên = cơ quan chủ quản, dòng dưới = cơ quan BAN HÀNH (cái cần lấy).
  // Tên cơ quan dài bị xuống dòng ("ỦY BAN NHÂN DÂN" / "THÀNH PHỐ HÀ NỘI"):
  // dòng cuối không mở đầu bằng loại cơ quan → ghép với dòng trên.
  let name = parts[parts.length - 1]
  if (parts.length >= 2 && !ORG_TYPE_RE.test(name)) name = `${parts[parts.length - 2]} ${name}`
  return toOrgCase(name)
}

/** Loại cơ quan đứng đầu tên ("VỤ ...", "SỞ ...", "ĐẢNG ỦY ..."). Cụm dài đặt trước cụm ngắn. */
const ORG_TYPES = [
  'tổng công ty', 'tổng cục', 'tổng liên đoàn', 'trung tâm', 'văn phòng', 'chi cục', 'học viện', 'bệnh viện',
  'viện kiểm sát', 'tòa án', 'toà án', 'kho bạc', 'ngân hàng', 'thanh tra', 'công ty', 'liên đoàn',
  'đảng ủy', 'đảng uỷ', 'đảng bộ', 'chi bộ', 'ủy ban', 'uỷ ban', 'hội đồng', 'công đoàn', 'đoàn',
  'bộ', 'sở', 'cục', 'vụ', 'ban', 'phòng', 'viện', 'trường', 'đội', 'hội',
]
const ORG_TYPE_RE = new RegExp(`^(?:${ORG_TYPES.join('|')})(?:\\s|$)`, 'iu')
const PLACE_RE = /(^|\s)(tỉnh|thành phố|thị xã|thị trấn|quận|huyện|xã|phường|đặc khu)\s+(.+)$/u
/** Cụm sau loại cơ quan vẫn viết thường theo quy tắc (Ủy ban nhân dân, Hội đồng nhân dân...). */
const KEEP_LOWER_AFTER_TYPE = /^(nhân dân|thường vụ|chấp hành|kiểm tra)\b/u
const PROPER_WORDS: [RegExp, string][] = [
  [/việt nam/gu, 'Việt Nam'], [/chính phủ/gu, 'Chính phủ'], [/quốc hội/gu, 'Quốc hội'],
  [/trung ương/gu, 'Trung ương'], [/nhà nước/gu, 'Nhà nước'], [/hồ chí minh/gu, 'Hồ Chí Minh'],
]

function capFirst(s: string): string {
  return s.charAt(0).toLocaleUpperCase('vi') + s.slice(1)
}

/**
 * "VỤ TỔ CHỨC CÁN BỘ" → "Vụ Tổ chức cán bộ" ; "BỘ NỘI VỤ" → "Bộ Nội vụ" ;
 * "ỦY BAN NHÂN DÂN THÀNH PHỐ HÀ NỘI" → "Ủy ban nhân dân thành phố Hà Nội".
 * Viết hoa theo quy tắc tên cơ quan (Phụ lục II NĐ 30/2020): chữ đầu loại cơ
 * quan + chữ đầu của tên riêng; địa danh viết hoa mọi âm tiết; mã có chữ số
 * (V75, K20) giữ nguyên.
 */
export function toOrgCase(raw: string): string {
  const keepCodes = new Map<string, string>()
  for (const w of raw.split(/\s+/)) if (/\d/.test(w)) keepCodes.set(w.toLocaleLowerCase('vi'), w)
  let s = raw.replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi')
  let place = ''
  const pm = s.match(PLACE_RE)
  if (pm && pm.index !== undefined) {
    const start = pm.index + pm[1].length
    place = `${pm[2]} ${pm[3].split(' ').map(capFirst).join(' ')}`
    s = s.slice(0, start).trim()
  }
  if (s) {
    const t = ORG_TYPES.find(o => s === o || s.startsWith(o + ' '))
    if (t) {
      const rest = s.slice(t.length).trim()
      s = capFirst(t) + (rest ? ' ' + (KEEP_LOWER_AFTER_TYPE.test(rest) ? rest : capFirst(rest)) : '')
    } else {
      s = capFirst(s)
    }
  }
  let out = s ? (place ? `${s} ${place}` : s) : capFirst(place)
  for (const [re, v] of PROPER_WORDS) out = out.replace(re, v)
  return out.split(' ').map(w => keepCodes.get(w) ?? w).join(' ')
}

/** Mã loại văn bản đứng trước mã cơ quan trong số ký hiệu ("56/QĐ-UBND"). */
const DOC_TYPE_CODES = new Set([
  'QĐ', 'NQ', 'CT', 'QC', 'QYĐ', 'TB', 'HD', 'CTr', 'KH', 'PA', 'ĐA', 'DA', 'BC', 'BB', 'TTr', 'HĐ', 'CĐ',
  'GM', 'GGT', 'GUQ', 'GNP', 'PC', 'PG', 'TC', 'TL', 'KL', 'NĐ', 'TT', 'TTLT', 'L', 'UBTVQH', 'CV', 'HD',
].map(c => c.toLocaleUpperCase('vi')))

/** Mã cơ quan ban hành trong số ký hiệu: "3155/TCCB-QLCB" → TCCB ; "56/QĐ-UBND" → UBND. */
export function issuerCodeFromSo(so: string | null | undefined): string | null {
  if (!so || !so.includes('/')) return null
  const segs = so.split('/').slice(1).join('-').split('-').filter(x => /\p{L}/u.test(x) && !/^\d+$/.test(x))
  if (segs.length === 0) return null
  const first = segs[0].toLocaleUpperCase('vi')
  if (DOC_TYPE_CODES.has(first) && segs.length > 1) return segs[1]
  return segs[0]
}

/** Từ điển mã cơ quan hay gặp — dùng khi chỉ có số ký hiệu (bản scan không đọc được đầu văn bản). */
export const ISSUER_ABBR: Record<string, string> = {
  TCCB: 'Vụ Tổ chức cán bộ', KHTC: 'Vụ Kế hoạch - Tài chính', TTr: 'Thanh tra', VP: 'Văn phòng',
  PC: 'Vụ Pháp chế', HTQT: 'Vụ Hợp tác quốc tế', KHCN: 'Vụ Khoa học và Công nghệ', TCCV: 'Vụ Tổ chức công chức',
  CP: 'Chính phủ', TTg: 'Thủ tướng Chính phủ', VPCP: 'Văn phòng Chính phủ',
  BNV: 'Bộ Nội vụ', BTC: 'Bộ Tài chính', BQP: 'Bộ Quốc phòng', BCA: 'Bộ Công an', BYT: 'Bộ Y tế',
  BXD: 'Bộ Xây dựng', BGTVT: 'Bộ Giao thông vận tải', BGDĐT: 'Bộ Giáo dục và Đào tạo',
  BLĐTBXH: 'Bộ Lao động - Thương binh và Xã hội', BNG: 'Bộ Ngoại giao', BTP: 'Bộ Tư pháp',
  BKHĐT: 'Bộ Kế hoạch và Đầu tư', BCT: 'Bộ Công Thương', BTTTT: 'Bộ Thông tin và Truyền thông',
  BHXH: 'Bảo hiểm xã hội', KBNN: 'Kho bạc Nhà nước', UBND: 'Ủy ban nhân dân', HĐND: 'Hội đồng nhân dân',
  TLĐ: 'Tổng Liên đoàn Lao động Việt Nam', CĐ: 'Công đoàn', ĐU: 'Đảng ủy', ĐUK: 'Đảng ủy Khối', TU: 'Tỉnh ủy', TƯ: 'Ban Chấp hành Trung ương',
}

/** Mã cơ quan → tên đầy đủ: ưu tiên tên người dùng đã sửa ở văn bản trước (learned), rồi từ điển. */
export function expandIssuerCode(code: string | null, learned?: Map<string, string>): string | null {
  if (!code) return null
  const k = code.toLocaleUpperCase('vi')
  const fromLearned = learned?.get(k)
  if (fromLearned) return fromLearned
  const hit = Object.entries(ISSUER_ABBR).find(([a]) => a.toLocaleUpperCase('vi') === k)
  return hit ? hit[1] : code
}

/** Học từ các văn bản đã lưu: mã cơ quan trong số ký hiệu → nơi ban hành (tên đầy đủ, đã được người dùng duyệt). */
export function learnIssuers(docs: { so_ky_hieu: string | null; noi_ban_hanh: string | null }[]): Map<string, string> {
  const m = new Map<string, string>()
  for (const d of docs) {
    const code = issuerCodeFromSo(d.so_ky_hieu)
    const name = d.noi_ban_hanh?.trim()
    // Chỉ học tên đầy đủ (có chữ thường) — bỏ các bản ghi còn để nguyên mã "TCCB"
    if (code && name && /\p{Ll}/u.test(name) && !m.has(code.toLocaleUpperCase('vi'))) m.set(code.toLocaleUpperCase('vi'), name)
  }
  return m
}

const DOC_TYPES = [
  'QUYẾT ĐỊNH', 'THÔNG BÁO', 'KẾ HOẠCH', 'CHỈ THỊ', 'NGHỊ QUYẾT', 'BÁO CÁO', 'TỜ TRÌNH',
  'HƯỚNG DẪN', 'CÔNG ĐIỆN', 'GIẤY MỜI', 'GIẤY TRIỆU TẬP', 'CHƯƠNG TRÌNH', 'QUY ĐỊNH',
  'QUY CHẾ', 'PHƯƠNG ÁN', 'ĐỀ ÁN', 'THÔNG TƯ', 'NGHỊ ĐỊNH', 'KẾT LUẬN', 'BIÊN BẢN',
  'CÔNG VĂN', 'THÔNG TRI', 'CHỈ LỆNH', 'MỆNH LỆNH', 'DANH SÁCH',
]
const STOP_LINE_RE = /^(Căn cứ|Kính gửi|Thực hiện|Theo|Để|Nhằm|Thi hành|Xét|Trên cơ sở|Phần|Điều\s+\d|[IVX]+\.|\d+\.|[a-z]\)|Nơi nhận)/u
const SIGNER_RE = /^(GIÁM ĐỐC|PHÓ GIÁM ĐỐC|BỘ TRƯỞNG|CHỦ TỊCH|TƯ LỆNH|CỤC TRƯỞNG|THỦ TRƯỞNG|HIỆU TRƯỞNG|VIỆN TRƯỞNG|TỔNG|ỦY BAN|UỶ BAN|BAN |ĐẢNG ỦY|ĐẢNG UỶ|CHÍNH ỦY|CHÍNH UỶ|TRƯỞNG|BAN CHẤP HÀNH)/u

function cleanTrichYeuLine(l: string): string {
  return stripMotto(l).replace(PLACE_DATE_TAIL, '').replace(/\s+/g, ' ').trim()
}

function findTrichYeu(lines: string[]): string | null {
  const limit = Math.min(lines.length, 40)
  let typeLabel: string | null = null
  let typeIdx = -1
  for (let i = 0; i < limit; i++) {
    const l = cleanTrichYeuLine(lines[i])
    const t = DOC_TYPES.find(dt => l === dt || (l.startsWith(dt + ' ') && isMostlyUpper(l)))
    if (t) { typeLabel = t; typeIdx = i; break }
  }

  // 1) "V/v ..." (công văn) hoặc "Về việc ..." (quyết định, thông báo...)
  for (let i = 0; i < limit; i++) {
    const l = cleanTrichYeuLine(lines[i])
    const m = l.match(/^(?:V\/v|V\/V|v\/v|Về\s+việc|VỀ\s+VIỆC)\s*[:.]?\s*(.+)$/u)
    if (!m) continue
    let s = m[1]
    for (let j = i + 1; j < Math.min(i + 4, lines.length); j++) {
      const n = cleanTrichYeuLine(lines[j])
      // Dòng nối tiếp của trích yếu thường bắt đầu bằng chữ thường
      if (!n || STOP_LINE_RE.test(n) || !/^[\p{Ll}(“"]/u.test(n)) break
      s += ' ' + n
    }
    s = s.replace(/[\s.;,]+$/, '')
    if (typeLabel && typeIdx < i && typeLabel !== 'CÔNG VĂN') {
      return `${sentenceCase(typeLabel)} về việc ${lowerFirst(s)}`
    }
    return s.charAt(0).toLocaleUpperCase('vi') + s.slice(1)
  }

  // 2) Tên loại + dòng ngay sau (KẾ HOẠCH / Tổ chức hội thao...)
  if (typeLabel && typeIdx >= 0) {
    const rest = cleanTrichYeuLine(lines[typeIdx]).slice(typeLabel.length).trim()
    const parts: string[] = rest ? [rest] : []
    for (let j = typeIdx + 1; j < Math.min(typeIdx + 4, lines.length); j++) {
      const n = cleanTrichYeuLine(lines[j])
      if (!n || isRule(n)) { if (parts.length) break; else continue }
      if (STOP_LINE_RE.test(n) || SIGNER_RE.test(n)) break
      // Dòng thứ 2 trở đi chỉ nối khi là phần tiếp của câu (chữ thường) hoặc
      // trích yếu viết hoa toàn bộ trải 2 dòng — tránh ăn sang câu nội dung.
      const prev = parts[parts.length - 1]
      if (prev && !/^[\p{Ll}(“"]/u.test(n) && !(isMostlyUpper(prev) && isMostlyUpper(n))) break
      parts.push(n)
      if (/[.:]$/.test(n)) break
    }
    if (parts.length) {
      let subject = parts.join(' ').replace(/[\s.;,:]+$/, '')
      if (isMostlyUpper(subject)) subject = subject.toLocaleLowerCase('vi')
      return `${sentenceCase(typeLabel)} ${lowerFirst(subject)}`
    }
    return sentenceCase(typeLabel)
  }
  return null
}

// ─── Hạn xử lý ───────────────────────────────────────────────────────────────

/** Từ khoá mạnh: chắc chắn là hạn chót. */
const STRONG_KW = /(trước|chậm nhất|hạn chót|hạn cuối|thời hạn|hạn nộp|hạn gửi|không muộn hơn|không quá|hoàn thành|hoàn thiện|xong|kết thúc|gửi về|gửi văn bản về|báo cáo về|nộp về|đến hết|trong ngày)[^.;]{0,45}$/iu
/** Từ khoá yếu: lịch họp/sự kiện (giấy mời) — chỉ dùng khi không có từ khoá mạnh. */
const WEAK_KW = /(vào\s+(?:lúc|hồi)|lúc\s+\d|hồi\s+\d|thời gian\s*[:：]|tổ chức vào|có mặt)[^.;]{0,45}$/iu

interface DateHit { iso: string; strong: boolean; start: number; end: number }

function inferYear(day: number, month: number, base: string | null): string | null {
  const ref = base ?? new Date().toISOString().slice(0, 10)
  const y = Number(ref.slice(0, 4))
  let iso = toIso(y, month, day)
  if (iso && base && iso < addDays(base, -30, false)) iso = toIso(y + 1, month, day)
  return iso
}

function findDeadline(flat: string, ngayVanBan: string | null): { deadline: string | null; note: string | null } {
  const hits: DateHit[] = []
  const pushHit = (iso: string | null, start: number, end: number) => {
    if (!iso) return
    const before = flat.slice(Math.max(0, start - 90), start)
    // Không tính ngày của văn bản khác được viện dẫn ("Căn cứ Quyết định số ... ngày ...")
    if (/(số\s*[\d\w/-]+\s*)ngày\s*$/iu.test(before)) return
    if (/(kể từ|có hiệu lực|từ ngày)\s*(ngày)?\s*$/iu.test(before)) return
    const strong = STRONG_KW.test(before)
    const weak = !strong && WEAK_KW.test(before)
    if (!strong && !weak) return
    if (ngayVanBan && iso < ngayVanBan) return
    hits.push({ iso, strong, start, end })
  }

  // ngày 20 tháng 10 (năm 2026)
  for (const m of flat.matchAll(/ngày\s+(\d{1,2})\s+tháng\s+(\d{1,2})(?:\s+năm\s+(\d{4}))?/giu)) {
    const d = Number(m[1]), mo = Number(m[2])
    const iso = m[3] ? toIso(Number(m[3]), mo, d) : inferYear(d, mo, ngayVanBan)
    pushHit(iso, m.index!, m.index! + m[0].length)
  }
  // 20/10(/2026) — không nằm trong số ký hiệu ("12/2026/NĐ-CP")
  for (const m of flat.matchAll(/(?<![\d/\w])(\d{1,2})\s*[/\-.]\s*(\d{1,2})(?:\s*[/\-.]\s*(\d{4}|\d{2}))?(?![\d/\w])/gu)) {
    const d = Number(m[1]), mo = Number(m[2])
    const iso = m[3] ? toIso(normYear(Number(m[3])), mo, d) : inferYear(d, mo, ngayVanBan)
    pushHit(iso, m.index!, m.index! + m[0].length)
  }

  // "trong thời hạn 05 (năm) ngày làm việc kể từ ngày ký/nhận"
  const rel = flat.match(/trong\s+(?:thời\s+hạn|vòng)?\s*(\d{1,3})\s*(?:\([^)]{0,15}\)\s*)?ngày(\s+làm\s+việc)?[^.;]{0,25}kể\s+từ\s+(?:ngày\s+)?(?:ký|nhận|ban\s+hành)/iu)
  let relHit: DateHit | null = null
  if (rel && rel.index !== undefined) {
    const base = ngayVanBan ?? new Date().toISOString().slice(0, 10)
    relHit = { iso: addDays(base, Number(rel[1]), !!rel[2]), strong: true, start: rel.index, end: rel.index + rel[0].length }
  }

  // "hoàn thành trong tháng 10/2026" → ngày cuối tháng
  const inMonth = flat.match(/(hoàn thành|xong|thực hiện|triển khai|tổ chức|báo cáo)[^.;]{0,40}trong\s+tháng\s+(\d{1,2})(?:\s*(?:\/|năm)\s*(\d{4}))?/iu)
  let monthHit: DateHit | null = null
  if (inMonth && inMonth.index !== undefined) {
    const mo = Number(inMonth[2])
    const y = inMonth[3] ? Number(inMonth[3]) : Number((ngayVanBan ?? new Date().toISOString()).slice(0, 4))
    if (mo >= 1 && mo <= 12) {
      monthHit = { iso: lastDayOfMonth(y, mo), strong: true, start: inMonth.index, end: inMonth.index + inMonth[0].length }
    }
  }

  const strong = hits.filter(h => h.strong)
  if (relHit) strong.push(relHit)
  if (monthHit) strong.push(monthHit)
  const pool = strong.length ? strong : hits.filter(h => !h.strong)
  if (pool.length === 0) return { deadline: null, note: null }
  pool.sort((a, b) => a.iso.localeCompare(b.iso))
  const best = pool[0]

  // Trích câu chứa hạn: lùi tới dấu chấm/chấm phẩy gần nhất, tối đa ~140 ký tự
  let s = Math.max(0, best.start - 110)
  const cut = Math.max(flat.lastIndexOf('.', best.start - 1), flat.lastIndexOf(';', best.start - 1))
  if (cut >= s) s = cut + 1
  let e = Math.min(flat.length, best.end + 40)
  const nextDot = flat.slice(best.end).search(/[.;]/)
  if (nextDot >= 0 && best.end + nextDot < e) e = best.end + nextDot
  const note = flat.slice(s, e).replace(/\s+/g, ' ').trim()
  return { deadline: best.iso, note: note ? (s > 0 ? '…' : '') + note : null }
}

// ─── API chính ───────────────────────────────────────────────────────────────

/** Bóc tách các trường của văn bản hành chính từ text thô. */
export function parseOfficialDoc(text: string): DocFields {
  const lines = cleanLines(text)
  if (lines.length === 0) {
    return { noi_ban_hanh: null, so_ky_hieu: null, ngay_van_ban: null, trich_yeu: null, deadline: null, deadline_note: null }
  }
  const so = findSoKyHieu(lines)
  const ngay = findNgayVanBan(lines)
  const flat = lines.join(' ')
  const dl = findDeadline(flat, ngay)
  return {
    noi_ban_hanh: findNoiBanHanh(lines, so.index),
    so_ky_hieu: so.value,
    ngay_van_ban: ngay,
    trich_yeu: findTrichYeu(lines),
    deadline: dl.deadline,
    deadline_note: dl.note,
  }
}

function normForMatch(s: string): string {
  return s.normalize('NFC').toLocaleLowerCase('vi').replace(/\s+/g, ' ')
}

function countOcc(hay: string, needle: string): number {
  if (!needle) return 0
  let n = 0, i = 0
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length }
  return n
}

/**
 * Chọn đầu mục khớp nhất theo từ khoá (tên đầu mục cũng tính là 1 từ khoá).
 * Trích yếu nặng ×3, nơi ban hành ×2, nội dung tối đa 5 điểm/từ khoá.
 * Không khớp gì → null ("Chưa phân loại").
 */
export function classifyDoc(
  categories: CategoryForMatch[],
  doc: { trich_yeu?: string | null; noi_ban_hanh?: string | null; content_text?: string | null; file_name?: string | null },
): string | null {
  const ty = normForMatch(`${doc.trich_yeu ?? ''} ${doc.file_name ?? ''}`)
  const nb = normForMatch(doc.noi_ban_hanh ?? '')
  const ct = normForMatch(doc.content_text ?? '')
  let bestId: string | null = null
  let bestScore = 0
  for (const c of categories) {
    const kws = [c.name, ...c.keywords].map(k => normForMatch(k).trim()).filter(k => k.length >= 2)
    let score = 0
    for (const k of new Set(kws)) {
      score += countOcc(ty, k) * 3 + countOcc(nb, k) * 2 + Math.min(countOcc(ct, k), 5)
    }
    if (score > bestScore) { bestScore = score; bestId = c.id }
  }
  return bestId
}

/**
 * Tên file theo văn bản — cùng quy ước NV đang đặt tay:
 * "2026.09.09_3155-TCCB-QLCB_Thông tin Nghị định 233 ....pdf"
 * (ngày yyyy.mm.dd đứng đầu để file tự xếp theo thời gian khi sắp theo tên).
 */
export function buildDocFileName(
  f: { so_ky_hieu?: string | null; ngay_van_ban?: string | null; trich_yeu?: string | null },
  originalName: string,
): string {
  const dot = originalName.lastIndexOf('.')
  const ext = dot > 0 ? originalName.slice(dot).toLowerCase() : ''
  const base = dot > 0 ? originalName.slice(0, dot) : originalName
  const parts: string[] = []
  if (f.ngay_van_ban) parts.push(f.ngay_van_ban.replace(/-/g, '.'))
  if (f.so_ky_hieu) parts.push(f.so_ky_hieu.replace(/\//g, '-'))
  if (f.trich_yeu) {
    let t = f.trich_yeu.trim()
    if (t.length > 90) t = t.slice(0, 90).replace(/\s+\S*$/, '') + '…'
    parts.push(t)
  }
  const name = (parts.length ? parts.join('_') : base)
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return (name || 'van-ban') + ext
}

/**
 * Đọc thông tin từ TÊN FILE (NV thường đặt sẵn kiểu
 * "01_2026.09.09_3155-TCCB-QLCB_Thông tin Nghị định 233 ....pdf").
 * Chỉ tin ngày trong tên file khi tên file có cả số ký hiệu — tránh nhầm
 * ngày quét kiểu "scan_2026.10.11.pdf".
 */
export function parseFileName(name: string): Partial<DocFields> {
  const dot = name.lastIndexOf('.')
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize('NFC')
  const tokens = base.split(/_+/).map(t => t.trim()).filter(Boolean)
  let so: string | null = null
  let ngay: string | null = null
  const rest: string[] = []
  for (const t of tokens) {
    if (/^\d{1,3}$/.test(t)) continue // số thứ tự "01"
    let m = t.match(/^(\d{4})[.-](\d{1,2})[.-](\d{1,2})$/)
    if (m && !ngay) { ngay = toIso(Number(m[1]), Number(m[2]), Number(m[3])); if (ngay) continue }
    m = t.match(/^(\d{1,2})[.-](\d{1,2})[.-](\d{4})$/)
    if (m && !ngay) { ngay = toIso(Number(m[3]), Number(m[2]), Number(m[1])); if (ngay) continue }
    // "233-2026-NĐ-CP" → 233/2026/NĐ-CP
    m = t.match(/^(\d{1,6})[-/](\d{4})[-/](\p{Lu}[\p{Lu}0-9]*(?:-[\p{Lu}0-9]+)*)$/u)
    if (m && !so) { so = `${m[1]}/${m[2]}/${m[3]}`; continue }
    // "3155-TCCB-QLCB" → 3155/TCCB-QLCB
    m = t.match(/^(\d{1,6})[-/](\p{Lu}[\p{Lu}0-9]*(?:[-/][\p{Lu}0-9]+)*)$/u)
    if (m && !so) { so = `${m[1]}/${m[2].replace(/\//g, '-')}`; continue }
    rest.push(t)
  }
  const trich = rest.join(' ').replace(/\s+/g, ' ').trim()
  return {
    so_ky_hieu: so,
    ngay_van_ban: so ? ngay : null,
    trich_yeu: trich.length >= 5 && /\p{L}{2}/u.test(trich) ? trich : null,
    // Mã cơ quan trong số ký hiệu ("3155/TCCB-QLCB" → TCCB) — analyzeDocFile đổi ra tên đầy đủ
    noi_ban_hanh: issuerCodeFromSo(so),
  }
}

/**
 * Gộp kết quả đọc nội dung với kết quả đọc tên file. Số ký hiệu + ngày VB
 * ưu tiên tên file (NV gõ tay, chính xác hơn OCR); trích yếu / nơi ban hành
 * ưu tiên nội dung (đầy đủ hơn), tên file chỉ bù chỗ trống.
 */
export function mergeDocFields(content: DocFields, fromName: Partial<DocFields>): DocFields {
  return {
    so_ky_hieu: fromName.so_ky_hieu ?? (content.so_ky_hieu?.includes('/') ? content.so_ky_hieu : null),
    ngay_van_ban: fromName.ngay_van_ban ?? content.ngay_van_ban,
    noi_ban_hanh: content.noi_ban_hanh ?? fromName.noi_ban_hanh ?? null,
    trich_yeu: content.trich_yeu ?? fromName.trich_yeu ?? null,
    deadline: content.deadline,
    deadline_note: content.deadline_note,
  }
}

/**
 * Lớp chữ của PDF scan hay bị máy quét nhận dạng sai font (mất dấu, "ngdy",
 * "Ngh! dinh"...). Văn bản tiếng Việt thật luôn dày đặc các từ rất phổ biến
 * ("và", "của", "các", "ngày"...) — đếm mật độ để phát hiện lớp chữ hỏng.
 */
export function looksGarbled(text: string): boolean {
  const letters = (text.match(/\p{L}/gu) ?? []).length
  if (letters < 80) return true
  const t = ' ' + text.normalize('NFC').toLocaleLowerCase('vi').replace(/[\s,.;:()]+/g, ' ') + ' '
  const common = [' và ', ' của ', ' các ', ' ngày ', ' được ', ' theo ', ' năm ', ' về ', ' trong ', ' đơn vị ', ' thực hiện ', ' với ']
  let hits = 0
  for (const w of common) hits += countOcc(t, w)
  return hits / (letters / 1000) < 8
}

// ─── Đọc text từ file ────────────────────────────────────────────────────────

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&')
}

async function docxToText(file: File): Promise<string> {
  const XLSX = await import('xlsx')
  const buf = new Uint8Array(await file.arrayBuffer())
  // SheetJS CFB đọc được cả ZIP (OOXML) — tránh thêm thư viện giải nén riêng
  const cfb = XLSX.CFB.read(buf, { type: 'array' })
  const idx = (cfb.FullPaths as string[]).findIndex(p => p.endsWith('word/document.xml'))
  if (idx < 0) return ''
  const content = cfb.FileIndex[idx].content as Uint8Array | number[]
  const xml = new TextDecoder('utf-8').decode(content instanceof Uint8Array ? content : new Uint8Array(content))
  return decodeXmlEntities(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tc>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  )
}

/** Lấy text của file văn bản (PDF/DOCX/TXT). Định dạng khác hoặc PDF scan → ''. */
export async function extractDocText(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  try {
    if (name.endsWith('.pdf') || file.type === 'application/pdf') {
      const { pdfToText } = await import('@/lib/invoiceExtract')
      return await pdfToText(file, 15)
    }
    if (name.endsWith('.docx')) return await docxToText(file)
    if (name.endsWith('.txt')) return await file.text()
  } catch {
    /* file hỏng/mã hoá — để người dùng nhập tay */
  }
  return ''
}

// ─── OCR (bản scan / lớp chữ hỏng) ───────────────────────────────────────────

type OcrWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>
let ocrWorker: Promise<OcrWorker> | null = null

/** Bộ nhận dạng tiếng Việt (tesseract.js) — nạp 1 lần/phiên; dữ liệu ngôn ngữ tải từ CDN ở lần đầu. */
function getOcrWorker(): Promise<OcrWorker> {
  if (!ocrWorker) {
    ocrWorker = import('tesseract.js')
      .then(({ createWorker }) => createWorker('vie'))
      .catch((e) => { ocrWorker = null; throw e })
  }
  return ocrWorker
}

/** OCR tối đa 4 trang PDF: 3 trang đầu (đầu văn bản + nội dung chính) + trang cuối (hạn, nơi nhận). */
async function ocrPdf(file: File, onProgress?: (msg: string) => void): Promise<string> {
  const { loadPdfjs } = await import('@/lib/invoiceExtract')
  const pdfjs = await loadPdfjs()
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const n = doc.numPages
  const pages = [...new Set([1, 2, 3, n])].filter(p => p >= 1 && p <= n).sort((a, b) => a - b)
  onProgress?.('Đang nạp bộ nhận dạng chữ tiếng Việt (lần đầu tải vài MB)…')
  const worker = await getOcrWorker()
  const out: string[] = []
  for (const p of pages) {
    onProgress?.(`Đang nhận dạng chữ (OCR) trang ${p}/${n}…`)
    const page = await doc.getPage(p)
    const viewport = page.getViewport({ scale: 2 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) continue
    await page.render({ canvasContext: ctx, viewport }).promise
    const { data } = await worker.recognize(canvas)
    out.push(data.text)
  }
  return out.join('\n')
}

export interface AnalyzedDoc {
  fields: DocFields
  /** Text để lưu/tìm kiếm/phân loại (là kết quả OCR nếu đã chạy OCR). */
  text: string
  ocr: boolean
}

/**
 * Đọc trọn 1 file văn bản đến: lấy lớp chữ → nếu trống/hỏng thì OCR
 * (PDF, ảnh) → bóc tách → bù chỗ trống bằng thông tin trong tên file.
 */
export async function analyzeDocFile(
  file: File,
  onProgress?: (msg: string) => void,
  learnedIssuers?: Map<string, string>,
): Promise<AnalyzedDoc> {
  const name = file.name.toLowerCase()
  const isPdf = name.endsWith('.pdf') || file.type === 'application/pdf'
  const isImage = /\.(jpe?g|png|bmp|webp)$/.test(name) || file.type.startsWith('image/')
  let text = await extractDocText(file)
  let ocr = false
  if ((isPdf || isImage) && looksGarbled(text)) {
    try {
      let ocrText: string
      if (isPdf) {
        ocrText = await ocrPdf(file, onProgress)
      } else {
        onProgress?.('Đang nhận dạng chữ (OCR) ảnh…')
        ocrText = (await (await getOcrWorker()).recognize(file)).data.text
      }
      if (ocrText.trim()) { text = ocrText; ocr = true }
    } catch {
      /* không tải được bộ OCR (mất mạng...) — dùng lớp chữ sẵn có + tên file */
    }
  }
  const fields = mergeDocFields(parseOfficialDoc(text), parseFileName(file.name))
  // Không đọc được tên cơ quan ở đầu văn bản → suy từ mã trong số ký hiệu
  // (tên người dùng đã sửa ở văn bản cùng mã trước đó, rồi từ điển mã hay gặp)
  if (!fields.noi_ban_hanh || !/\p{Ll}/u.test(fields.noi_ban_hanh)) {
    fields.noi_ban_hanh = expandIssuerCode(issuerCodeFromSo(fields.so_ky_hieu) ?? fields.noi_ban_hanh, learnedIssuers)
  }
  return { fields, text, ocr }
}
