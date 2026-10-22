/**
 * Lịch sử công tác theo tháng (v0.39, migration 036).
 * Mỗi mốc = "từ tháng X thuộc phòng Y". Phòng của tháng M = mốc có from_month
 * lớn nhất ≤ M; trước mốc đầu tiên coi như phòng của mốc đầu; NV chưa có mốc
 * nào → phòng hiện tại (employees.department_id).
 * Bảng lương / chấm công tháng M lấy NV theo phòng của THÁNG M, nên chuyển NV
 * sang phòng khác không làm mất NV ở các tháng cũ của phòng cũ.
 */
import type { EmployeeDeptHistory } from './types'

export type DeptIndex = Map<string, EmployeeDeptHistory[]>

export function buildDeptIndex(rows: EmployeeDeptHistory[]): DeptIndex {
  const m: DeptIndex = new Map()
  for (const r of rows) {
    const arr = m.get(r.employee_id) ?? []
    arr.push(r)
    m.set(r.employee_id, arr)
  }
  for (const arr of m.values()) arr.sort((a, b) => a.from_month.localeCompare(b.from_month))
  return m
}

/** 'YYYY-MM' → 'YYYY-MM-01' */
const monthStart = (monthYear: string) => `${monthYear.slice(0, 7)}-01`

export function deptOfMonth(
  index: DeptIndex,
  emp: { id: string; department_id: string | null },
  monthYear: string,
): string | null {
  const rows = index.get(emp.id)
  if (!rows?.length) return emp.department_id
  const m = monthStart(monthYear)
  let dept = rows[0].department_id
  for (const r of rows) {
    if (r.from_month <= m) dept = r.department_id
    else break
  }
  return dept
}

/**
 * NV còn làm việc trong tháng: đang làm việc, hoặc nghỉ/chuyển đi từ tháng đó
 * trở về sau (ngay_thay_doi_status ≥ ngày 01 của tháng).
 */
export function isActiveInMonth(
  emp: { status: string; ngay_thay_doi_status?: string | null },
  monthYear: string,
): boolean {
  if (emp.status === 'dang_lam_viec') return true
  return !!emp.ngay_thay_doi_status && emp.ngay_thay_doi_status >= monthStart(monthYear)
}

/** NV thuộc phòng deptId trong tháng monthYear (deptId rỗng = mọi phòng). */
export function employeesOfDeptInMonth<T extends { id: string; department_id: string | null; status: string; ngay_thay_doi_status?: string | null }>(
  employees: T[],
  index: DeptIndex,
  deptId: string | null | undefined,
  monthYear: string,
): T[] {
  return employees.filter(e =>
    isActiveInMonth(e, monthYear) && (!deptId || deptOfMonth(index, e, monthYear) === deptId))
}
