/**
 * V75 — Đọc file xuất từ tài khoản giao thông VETC/ePass (Module 7) để nạp
 * dữ liệu cho Bảng kê phí cầu đường (mia_toll_items).
 *
 * Chuẩn dữ liệu (theo 2 file mẫu người dùng cung cấp 2026-09-22):
 *  - "Danh sách hoá đơn" (cước đường bộ, có hoá đơn GTGT điện tử — cột
 *    'Số hóa đơn' + 'Tổng tiền thanh toán') → gộp vào cột "Vé ETC" của
 *    bảng kê (có chứng từ hoá đơn hợp lệ).
 *  - "Lịch sử sử dụng dịch vụ khác — Dịch vụ gửi xe" (phí gửi xe qua cùng
 *    tài khoản giao thông, không xuất hoá đơn GTGT riêng — cột 'Phí gửi
 *    xe') → gộp vào cột "Vé giấy" của bảng kê (đúng ý nghĩa gốc: khoản
 *    không có hoá đơn điện tử kèm theo).
 *
 * Cả 2 file đều là "sao kê nhiều dòng/giao dịch" — module này gộp theo
 * THÁNG (khớp cách bảng kê gốc lên 1 dòng/tháng), rồi khi ghi vào DB sẽ
 * gộp vào đúng dòng tháng đã có (nếu có) thay vì tạo dòng trùng.
 */
import * as XLSX from 'xlsx'

export type VetcKind = 'toll' | 'parking'

export interface VetcTransaction {
  ngay: string // ISO yyyy-mm-dd
  soTien: number
  bienSo: string
}

export interface VetcParseResult {
  kind: VetcKind
  kindLabel: string
  bienSoPhoBien: string | null
  transactions: VetcTransaction[]
  soDongTrongFile: number
}

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v).trim()
}

function toNumber(v: unknown): number {
  if (typeof v === 'number') return v
  const n = Number(str(v).replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

/** "dd/mm/yyyy hh:mm:ss" hoặc "dd/mm/yyyy" → ISO yyyy-mm-dd. */
function parseVnDateTime(v: unknown): string | null {
  if (typeof v === 'number') {
    // Excel serial date
    const ms = Math.round((v - 25569) * 86400 * 1000)
    const d = new Date(ms)
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
  }
  const s = str(v)
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (!m) return null
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
}

/** Dò dòng header trong N dòng đầu — trả (rowIndex, {tênCột: cộtIndex}). */
function findHeader(aoa: unknown[][], mustHave: string[]): { rowIdx: number; col: Map<string, number> } | null {
  const maxScan = Math.min(aoa.length, 20)
  for (let r = 0; r < maxScan; r++) {
    const row = aoa[r]
    if (!row) continue
    const cells = row.map(c => str(c))
    const hasAll = mustHave.every(h => cells.some(c => c.toLowerCase().includes(h.toLowerCase())))
    if (hasAll) {
      const col = new Map<string, number>()
      cells.forEach((c, i) => { if (c) col.set(c.toLowerCase(), i) })
      return { rowIdx: r, col }
    }
  }
  return null
}

function findCol(col: Map<string, number>, needle: string): number {
  for (const [k, i] of col) if (k.includes(needle.toLowerCase())) return i
  return -1
}

export function parseVetcExport(buffer: ArrayBuffer): VetcParseResult {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false })
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) throw new Error('File không có dữ liệu.')
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: '' })

  // Thử nhận dạng "Danh sách hoá đơn" (VETC cước đường bộ)
  const toll = findHeader(aoa, ['Số hóa đơn', 'Tổng tiền thanh toán'])
  if (toll) {
    const cBienSo = findCol(toll.col, 'biển số')
    const cNgay = findCol(toll.col, 'ngày tháng năm lập')
    const cTien = findCol(toll.col, 'tổng tiền thanh toán')
    if (cNgay < 0 || cTien < 0) throw new Error('Nhận diện được file hoá đơn VETC nhưng thiếu cột ngày/tổng tiền.')
    const transactions: VetcTransaction[] = []
    const bienSoCount = new Map<string, number>()
    for (let r = toll.rowIdx + 1; r < aoa.length; r++) {
      const row = aoa[r]
      if (!row || row.every(c => str(c) === '')) continue
      const ngay = parseVnDateTime(row[cNgay])
      const soTien = toNumber(row[cTien])
      const bienSo = cBienSo >= 0 ? str(row[cBienSo]).toUpperCase().replace(/[.\s-]/g, '') : ''
      if (!ngay || soTien <= 0) continue
      if (bienSo) bienSoCount.set(bienSo, (bienSoCount.get(bienSo) ?? 0) + 1)
      transactions.push({ ngay, soTien, bienSo })
    }
    const bienSoPhoBien = [...bienSoCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
    return { kind: 'toll', kindLabel: 'Hoá đơn cước đường bộ (VETC)', bienSoPhoBien, transactions, soDongTrongFile: transactions.length }
  }

  // Thử nhận dạng "Dịch vụ gửi xe"
  const parking = findHeader(aoa, ['Phí gửi xe', 'Biển số xe'])
  if (parking) {
    const cBienSo = findCol(parking.col, 'biển số')
    const cNgayVao = findCol(parking.col, 'thời gian vào gửi xe')
    const cNgayTao = findCol(parking.col, 'thời gian tạo giao dịch')
    const cTien = findCol(parking.col, 'phí gửi xe')
    if (cTien < 0) throw new Error('Nhận diện được file dịch vụ gửi xe nhưng thiếu cột phí.')
    const transactions: VetcTransaction[] = []
    const bienSoCount = new Map<string, number>()
    for (let r = parking.rowIdx + 1; r < aoa.length; r++) {
      const row = aoa[r]
      if (!row || row.every(c => str(c) === '')) continue
      const ngay = parseVnDateTime(cNgayVao >= 0 ? row[cNgayVao] : row[cNgayTao])
      const soTien = toNumber(row[cTien])
      const bienSo = cBienSo >= 0 ? str(row[cBienSo]).toUpperCase().replace(/[.\s-]/g, '') : ''
      if (!ngay || soTien <= 0) continue
      if (bienSo) bienSoCount.set(bienSo, (bienSoCount.get(bienSo) ?? 0) + 1)
      transactions.push({ ngay, soTien, bienSo })
    }
    const bienSoPhoBien = [...bienSoCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
    return { kind: 'parking', kindLabel: 'Phí gửi xe', bienSoPhoBien, transactions, soDongTrongFile: transactions.length }
  }

  throw new Error('Không nhận diện được định dạng file — cần file "Danh sách hoá đơn" (VETC) hoặc "Dịch vụ gửi xe" xuất từ tài khoản giao thông.')
}

export interface VetcMonthAggregate {
  thang: string // "7", "8", "9"...
  soLuong: number
  tongTien: number
}

/** Gộp giao dịch theo tháng (không phân biệt năm — khớp quy ước cột "Tháng thực hiện" trong bảng kê gốc). */
export function aggregateVetcByMonth(transactions: VetcTransaction[]): VetcMonthAggregate[] {
  const map = new Map<string, VetcMonthAggregate>()
  for (const t of transactions) {
    const thang = String(Number(t.ngay.slice(5, 7)))
    const cur = map.get(thang) ?? { thang, soLuong: 0, tongTien: 0 }
    cur.soLuong += 1
    cur.tongTien += t.soTien
    map.set(thang, cur)
  }
  return [...map.values()].sort((a, b) => Number(a.thang) - Number(b.thang))
}
