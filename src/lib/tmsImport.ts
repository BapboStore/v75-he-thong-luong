/**
 * TMS — Nhập Excel danh mục xe và bằng lái (v0.43, GĐ1).
 * Tải ĐỘNG từ dialog (thư viện xlsx không vào bundle khởi động).
 *
 * - Xe: thêm mới / cập nhật theo "Mã xe". Đội nhập bằng mã phòng (DX_NGHIADO…),
 *   nhà xe bằng mã nhà xe; đổi đội xe đã có KHÔNG đi qua file (trigger DB chặn).
 * - Bằng lái: file mẫu kèm sẵn danh sách lái xe hiện có → điền số bằng, hạng,
 *   hạn → nhập lại để CẬP NHẬT (không tạo lái mới qua file).
 */
import * as XLSX from 'xlsx'
import { parseDateCell } from '@/lib/importEmployees'
import { isValidPlate, type FuelType, type LicenseClass, type VehicleOwnership, type VehicleType } from '@/lib/tms'

export const VEHICLE_HEADERS = [
  'Mã xe (*)', 'Biển số (*)', 'Mã loại xe (*)', 'Sở hữu (*)', 'Mã đội / Mã nhà xe (*)',
  'Hãng', 'Model', 'Năm SX', 'Màu', 'Số khung', 'Số máy', 'Số chỗ thực tế',
  'Nhiên liệu (*)', 'Dung tích bình (L)', 'Pin (kWh)', 'Mã thiết bị GSHT', 'Thẻ thu phí',
  'Ngày đưa vào sử dụng', 'Ghi chú',
] as const

export const DRIVER_LICENSE_HEADERS = [
  'Mã lái xe (*)', 'Họ tên (xem)', 'Đội / Nhà xe (xem)', 'Số bằng', 'Hạng bằng',
  'Ngày cấp', 'Ngày hết hạn', 'Nơi cấp', 'Ngày khám SK', 'Hạn khám SK',
] as const

export interface ImportLookups {
  vehicleTypes: VehicleType[]
  teams: { id: string; code: string }[]
  vendors: { id: string; code: string }[]
  licenseClasses: LicenseClass[]
}

