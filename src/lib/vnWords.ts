/**
 * V75 — Đọc số tiền VND thành chữ tiếng Việt (dùng cho dòng "Tổng số tiền
 * viết bằng chữ" trên các bảng kê in ra — mẫu C17-HD/C24-HD và tương tự).
 */

const CHU_SO = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
/** Tên bậc theo từng nhóm 3 chữ số, từ thấp lên cao. Đủ dùng tới hàng nghìn tỷ. */
const DON_VI = ['', ' nghìn', ' triệu', ' tỷ', ' nghìn tỷ', ' triệu tỷ', ' tỷ tỷ']

/** Đọc 1 nhóm 3 chữ số (0-999). `con` = có nhóm/chữ số nào đã đọc trước đó chưa (ảnh hưởng "không trăm"/"linh"). */
function docBaSo(baso: number, con: boolean): string {
  const tram = Math.floor(baso / 100)
  const chuc = Math.floor((baso % 100) / 10)
  const donvi = baso % 10
  let s = ''
  if (tram > 0) {
    s += CHU_SO[tram] + ' trăm'
  } else if (con) {
    s += 'không trăm'
  }
  if (chuc > 1) {
    s += (s ? ' ' : '') + CHU_SO[chuc] + ' mươi'
    if (donvi === 1) s += ' mốt'
    else if (donvi === 5) s += ' lăm'
    else if (donvi > 0) s += ' ' + CHU_SO[donvi]
  } else if (chuc === 1) {
    s += (s ? ' ' : '') + 'mười'
    if (donvi === 5) s += ' lăm'
    else if (donvi > 0) s += ' ' + CHU_SO[donvi]
  } else if (donvi > 0) {
    s += s ? ' linh ' + CHU_SO[donvi] : CHU_SO[donvi]
  }
  return s
}

/** VD: 3158167 → "Ba triệu một trăm năm mươi tám nghìn một trăm sáu mươi bảy đồng". */
export function soTienBangChu(n: number): string {
  if (!Number.isFinite(n)) return ''
  const abs = Math.round(Math.abs(n))
  if (abs === 0) return 'Không đồng'

  const groups: number[] = []
  let x = abs
  while (x > 0) { groups.unshift(x % 1000); x = Math.floor(x / 1000) }

  const parts: string[] = []
  groups.forEach((g, i) => {
    if (g === 0) return // bỏ nhóm toàn số 0 (cách đọc phổ biến, không đọc "không nghìn")
    const scaleIdx = groups.length - 1 - i
    const text = docBaSo(g, parts.length > 0)
    parts.push(text + (DON_VI[scaleIdx] ?? ''))
  })

  const result = parts.join(' ').replace(/\s+/g, ' ').trim()
  const capitalized = result.charAt(0).toUpperCase() + result.slice(1)
  return (n < 0 ? 'Âm ' + result : capitalized) + ' đồng'
}
