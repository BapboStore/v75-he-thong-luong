/** Quy tắc chốt bảng chấm công 2 bên — hàm thuần (khớp trigger migration 065). */
import { fieldsFor } from '@/lib/attendanceRules'
import type { MonthlySummary } from '@/lib/dailyAttendance'
import type { Khoi } from '@/lib/payroll'

/** Từ tháng này phải chốt BCC 2 bên mới tổng hợp / tính lương. */
export const CLOSE_REQUIRED_FROM = '2026-11'
export const needsClose = (monthYear: string) => monthYear >= CLOSE_REQUIRED_FROM

/** Chỉ tiêu của bảng công tháng lệch so với tổng hợp từ BCC ngày. */
export function diffMonthly(khoi: Khoi, monthYear: string, fromDaily: MonthlySummary, monthly: Record<string, unknown>): string[] {
  return fieldsFor(khoi, monthYear).filter(f => Math.abs((Number(monthly[f]) || 0) - (fromDaily[f] ?? 0)) > 0.005)
}
