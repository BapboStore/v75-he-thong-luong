/**
 * In thanh toán lương tháng: BCC → tổng hợp công → bảng lương từng đơn vị, và
 * bảng ngân hàng / thuế TNCN / tổng hợp toàn Trung tâm. Khối viên chức và khối
 * lao động luôn in riêng.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { fetchSalaryReport, listDailyAttendance, listDeptHistory, listEmployees, listHolidays } from '@/lib/api'
import { printTimesheet } from '@/lib/attendancePrint'
import { monthDays } from '@/lib/dailyAttendance'
import { buildDeptIndex, employeesOfDeptInMonth } from '@/lib/deptHistory'
import {
  KHOI_NHAN_SU_LABEL, KHOI_ORDER, REPORT_TITLE, exportReport, isUnitReport, khoiNhanSu, printReport, reportWarnings,
  type KhoiNhanSu, type ReportKind,
} from '@/lib/payrollReports'
import type { Department, SalaryRecord } from '@/lib/types'
import { errorText } from '@/lib/utils'

const KINDS: ReportKind[] = ['cong', 'luong', 'ngan_hang', 'thue', 'tong_hop']

export function PayrollPrintPanel({ departments, initialMonth }: { departments: Department[]; initialMonth: string }) {
  const [monthYear, setMonthYear] = useState(initialMonth)
  const [deptId, setDeptId] = useState('')
  const [records, setRecords] = useState<SalaryRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!monthYear) return
    setLoading(true); setError(null)
    try { setRecords((await fetchSalaryReport(monthYear)).filter(r => r.status !== 'cancelled')) }
    catch (e) { setRecords([]); setError(errorText(e, 'Không tải được bảng lương.')) }
    finally { setLoading(false) }
  }, [monthYear])
  useEffect(() => { load() }, [load])

  const deptName = useCallback((id: string) => departments.find(d => d.id === id)?.name ?? '', [departments])
  const unitRecords = useMemo(() => (deptId ? records.filter(r => r.department_id === deptId) : records), [records, deptId])
  const of = (k: ReportKind) => (isUnitReport(k) ? unitRecords : records)
  const warnings = useMemo(() => reportWarnings('ngan_hang', records), [records])

  const act = async (f: () => void | Promise<void>) => {
    setError(null)
    try { await f() } catch (e) { setError(errorText(e, 'Không lập được bảng.')) }
  }
  const printBcc = () => act(async () => {
    const [emps, hist] = await Promise.all([listEmployees({}), listDeptHistory()])
    const list = employeesOfDeptInMonth(emps, buildDeptIndex(hist), deptId, monthYear).sort((a, b) => a.ho_ten.localeCompare(b.ho_ten, 'vi'))
    const n = monthDays(monthYear, new Map()).length
    const [from, to] = [`${monthYear}-01`, `${monthYear}-${n}`]
    const [rows, hol] = await Promise.all([listDailyAttendance(list.map(e => e.id), from, to), listHolidays(from, to)])
    const days = monthDays(monthYear, new Map(hol.map(h => [h.ngay, h.ten])))
    const code = new Map(rows.map(r => [`${r.employee_id}|${r.ngay}`, r.ky_hieu]))
    if (![...code.values()].some(Boolean)) throw new Error('Đơn vị chưa chấm công trên web tháng này.')
    printTimesheet({
      deptName: deptName(deptId), monthYear, days,
      rows: list.map(e => ({
        hoTen: e.ho_ten, ngachBac: e.ngach_code ? `${e.ngach_code}${e.bac ? ` - B${e.bac}` : ''}` : e.chuc_vu ?? '',
        codes: days.map(d => code.get(`${e.id}|${d.iso}`) ?? null),
      })),
    })
  })

  const buttons = (k: ReportKind, khoi: KhoiNhanSu) => {
    const none = loading || !of(k).some(r => khoiNhanSu(r.ngach_code) === khoi)
    return (
      <div key={khoi} className="flex items-center gap-1.5">
        <span className="w-28 text-sm text-muted-foreground">{KHOI_NHAN_SU_LABEL[khoi]}</span>
        <Button size="sm" variant="outline" disabled={none} onClick={() => act(() => printReport(k, of(k), deptName, monthYear, khoi))}>
          <Printer className="mr-1.5 h-4 w-4" /> In
        </Button>
        <Button size="sm" variant="ghost" disabled={none} onClick={() => act(() => exportReport(k, of(k), deptName, monthYear, khoi))}>
          <Download className="mr-1.5 h-4 w-4" /> Excel
        </Button>
      </div>
    )
  }
  const row = (k: ReportKind) => (
    <div key={k} className="flex flex-wrap items-center gap-x-8 gap-y-2 border-t py-3">
      <span className="w-72 font-medium">{REPORT_TITLE[k]}</span>
      {KHOI_ORDER.map(kh => buttons(k, kh))}
    </div>
  )

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1">
          <Label htmlFor="pp_month">Kỳ lương</Label>
          <Input id="pp_month" type="month" value={monthYear} onChange={e => setMonthYear(e.target.value)} className="w-40" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pp_dept">Đơn vị (bảng công, bảng lương)</Label>
          <Select id="pp_dept" value={deptId} onChange={e => setDeptId(e.target.value)} className="w-72">
            <option value="">Tất cả đơn vị, mỗi đơn vị một trang</option>
            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </div>
      </div>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {!loading && !error && records.length === 0 && <p className="text-sm text-muted-foreground">Tháng này chưa có bảng lương.</p>}
      {warnings.length > 0 && (
        <Alert variant="warning"><AlertDescription>{warnings.map(w => <div key={w}>{w}</div>)}</AlertDescription></Alert>
      )}
      <section>
        <h2 className="mb-2 font-semibold">Hồ sơ từng đơn vị</h2>
        <div className="flex flex-wrap items-center gap-x-8 gap-y-2 border-t py-3">
          <span className="w-72 font-medium">Bảng chấm công</span>
          <Button size="sm" variant="outline" disabled={!deptId} onClick={printBcc}><Printer className="mr-1.5 h-4 w-4" /> In</Button>
          {!deptId && <span className="text-sm text-muted-foreground">Chọn một đơn vị để in</span>}
        </div>
        {KINDS.filter(isUnitReport).map(row)}
      </section>
      <section>
        <h2 className="mb-2 font-semibold">Toàn Trung tâm</h2>
        {KINDS.filter(k => !isUnitReport(k)).map(row)}
      </section>
    </div>
  )
}