export interface ParsedRow {
  rowNumber: number
  code: string
  payload: Record<string, unknown> | null
  errors: string[]
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().trim()

function num(v: unknown, label: string, errors: string[]): number | null {
  const s = str(v)
  if (!s) return null
  const n = Number(s.replace(',', '.'))
  if (!Number.isFinite(n)) { errors.push(`${label} không phải số`); return null }
  return n
}

function date(v: unknown, label: string, errors: string[]): string | null {
  const d = parseDateCell(v)
  if (d === 'invalid') { errors.push(`${label} sai định dạng ngày (dd/mm/yyyy)`); return null }
  return d
}

const FUEL_BY_TEXT: Record<string, FuelType> = { xang: 'xang', dau: 'dau', diesel: 'dau', dien: 'dien', hybrid: 'hybrid' }
const OWNER_BY_TEXT: Record<string, VehicleOwnership> = { v75: 'v75', 'thue ngoai': 'thue_ngoai', thue: 'thue_ngoai' }

/** Kiểm tra 1 dòng xe (mảng ô theo VEHICLE_HEADERS). */
export function parseVehicleRow(cells: unknown[], rowNumber: number, lk: ImportLookups): ParsedRow {
  const errors: string[] = []
  const code = str(cells[0]).toUpperCase()
  const plate = str(cells[1])
  if (!code) errors.push('Thiếu mã xe')
  if (!plate) errors.push('Thiếu biển số')
  else if (!isValidPlate(plate)) errors.push(`Biển số "${plate}" không đúng mẫu`)

  const type = lk.vehicleTypes.find(t => t.code === str(cells[2]).toUpperCase())
  if (!type) errors.push(`Mã loại xe "${str(cells[2])}" không có`)

  const ownership = OWNER_BY_TEXT[fold(str(cells[3]))]
  if (!ownership) errors.push('Sở hữu phải là "V75" hoặc "Thuê ngoài"')

  const orgCode = str(cells[4]).toUpperCase()
  let team_department_id: string | null = null
  let vendor_id: string | null = null
  if (ownership === 'v75') {
    team_department_id = lk.teams.find(t => t.code === orgCode)?.id ?? null
    if (!team_department_id) errors.push(`Mã đội "${orgCode}" không phải đội xe`)
  } else if (ownership === 'thue_ngoai') {
    vendor_id = lk.vendors.find(v => v.code === orgCode)?.id ?? null
    if (!vendor_id) errors.push(`Mã nhà xe "${orgCode}" không có`)
  }

  const fuel = FUEL_BY_TEXT[fold(str(cells[12]))]
  if (!fuel) errors.push('Nhiên liệu phải là Xăng / Dầu / Điện / Hybrid')
  const tank = num(cells[13], 'Dung tích bình', errors)
  const battery = num(cells[14], 'Pin', errors)
  if (ownership === 'v75' && fuel) {
    if ((fuel === 'xang' || fuel === 'dau' || fuel === 'hybrid') && !tank) errors.push('Xe V75 chạy xăng/dầu phải có dung tích bình')
    if ((fuel === 'dien' || fuel === 'hybrid') && !battery) errors.push('Xe V75 chạy điện phải có dung lượng pin')
  }
  const year = num(cells[7], 'Năm SX', errors)
  const seats = num(cells[11], 'Số chỗ', errors)
  const inService = date(cells[17], 'Ngày đưa vào sử dụng', errors)

  return {
    rowNumber, code, errors,
    payload: errors.length ? null : {
      code, plate_number: plate, vehicle_type_id: type!.id, ownership,
      team_department_id, vendor_id,
      brand: str(cells[5]) || null, model: str(cells[6]) || null, manufacture_year: year,
      color: str(cells[8]) || null, vin: str(cells[9]) || null, engine_no: str(cells[10]) || null,
      seat_count: seats, fuel_type: fuel, tank_capacity_l: tank, battery_kwh: battery,
      gps_device_id: str(cells[15]) || null, etc_tag_no: str(cells[16]) || null,
      in_service_date: inService, note: str(cells[18]) || null,
    },
  }
}

/** "B2", "B2 cũ", "B2_CU", "D1" → id hạng bằng. Hạng cũ trùng tên hạng mới (C, D) phải ghi "cũ". */
export function findLicenseClass(text: string, classes: LicenseClass[]): LicenseClass | undefined {
  const t = fold(text).replace(/[\s_()]+/g, ' ').trim()
  if (!t) return undefined
  const legacy = /\bcu\b/.test(t)
  const code = t.replace(/\bcu\b/, '').trim().toUpperCase()
  return classes.find(c => c.code === (legacy ? `${code}_CU` : code))
    ?? (legacy ? undefined : classes.find(c => c.code === `${code}_CU`))
}

/** Kiểm tra 1 dòng bằng lái (mảng ô theo DRIVER_LICENSE_HEADERS). */
export function parseDriverLicenseRow(cells: unknown[], rowNumber: number, lk: ImportLookups): ParsedRow {
  const errors: string[] = []
  const code = str(cells[0]).toUpperCase()
  if (!code) errors.push('Thiếu mã lái xe')
  const classText = str(cells[4])
  const cls = classText ? findLicenseClass(classText, lk.licenseClasses) : undefined
  if (classText && !cls) errors.push(`Hạng bằng "${classText}" không có (hạng cũ ghi kèm "cũ", VD "D cũ")`)
  const issued = date(cells[5], 'Ngày cấp', errors)
  const expiry = date(cells[6], 'Ngày hết hạn', errors)
  if (issued && expiry && expiry <= issued) errors.push('Ngày hết hạn phải sau ngày cấp')
  const health = date(cells[8], 'Ngày khám SK', errors)
  const healthExp = date(cells[9], 'Hạn khám SK', errors)
  const payload: Record<string, unknown> = { code }
  const licenseNo = str(cells[3])
  if (licenseNo) payload.license_no = licenseNo
  if (cls) payload.license_class_id = cls.id
  if (issued) payload.license_issued_date = issued
  if (expiry) payload.license_expiry_date = expiry
  if (str(cells[7])) payload.license_issuer = str(cells[7])
  if (health) payload.health_check_date = health
  if (healthExp) payload.health_check_expiry = healthExp
  if (!errors.length && Object.keys(payload).length === 1) errors.push('Dòng trống — không có gì để cập nhật')
  return { rowNumber, code, errors, payload: errors.length ? null : payload }
}

/** Đọc file → dòng dữ liệu (bỏ header, bỏ dòng trống hoàn toàn). */
export async function readSheetRows(file: File): Promise<{ rowNumber: number; cells: unknown[] }[]> {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false })
  const ws = wb.Sheets[wb.SheetNames[0]]
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', raw: true })
  return aoa.slice(1)
    .map((cells, i) => ({ rowNumber: i + 2, cells }))
    .filter(r => r.cells.some(c => str(c) !== ''))
}

