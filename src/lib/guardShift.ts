/**
 * Sổ giao ca bảo vệ (v0.40, migration 038) — hằng số + hàm thuần dùng chung
 * cho trang /guard-shift: danh sách ca, thiết bị mặc định, ca hiện tại, xuất TXT.
 */
import type { GuardEquipment, GuardShiftLog } from './types'

export const SHIFTS = [
  { ca: 1, label: 'Ca 1', time: '06:00 – 14:00' },
  { ca: 2, label: 'Ca 2', time: '14:00 – 22:00' },
  { ca: 3, label: 'Ca 3', time: '22:00 – 06:00' },
] as const

export const EQUIP_STATUS: Record<GuardEquipment['status'], { label: string; tone: string }> = {
  du:   { label: 'Đủ',   tone: 'bg-green-100 text-green-800 border-green-300 dark:bg-green-950 dark:text-green-200 dark:border-green-800' },
  hong: { label: 'Hỏng', tone: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800' },
  thieu:{ label: 'Thiếu', tone: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950 dark:text-red-200 dark:border-red-800' },
}

export const DEFAULT_EQUIPMENT: GuardEquipment[] = [
  { item: 'Bộ đàm', qty: 2, status: 'du', note: '' },
  { item: 'Đèn pin', qty: 2, status: 'du', note: '' },
  { item: 'Chìa khoá (chùm cổng, cửa, kho)', qty: 1, status: 'du', note: '' },
  { item: 'Công cụ hỗ trợ (dùi cui, bình xịt)', qty: 2, status: 'du', note: '' },
  { item: 'Thẻ xe / vé gửi xe', qty: 0, status: 'du', note: '' },
  { item: 'Sổ theo dõi khách ra vào', qty: 1, status: 'du', note: '' },
  { item: 'Camera / đầu ghi hình', qty: 1, status: 'du', note: '' },
  { item: 'Bình chữa cháy tại chốt', qty: 2, status: 'du', note: '' },
]

/** Ngày theo giờ VN dạng YYYY-MM-DD */
export function vnDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(d)
}

/** Ca đang diễn ra lúc `now`; ca 3 qua nửa đêm tính theo ngày bắt đầu ca. */
export function currentShift(now: Date = new Date()): { ngay: string; ca: 1 | 2 | 3 } {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23' }).format(now))
  if (h >= 6 && h < 14) return { ngay: vnDate(now), ca: 1 }
  if (h >= 14 && h < 22) return { ngay: vnDate(now), ca: 2 }
  if (h >= 22) return { ngay: vnDate(now), ca: 3 }
  return { ngay: vnDate(new Date(now.getTime() - 24 * 3600 * 1000)), ca: 3 }
}

export const shiftLabel = (ca: number) => {
  const s = SHIFTS.find(x => x.ca === ca)
  return s ? `${s.label} (${s.time})` : `Ca ${ca}`
}

export type GuardStage = 'draft' | 'handed' | 'approved'

export function guardStage(l: Pick<GuardShiftLog, 'sign_giao_at' | 'sign_nhan_at' | 'sign_duyet_at'>): GuardStage {
  if (l.sign_duyet_at) return 'approved'
  if (l.sign_giao_at && l.sign_nhan_at) return 'handed'
  return 'draft'
}

const fmtVN = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
  : '')
const dmy = (iso: string) => iso.split('-').reverse().join('/')

/** Nội dung TXT của 1 tờ giao ca — dùng cho nút Xuất TXT. */
export function guardShiftToText(l: Omit<GuardShiftLog, 'id' | 'created_at' | 'updated_at'> & { id?: string }): string {
  const line = '-'.repeat(60)
  const sign = (role: string, ten: string | null, at: string | null) =>
    `  ${role.padEnd(16)}: ${ten ? `${ten} — ký lúc ${fmtVN(at)}` : '(chưa ký)'}`
  const block = (title: string, v: string | null) => `${title}\n  ${(v ?? '').trim() || '(không)'}`.replace(/\n(?! {2})/g, '\n  ').replace(/^ {2}/, '')
  return [
    'SỔ GIAO CA BẢO VỆ',
    `Ngày ${dmy(l.ngay)} — ${shiftLabel(l.ca)} — Mục tiêu: ${l.muc_tieu || '—'}`,
    line,
    'PHẦN I. THÔNG TIN CA TRỰC',
    `  Ca trưởng bàn giao : ${l.giao_ten ?? ''}`,
    `  Ca trưởng nhận ca  : ${l.nhan_ten ?? ''}`,
    line,
    'PHẦN II. TRANG THIẾT BỊ & CÔNG CỤ HỖ TRỢ',
    ...l.equipment.map((e, i) =>
      `  ${String(i + 1).padStart(2)}. ${e.item} — SL ${e.qty ?? 0} — ${EQUIP_STATUS[e.status]?.label ?? e.status}${e.note ? ` — ${e.note}` : ''}`),
    line,
    'PHẦN III. TÌNH HÌNH TRONG CA',
    block('  An ninh trật tự, sự cố & hướng xử lý:', l.an_ninh),
    block('  Khách, phương tiện ra vào:', l.khach_ra_vao),
    block('  Vật tư, tài sản:', l.vat_tu),
    block('  Công việc tồn đọng chuyển ca:', l.ton_dong),
    line,
    'PHẦN IV. CHỈ ĐẠO & XÁC NHẬN',
    block('  Ý kiến chỉ đạo:', l.chi_dao),
    sign('Người giao', l.sign_giao_ten, l.sign_giao_at),
    sign('Người nhận', l.sign_nhan_ten, l.sign_nhan_at),
    sign('Chỉ huy duyệt', l.sign_duyet_ten, l.sign_duyet_at),
    '',
  ].join('\n')
}
