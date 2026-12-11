/** Module 10 — nhập danh mục tài sản cũ hàng loạt từ Excel (tải động từ dialog). */
import * as XLSX from 'xlsx'
import { parseDateCell } from '@/lib/importEmployees'
import { isValidPlate } from '@/lib/tms'
import { FUNDING_LABEL, DEP_LABEL, UNIT_LABEL, type Category, type DepMode, type Funding, type UnitCode } from '@/lib/assets'

export const ASSET_HEADERS = [
  'Mã tài sản', 'Tên tài sản (*)', 'Mã loại (*)', 'Phòng', 'Vị trí', 'Số lượng', 'ĐVT', 'Hãng', 'Model / Dòng xe', 'Số seri', 'Nước SX', 'Năm SX',
  'Nguồn vốn', 'Ngày mua', 'Ngày sử dụng', 'Nguyên giá (*)', 'Hao mòn luỹ kế', 'Tính đến 31/12 năm', 'Chế độ tính', 'Số năm sử dụng', 'Chuyển tiếp TT 141 (x)', '% kinh doanh',
  'Biển số', 'Số khung', 'Số máy', 'Số chỗ', 'Hạn đăng kiểm', 'Hạn BH TNDS', 'Hạn BH vật chất', 'Định mức L/100km', 'Số km', 'Ghi chú',
] as const
export interface ImportRow { rowNumber: number; name: string; payload: Record<string, unknown> | null; errors: string[] }

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())
const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '')
function pick<T extends string>(labels: Record<T, string>, v: string): T | null {
  const f = fold(v)
  return (Object.keys(labels) as T[]).find(k => fold(k) === f || fold(labels[k]) === f) ?? null
}

/** Kiểm 1 dòng theo ASSET_HEADERS → payload cho RPC asset_save. */
export function parseAssetRow(cells: unknown[], rowNumber: number, cats: Map<string, Category>): ImportRow {
  const errors: string[] = []
  const c = (i: number) => str(cells[i])
  const n = (i: number): number | null => {
    const raw = cells[i]
    if (typeof raw === 'number') return raw
    const s = c(i)
    if (!s) return null
    const v = Number(s.replace(/[\s.](?=\d{3}(\D|$))/g, '').replace(',', '.'))
    if (!Number.isFinite(v) || v < 0) { errors.push(`${ASSET_HEADERS[i]}: không phải số hợp lệ`); return null }
    return v
  }
  const d = (i: number): string | null => {
    const v = parseDateCell(cells[i])
    if (v === 'invalid') { errors.push(`${ASSET_HEADERS[i]}: sai ngày (dd/mm/yyyy)`); return null }
    return v
  }
  const name = c(1)
  if (!name) errors.push('Thiếu tên tài sản')
  const cat = cats.get(c(2).toUpperCase())
  if (!cat) errors.push(`Mã loại "${c(2)}" không có trong danh mục`)
  const unit = c(3) ? pick<UnitCode>(UNIT_LABEL, c(3)) : null
  if (c(3) && !unit) errors.push('Phòng phải là TCHC-KT, KH-ĐV hoặc KT-DV')
  const funding = c(12) ? pick<Funding>(FUNDING_LABEL, c(12)) : 'nsnn'
  if (!funding) errors.push('Nguồn vốn không đúng (xem sheet Hướng dẫn)')
  const mode = c(18) ? pick<DepMode>(DEP_LABEL, c(18)) : 'hao_mon'
  if (!mode) errors.push('Chế độ tính không đúng (xem sheet Hướng dẫn)')
  const cost = n(15), accum = n(16), year = n(17), life = n(19)
  if (cost === null && !errors.some(e => e.startsWith('Nguyên giá'))) errors.push('Thiếu nguyên giá')
  if (accum !== null && year === null) errors.push('Có hao mòn luỹ kế thì phải ghi "Tính đến 31/12 năm"')
  if (accum !== null && cost !== null && accum > cost) errors.push('Hao mòn luỹ kế lớn hơn nguyên giá')
  const plate = c(22)
  if (cat?.is_vehicle && !plate) errors.push('Xe ô tô phải có biển số')
  if (plate && !isValidPlate(plate)) errors.push('Biển số không đúng mẫu (VD 29A-123.45)')
  const payload: Record<string, unknown> = {
    code: c(0) || null, name, category_id: cat?.id, unit_code: unit, location: c(4) || null, quantity: n(5) ?? 1, uom: c(6) || null, brand: c(7) || null, model: c(8) || null,
    serial_no: c(9) || null, country: c(10) || null, made_year: n(11), funding, acquired_date: d(13), in_use_date: d(14), original_cost: cost, opening_accum: accum, opening_year: year,
    dep_mode: mode, life_years: life, rate_percent: life && mode !== 'khau_hao' && cat && Number(cat.life_years) !== life ? Number((100 / life).toFixed(3)) : null,
    is_transition: /^x$/i.test(c(20)), business_percent: n(21) ?? 0, note: c(31) || null, origin: 'so_cu',
  }
  if (cat?.is_vehicle) payload.vehicle = {
    plate_number: plate, vin: c(23), engine_no: c(24), seat_count: n(25), dk_expiry: d(26), tnds_expiry: d(27), vc_expiry: d(28), fuel_norm: n(29), odometer_km: n(30),
  }
  return { rowNumber, name, payload: errors.length ? null : payload, errors }
}