function download(wb: XLSX.WorkBook, filename: string) {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
  const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function downloadVehicleTemplate(lk: ImportLookups) {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([
    [...VEHICLE_HEADERS],
    ['XE-001', '29A-123.45', 'XE_29C', 'V75', lk.teams[0]?.code ?? 'DX_NGHIADO', 'Hyundai', 'County', 2021, 'Trắng',
      '', '', '', 'Dầu', 100, '', '', '', '01/06/2021', ''],
  ])
  ws['!cols'] = VEHICLE_HEADERS.map(h => ({ wch: Math.max(12, h.length + 2) }))
  XLSX.utils.book_append_sheet(wb, ws, 'Xe')
  const dm = XLSX.utils.aoa_to_sheet([
    ['MÃ LOẠI XE'], ['Mã', 'Tên', 'Số chỗ'], ...lk.vehicleTypes.map(t => [t.code, t.name, t.seat_count]), [],
    ['MÃ ĐỘI (xe V75)'], ...lk.teams.map(t => [t.code]), [],
    ['MÃ NHÀ XE (xe thuê ngoài)'], ...lk.vendors.map(v => [v.code]), [],
    ['SỞ HỮU: V75 | Thuê ngoài'], ['NHIÊN LIỆU: Xăng | Dầu | Điện | Hybrid'],
  ])
  dm['!cols'] = [{ wch: 28 }, { wch: 24 }, { wch: 8 }]
  XLSX.utils.book_append_sheet(wb, dm, 'DanhMuc')
  download(wb, 'Mau_Nhap_Xe.xlsx')
}

export function downloadDriverLicenseTemplate(
  drivers: { code: string; full_name: string; org: string; license_no: string; license_class: string;
             issued: string; expiry: string; issuer: string; health: string; health_exp: string }[],
  lk: ImportLookups,
) {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([
    [...DRIVER_LICENSE_HEADERS],
    ...drivers.map(d => [d.code, d.full_name, d.org, d.license_no, d.license_class, d.issued, d.expiry, d.issuer, d.health, d.health_exp]),
  ])
  ws['!cols'] = [{ wch: 12 }, { wch: 26 }, { wch: 20 }, { wch: 16 }, { wch: 10 }, { wch: 12 }, { wch: 13 }, { wch: 20 }, { wch: 13 }, { wch: 13 }]
  XLSX.utils.book_append_sheet(wb, ws, 'BangLai')
  const dm = XLSX.utils.aoa_to_sheet([
    ['HẠNG BẰNG HỢP LỆ (cần kiểm tra hiệu lực: Luật 36/2024/QH15, TT 35/2024/TT-BGTVT)'],
    ['Ghi trong file', 'Tên', 'Ghi chú'],
    ...lk.licenseClasses.map(c => [c.regime === 'truoc_2025' ? `${c.code.replace('_CU', '')} cũ` : c.code, c.name, c.description ?? '']),
    [], ['NGÀY: dd/mm/yyyy'],
  ])
  dm['!cols'] = [{ wch: 16 }, { wch: 16 }, { wch: 60 }]
  XLSX.utils.book_append_sheet(wb, dm, 'DanhMuc')
  download(wb, 'Mau_Cap_Nhat_Bang_Lai.xlsx')
}

// =============================================================
// GĐ2A — Giấy tờ xe (chỉ THÊM bản ghi; giấy tờ cũ giữ làm lịch sử)
// =============================================================

export const VEHICLE_DOC_HEADERS = [
  'Mã xe hoặc biển số (*)', 'Loại giấy tờ (*)', 'Số giấy tờ', 'Nơi cấp / Công ty BH', 'Ngày cấp',
  'Hạn (*)', 'Phí (đồng)', 'Ghi chú',
] as const

export interface DocImportLookups {
  vehicles: { id: string; code: string; plate_number: string }[]
  docTypes: Record<string, string>     // mã → nhãn (DOC_TYPE_LABEL)
  noExpiry: string[]                   // loại không bắt buộc hạn
}

/** Kiểm tra 1 dòng giấy tờ xe. Loại giấy tờ nhận mã (dang_kiem) hoặc nhãn (Đăng kiểm). */
export function parseVehicleDocRow(cells: unknown[], rowNumber: number, lk: DocImportLookups): ParsedRow {
  const errors: string[] = []
  const key = str(cells[0])
  const plateKey = key.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
  const v = lk.vehicles.find(x => x.code.toUpperCase() === key.toUpperCase()
    || x.plate_number.replace(/[^0-9A-Za-z]/g, '').toUpperCase() === plateKey)
  if (!key) errors.push('Thiếu mã xe / biển số')
  else if (!v) errors.push(`Không có xe "${key}"`)

  const typeText = fold(str(cells[1]))
  const docType = Object.entries(lk.docTypes).find(([code, label]) => code === typeText || fold(label) === typeText)?.[0]
  if (!docType) errors.push(`Loại giấy tờ "${str(cells[1])}" không có`)

  const issued = date(cells[4], 'Ngày cấp', errors)
  const expiry = date(cells[5], 'Hạn', errors)
  if (docType && !expiry && !lk.noExpiry.includes(docType)) errors.push('Thiếu hạn')
  if (issued && expiry && expiry < issued) errors.push('Hạn phải sau ngày cấp')
  const amount = num(cells[6], 'Phí', errors)

  return {
    rowNumber, code: v?.plate_number ?? key, errors,
    payload: errors.length ? null : {
      vehicle_id: v!.id, doc_type: docType, doc_no: str(cells[2]) || null, issuer: str(cells[3]) || null,
      issued_date: issued, valid_from: issued, expiry_date: expiry, amount, note: str(cells[7]) || null,
    },
  }
}

export function downloadVehicleDocTemplate(lk: DocImportLookups) {
  const wb = XLSX.utils.book_new()
  const ws = XLSX.utils.aoa_to_sheet([
    [...VEHICLE_DOC_HEADERS],
    [lk.vehicles[0]?.plate_number ?? '29A-123.45', 'Đăng kiểm', 'KĐ 2910V-123456', 'TT Đăng kiểm 29-10V', '10/05/2026', '09/11/2026', 340000, ''],
  ])
  ws['!cols'] = [{ wch: 18 }, { wch: 26 }, { wch: 18 }, { wch: 24 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 20 }]
  XLSX.utils.book_append_sheet(wb, ws, 'GiayTo')
  const dm = XLSX.utils.aoa_to_sheet([
    ['LOẠI GIẤY TỜ (ghi tên hoặc mã)'], ['Mã', 'Tên', 'Cần hạn'],
    ...Object.entries(lk.docTypes).map(([c, l]) => [c, l, lk.noExpiry.includes(c) ? 'không' : 'có']), [],
    ['XE HIỆN CÓ'], ['Mã xe', 'Biển số'], ...lk.vehicles.map(v => [v.code, v.plate_number]), [],
    ['NGÀY: dd/mm/yyyy'],
  ])
  dm['!cols'] = [{ wch: 16 }, { wch: 30 }, { wch: 10 }]
  XLSX.utils.book_append_sheet(wb, dm, 'DanhMuc')
  download(wb, 'Mau_Nhap_Giay_To_Xe.xlsx')
}