export async function readAssetFile(file: File, cats: Category[]): Promise<ImportRow[]> {
  const wb = XLSX.read(await file.arrayBuffer())
  const ws = wb.Sheets[wb.SheetNames.find(s => fold(s) === 'taisan') ?? wb.SheetNames[0]]
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null })
  const head = rows.findIndex(r => r.some(x => fold(str(x)).startsWith('tentaisan')))
  if (head < 0) throw new Error('Không thấy dòng tiêu đề "Tên tài sản". Hãy dùng file mẫu.')
  if (ASSET_HEADERS.some((h, i) => fold(str(rows[head][i])) !== fold(h))) throw new Error('Thứ tự cột khác file mẫu. Tải lại file mẫu rồi dán dữ liệu vào.')
  const map = new Map(cats.map(c => [c.code, c]))
  return rows.slice(head + 1).map((r, i) => ({ r, i })).filter(({ r }) => r.some(x => str(x) !== '')).map(({ r, i }) => parseAssetRow(r, head + i + 2, map))
}

export function downloadAssetTemplate(cats: Category[]): void {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([[...ASSET_HEADERS]])
  ws['!cols'] = ASSET_HEADERS.map(h => ({ wch: Math.max(12, h.length + 2) }))
  XLSX.utils.book_append_sheet(wb, ws, 'Tai san')
  const guide = XLSX.utils.aoa_to_sheet([
    ['Cột (*) bắt buộc. Mã tài sản để trống thì hệ thống tự sinh. Ngày ghi dd/mm/yyyy.'],
    ['Phòng: ' + Object.values(UNIT_LABEL).join(' | ') + '. Để trống = theo loại.'],
    ['Nguồn vốn: ' + Object.values(FUNDING_LABEL).join(' | ')], ['Chế độ tính: ' + Object.values(DEP_LABEL).join(' | ') + '. CCDC luôn là Không tính.'],
    ['Hao mòn luỹ kế: số trên sổ kế toán đến 31/12 của năm ghi ở cột kế bên (VD 2025).'],
    ['Chuyển tiếp TT 141: đánh x nếu thời gian sử dụng theo TT 141/2025 khác TT 23/2023 (khoản 1 Điều 18).'], [],
    ['Mã loại', 'Tên loại', 'Phân loại', 'Phòng mặc định', 'Số năm', 'Tỷ lệ %'],
    ...cats.map(c => [c.code, c.name, c.kind === 'ccdc' ? 'CCDC' : 'TSCĐ', c.default_unit ? UNIT_LABEL[c.default_unit] : '', c.life_years, c.rate_percent]),
  ])
  guide['!cols'] = [{ wch: 12 }, { wch: 44 }, { wch: 12 }, { wch: 16 }, { wch: 8 }, { wch: 8 }]
  XLSX.utils.book_append_sheet(wb, guide, 'Huong dan')
  XLSX.writeFile(wb, 'Mau_nhap_tai_san.xlsx')
}
