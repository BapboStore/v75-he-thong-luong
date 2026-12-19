/**
 * /attendance/daily — Chấm công theo ngày (v0.35, migration 030).
 *
 * - Lưới NV × ngày (1–31) của 1 phòng/tháng. Chọn ký hiệu ở thanh công cụ rồi
 *   bấm vào ô (bấm tiêu đề ngày = áp cho cả cột). Chế độ "Giờ ngoài giờ" /
 *   "Km" để nhập số cho từng ngày.
 * - Điểm danh hợp lệ trên app (theo tài khoản NV) TỰ ghi "X" vào ô trống
 *   ngay khi NV bấm Vào/Ra (trigger migration 031) — không cần file Excel.
 * - "Tự điền": ô trống ← đơn nghỉ đã duyệt → P/Ô/R, ngày lễ → L (và X cho
 *   điểm danh hợp lệ còn sót). Không ghi đè ô đã nhập tay.
 * - "Tổng hợp sang bảng công tháng": lưới ngày → attendance_office/security/
 *   technician/driver (đúng khối) ⇒ bảng lương tính như cũ. Chặn khi bảng
 *   công tháng đã nộp/chốt.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarRange, Eraser, FileSpreadsheet, Loader2, Printer, RotateCw, Save, Sigma, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useAuth } from '@/contexts/AuthContext'
import { AttendanceCloseBar } from '@/components/AttendanceCloseBar'
import { RemoteCheckinReview } from '@/components/RemoteCheckinReview'
import {
  getAttendanceClose, listApprovedLeavesInRange, listAttendanceDriver, listAttendanceOffice, listAttendanceSecurity,
  listAttendanceTechnician, listCheckins, listDailyAttendance, listDeptHistory, listDepartments, listEmployees,
  listHolidays, refreshDriverMatch, saveDailyAttendance, upsertAttendanceBatch,
  type AttendanceMonthClose,
} from '@/lib/api'
import { codeDef, codesFor, fieldsFor, isRules202611, summarizeMonth } from '@/lib/attendanceRules'
import { needsClose } from '@/lib/attendanceClose'
import { buildDeptIndex, employeesOfDeptInMonth, type DeptIndex } from '@/lib/deptHistory'
import {
  autofillSuggestions, groupCheckins, monthDays, weekdayLabel, type DayPresence,
} from '@/lib/dailyAttendance'
import { exportTimesheetExcel, printTimesheet, type TimesheetData } from '@/lib/attendancePrint'
import type { Khoi } from '@/lib/payroll'
import type { AttendanceDailyRow, Department, EmployeeFull } from '@/lib/types'
import { cn } from '@/lib/utils'

type Mode = 'code' | 'ngoai_gio' | 'so_km'
interface Cell { ky_hieu: string | null; ngoai_gio: number; so_km: number }

const KHOI_LABEL: Record<Khoi, string> = {
  office: 'Hành chính', security: 'Bảo vệ', technician: 'Kỹ thuật', driver: 'Lái xe',
}
const FIELD_SHORT: Record<string, string> = {
  cong_tg: 'Công', cong_t7cn: 'T7CN', ngoai_gio: 'NG (h)', cong_vd: 'VĐ', le_tet_hoc_phep: 'Phép/Lễ',
  le_tet_di_lam: 'Lễ ĐL', cong_ngay: 'Ca ngày', cong_dem: 'Ca đêm', s600: 'S600', xe_4_7: '4–7',
  xe_16_29: '16–29', cong_mia: 'Mia', nhan_cong: 'NC', cong_cho: 'Chờ', so_km: 'Km',
  cong_bv: 'BV', phep: 'Trong đó phép', om: 'Ốm', k47_vuot: 'K 4–7 thưởng', k1629_vuot: 'K 16–29 thưởng',
}
const TABLE_OF: Record<Khoi, 'attendance_office' | 'attendance_security' | 'attendance_technician' | 'attendance_driver'> = {
  office: 'attendance_office', security: 'attendance_security', technician: 'attendance_technician', driver: 'attendance_driver',
}

function thisMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function todayVN(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
}
const fmtTime = (iso: string | null) => (iso
  ? new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })
  : '')
// Đường kẻ lưới đậm hơn mặc định (border token quá nhạt để dò ô theo hàng/cột);
// vạch dày sau Chủ nhật để tách tuần.
const GRID = 'border-slate-300 dark:border-slate-600'
// T7 / CN tô vàng cam (CN đậm hơn) để tách khỏi ngày làm việc; ngày lễ vẫn đỏ.
const WEEKEND_HEAD: Record<number, string> = {
  6: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  0: 'bg-orange-200 text-orange-900 dark:bg-orange-900/70 dark:text-orange-200',
}
const WEEKEND_CELL: Record<number, string> = {
  6: 'bg-amber-50 dark:bg-amber-950/40',
  0: 'bg-orange-100 dark:bg-orange-950/50',
}
const weekSep = (wd: number) => (wd === 0 ? 'border-r-2 border-r-slate-500 dark:border-r-slate-400' : '')
const errMsg = (e: unknown, f: string) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? f)

export default function AttendanceDailyPage() {
  const { profile } = useAuth()
  const role = profile?.user.role ?? 'user'
  const lockedDept = role === 'truong_phong' ? profile?.user.department_id ?? null : null

  const [departments, setDepartments] = useState<Department[]>([])
  const [employees, setEmployees] = useState<EmployeeFull[]>([])
  const [deptIndex, setDeptIndex] = useState<DeptIndex>(new Map())
  const [deptId, setDeptId] = useState('')
  const [monthYear, setMonthYear] = useState(thisMonth())
  const [khoi, setKhoi] = useState<Khoi>('office')
  const [cells, setCells] = useState<Map<string, Cell>>(new Map())
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [holidays, setHolidays] = useState<Map<string, string>>(new Map())
  const [presence, setPresence] = useState<Map<string, DayPresence>>(new Map())
  const [leaves, setLeaves] = useState<Awaited<ReturnType<typeof listApprovedLeavesInRange>>>([])
  const [close, setClose] = useState<AttendanceMonthClose | null>(null)
  const [mode, setMode] = useState<Mode>('code')
  const [brush, setBrush] = useState<string | null>('X')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  useEffect(() => {
    (async () => {
      try {
        // Mọi NV + lịch sử công tác: tháng cũ vẫn thấy NV đã chuyển phòng / đã nghỉ (v0.39)
        const [d, e, h] = await Promise.all([listDepartments(), listEmployees({}), listDeptHistory()])
        setDepartments(d); setEmployees(e); setDeptIndex(buildDeptIndex(h))
        setDeptId(lockedDept ?? d[0]?.id ?? '')
      } catch (err) {
        setError(errMsg(err, 'Không tải được danh mục.'))
      }
    })()
  }, [lockedDept])

  // Khối theo loại lương của phòng (bảo vệ/kỹ thuật cho chọn)
  useEffect(() => {
    const d = departments.find(x => x.id === deptId)
    if (!d) return
    if (d.salary_type === 'hanh_chinh') setKhoi('office')
    else if (d.salary_type === 'lai_xe') setKhoi('driver')
    else setKhoi(/BV|BAO/i.test(d.code) ? 'security' : 'technician')
  }, [deptId, departments])

  const dept = departments.find(d => d.id === deptId)
  const emps = useMemo(
    () => (deptId ? employeesOfDeptInMonth(employees, deptIndex, deptId, monthYear) : [])
      .sort((a, b) => a.ho_ten.localeCompare(b.ho_ten, 'vi')),
    [employees, deptIndex, deptId, monthYear],
  )
  const days = useMemo(() => monthDays(monthYear, holidays), [monthYear, holidays])
  const from = `${monthYear}-01`
  const to = days.length ? days[days.length - 1].iso : from

  const load = useCallback(async () => {
    if (!deptId || emps.length === 0) { setCells(new Map()); setDirty(new Set()); setClose(null); return }
    setLoading(true); setError(null)
    try {
      const ids = emps.map(e => e.id)
      const [rows, hol, chk, lv, cl] = await Promise.all([
        listDailyAttendance(ids, from, to),
        listHolidays(from, to),
        listCheckins(from, to, ids),
        listApprovedLeavesInRange(ids, from, to),
        getAttendanceClose(deptId, monthYear),
      ])
      const m = new Map<string, Cell>()
      for (const r of rows) m.set(`${r.employee_id}|${r.ngay}`, { ky_hieu: r.ky_hieu, ngoai_gio: Number(r.ngoai_gio) || 0, so_km: Number(r.so_km) || 0 })
      setCells(m); setDirty(new Set())
      setHolidays(new Map(hol.map(h => [h.ngay, h.ten])))
      setPresence(groupCheckins(chk))
      setLeaves(lv)
      setClose(cl)
    } catch (e) {
      setError(errMsg(e, 'Không tải được bảng công ngày.'))
    } finally {
      setLoading(false)
    }
  }, [deptId, emps, from, to, monthYear])

  useEffect(() => { load() }, [load])

  // Một bên đã xác nhận ⇒ khoá lưới; đủ hai bên ⇒ được tổng hợp sang bảng tháng
  const locked = !!(close?.unit_at || close?.tchc_at)
  const closed = !!(close?.unit_at && close?.tchc_at)
  const canPush = closed || !needsClose(monthYear)

  const setCell = (key: string, patch: Partial<Cell>) => {
    if (locked) return
    setCells(prev => {
      const next = new Map(prev)
      const cur = next.get(key) ?? { ky_hieu: null, ngoai_gio: 0, so_km: 0 }
      next.set(key, { ...cur, ...patch })
      return next
    })
    setDirty(prev => new Set(prev).add(key))
  }

  const paint = (key: string) => setCell(key, { ky_hieu: brush })
  const paintColumn = (iso: string) => { for (const e of emps) paint(`${e.id}|${iso}`) }

  const autofill = () => {
    const existing = new Map([...cells].map(([k, v]) => [k, v.ky_hieu]))
    const sug = autofillSuggestions({ employeeIds: emps.map(e => e.id), days, existing, presence, leaves, today: todayVN() })
    for (const [k, code] of sug) setCell(k, { ky_hieu: code })
    setInfo(sug.size ? `Đã tự điền ${sug.size} ô từ nghỉ phép / ngày lễ / điểm danh — kiểm tra rồi bấm Lưu.` : 'Không có ô trống nào cần tự điền.')
  }

  const save = async (): Promise<boolean> => {
    if (dirty.size === 0) return true
    setBusy('save'); setError(null)
    try {
      const rows: AttendanceDailyRow[] = [...dirty].map(k => {
        const [employee_id, ngay] = k.split('|')
        const c = cells.get(k)!
        return { employee_id, department_id: deptId, ngay, ky_hieu: c.ky_hieu, ngoai_gio: c.ngoai_gio, so_km: c.so_km }
      })
      await saveDailyAttendance(rows)
      setDirty(new Set())
      setInfo(`Đã lưu ${rows.length} ô công.`)
      return true
    } catch (e) {
      setError(errMsg(e, 'Lưu thất bại.'))
      return false
    } finally {
      setBusy(null)
    }
  }

  const summaries = useMemo(() => {
    const out = new Map<string, Record<string, number>>()
    for (const e of emps) {
      const list = days.map(d => {
        const c = cells.get(`${e.id}|${d.iso}`)
        return { ngay: d.iso, ky_hieu: c?.ky_hieu ?? null, ngoai_gio: c?.ngoai_gio ?? 0, so_km: c?.so_km ?? 0 }
      })
      out.set(e.id, summarizeMonth(khoi, monthYear, list, holidays))
    }
    return out
  }, [emps, days, cells, khoi, holidays, monthYear])

  /** Ghi tổng hợp sang bảng công tháng của khối (giữ trạng thái nháp). */
  const pushMonthly = async () => {
    if (!canPush) { setError('Đơn vị và phòng TCHC phải cùng xác nhận bảng chấm công trước khi tổng hợp.'); return }
    if (!(await save())) return
    setBusy('push'); setError(null); setInfo(null)
    try {
      const driverSource = role === 'truong_phong' ? 'truong_phong' : 'admin_luong'
      const existing: { employee_id: string; status: string; source?: string; id?: string }[] =
        khoi === 'office' ? await listAttendanceOffice(deptId, monthYear)
          : khoi === 'security' ? await listAttendanceSecurity(deptId, monthYear)
            : khoi === 'technician' ? await listAttendanceTechnician(deptId, monthYear)
              : (await listAttendanceDriver(deptId, monthYear)).filter(r => r.source === driverSource)
      const blocked = existing.filter(r => r.status !== 'draft')
      if (blocked.length) {
        setError(`Bảng công tháng ${monthYear} của phòng đã ở trạng thái Chờ duyệt/Đã chốt (${blocked.length} NV) — mở chốt ở trang Tổng hợp công trước khi ghi đè.`)
        return
      }
      const rows = emps.map(e => ({
        employee_id: e.id, department_id: deptId, month_year: monthYear, status: 'draft' as const,
        ...(khoi === 'driver' ? { source: driverSource } : {}),
        ...summaries.get(e.id),
      }))
      await upsertAttendanceBatch(TABLE_OF[khoi], rows, khoi === 'driver' ? 'employee_id,month_year,source' : 'employee_id,month_year')
      let extra = ''
      if (khoi === 'driver') {
        const r = await refreshDriverMatch(deptId, monthYear)
        extra = ` Đối chiếu 2 nguồn: khớp ${r.matched}, lệch ${r.mismatched}.`
      }
      setInfo(`Đã tổng hợp ${rows.length} NV sang bảng công tháng ${monthYear} (khối ${KHOI_LABEL[khoi]}${khoi === 'driver' ? `, nguồn ${driverSource === 'truong_phong' ? 'trưởng phòng' : 'quản trị lương'}` : ''}).${extra} Mở "Tổng hợp công" để nộp/chốt.`)
    } catch (e) {
      setError(errMsg(e, 'Tổng hợp thất bại.'))
    } finally {
      setBusy(null)
    }
  }

  /** Dữ liệu in theo mẫu C01a — lấy đúng lưới đang hiện (kể cả ô chưa lưu). */
  const timesheet = (): TimesheetData => ({
    deptName: dept?.name ?? '',
    monthYear,
    days,
    rows: emps.map(e => ({
      hoTen: e.ho_ten,
      ngachBac: e.ngach_code ? `${e.ngach_code}${e.bac ? ` - B${e.bac}` : ''}` : e.chuc_vu ?? '',
      codes: days.map(d => cells.get(`${e.id}|${d.iso}`)?.ky_hieu ?? null),
    })),
  })
  const downloadExcel = async () => {
    setBusy('xlsx'); setError(null)
    try { await exportTimesheetExcel(timesheet()) }
    catch (e) { setError(errMsg(e, 'Không tạo được file Excel.')) }
    finally { setBusy(null) }
  }

  const codes = codesFor(khoi, monthYear)
  const sumFields = fieldsFor(khoi, monthYear)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <CalendarRange className="h-6 w-6 text-primary" /> Chấm công theo ngày
          </h1>
          <p className="text-sm text-muted-foreground">
            Nhân viên điểm danh hợp lệ trên app được tự chấm "X". Sửa/bổ sung: chọn ký hiệu rồi bấm vào ô (bấm tiêu đề ngày để áp cả cột). Chấm xong, đơn vị và phòng TCHC cùng xác nhận, rồi bấm "Tổng hợp" để chuyển sang bảng công tháng tính lương.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RotateCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} /> Tải lại
          </Button>
          <Button variant="outline" size="sm" onClick={autofill} disabled={loading || !!busy || locked}>
            <Wand2 className="mr-1.5 h-4 w-4" /> Tự điền nghỉ phép / lễ
          </Button>
          <Button variant="outline" size="sm" onClick={save} disabled={!!busy || dirty.size === 0}>
            {busy === 'save' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Lưu{dirty.size ? ` (${dirty.size})` : ''}
          </Button>
          <Button variant="outline" size="sm" onClick={() => printTimesheet(timesheet())} disabled={loading || emps.length === 0}
            title="In bảng chấm công theo mẫu C01a-HD (A4 ngang)">
            <Printer className="mr-1.5 h-4 w-4" /> In bảng chấm công
          </Button>
          <Button variant="outline" size="sm" onClick={downloadExcel} disabled={loading || !!busy || emps.length === 0}
            title="Tải file Excel theo mẫu C01a-HD để sửa tay rồi in">
            {busy === 'xlsx' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-1.5 h-4 w-4" />} Tải Excel
          </Button>
          <Button size="sm" onClick={pushMonthly} disabled={loading || !!busy || emps.length === 0 || !canPush}
            title={canPush ? undefined : 'Cần đơn vị và phòng TCHC cùng xác nhận trước'}>
            {busy === 'push' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sigma className="mr-1.5 h-4 w-4" />}
            Tổng hợp sang bảng công tháng
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="dd_dept">Phòng / đội</Label>
          <Select id="dd_dept" value={deptId} onChange={e => setDeptId(e.target.value)} disabled={!!lockedDept} className="w-64">
            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="dd_month">Tháng</Label>
          <Input id="dd_month" type="month" value={monthYear} onChange={e => setMonthYear(e.target.value)} className="w-40" />
        </div>
        {dept?.salary_type === 'bao_ve_ky_thuat' && (
          <div className="space-y-1">
            <Label htmlFor="dd_khoi">Khối</Label>
            <Select id="dd_khoi" value={khoi} onChange={e => setKhoi(e.target.value as Khoi)} className="w-36">
              <option value="security">Bảo vệ</option>
              <option value="technician">Kỹ thuật</option>
            </Select>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="dd_mode">Nhập</Label>
          <Select id="dd_mode" value={mode} onChange={e => setMode(e.target.value as Mode)} className="w-44">
            <option value="code">Ký hiệu công</option>
            <option value="ngoai_gio">Giờ ngoài giờ</option>
            {khoi === 'driver' && <option value="so_km">Số km</option>}
          </Select>
        </div>
      </div>

      {error && <Alert variant="destructive"><AlertTitle>Lỗi</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      {info && <Alert variant="success"><AlertDescription>{info}</AlertDescription></Alert>}

      {deptId && emps.length > 0 && !loading && (
        <AttendanceCloseBar deptId={deptId} monthYear={monthYear} close={close} role={role} userId={profile?.user.id}
          dirty={dirty.size > 0} onChanged={load} onError={setError} />
      )}

      <RemoteCheckinReview employeeIds={emps.map(e => e.id)} onDecided={load} hideWhenEmpty />

      {mode === 'code' && !locked && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-card p-2">
          {codes.map(c => (
            <button
              key={c.code} type="button" onClick={() => setBrush(c.code)} title={c.label}
              className={cn('rounded px-2 py-1 text-xs font-semibold ring-offset-1', c.tone, brush === c.code && 'ring-2 ring-primary')}
            >
              {c.code} <span className="font-normal opacity-80">{c.label}</span>
            </button>
          ))}
          <button
            type="button" onClick={() => setBrush(null)}
            className={cn('inline-flex items-center gap-1 rounded border px-2 py-1 text-xs', brush === null && 'ring-2 ring-primary')}
          >
            <Eraser className="h-3.5 w-3.5" /> Xoá ô
          </button>
          <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm border bg-amber-100" /> T7</span>
            <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm border bg-orange-200" /> CN</span>
            <span className="flex items-center gap-1"><span className="h-3 w-3 rounded-sm border bg-red-100" /> Lễ</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-green-500" /> có điểm danh hợp lệ</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> điểm danh ngoài phạm vi</span>
            <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" /> điểm danh ngoài chờ duyệt</span>
            <span className="flex items-center gap-1"><span className="h-0 w-0 border-b-[7px] border-r-[7px] border-b-red-600 border-r-transparent" /> cùng máy với người khác</span>
            <span className="flex items-center gap-1"><span className="h-0 w-0 border-b-[7px] border-r-[7px] border-b-violet-500 border-r-transparent" /> thiết bị mới</span>
          </span>
        </div>
      )}

      <div className="max-h-[75vh] overflow-auto rounded-md border border-slate-400 dark:border-slate-500">
        <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className={cn('sticky left-0 top-0 z-30 min-w-[170px] border-b-2 border-r-2 bg-muted px-2 py-1.5 text-left font-semibold', GRID, 'border-b-slate-500 border-r-slate-500 dark:border-b-slate-400 dark:border-r-slate-400')}>Họ tên</th>
              {days.map(d => (
                <th
                  key={d.iso}
                  onClick={() => mode === 'code' && paintColumn(d.iso)}
                  title={d.holiday ? `${d.holiday} — bấm để áp ký hiệu cho cả cột` : 'Bấm để áp ký hiệu cho cả cột'}
                  className={cn(
                    'sticky top-0 z-20 w-10 cursor-pointer border-b-2 border-r px-0.5 py-1 text-center font-medium',
                    GRID, 'border-b-slate-500 dark:border-b-slate-400', weekSep(d.weekday),
                    d.holiday ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' : d.weekend ? WEEKEND_HEAD[d.weekday] : 'bg-muted',
                  )}
                >
                  <div>{d.day}</div>
                  <div className="text-[10px] font-normal">{weekdayLabel(d.weekday)}</div>
                </th>
              ))}
              {sumFields.map(f => (
                <th key={f} className={cn('sticky top-0 z-20 border-b-2 border-r bg-sky-50 px-1.5 py-1 text-center font-semibold whitespace-nowrap dark:bg-sky-950', GRID, 'border-b-slate-500 dark:border-b-slate-400')}>{FIELD_SHORT[f] ?? f}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {emps.length === 0 && (
              <tr><td colSpan={days.length + sumFields.length + 1} className="p-6 text-center text-muted-foreground">Phòng chưa có nhân viên đang làm việc.</td></tr>
            )}
            {emps.map((e, i) => {
              const sum = summaries.get(e.id) ?? {}
              const zebra = i % 2 === 1 ? 'bg-slate-50 dark:bg-slate-900/60' : 'bg-background'
              return (
                <tr key={e.id} className="group">
                  <td className={cn('sticky left-0 z-10 border-b border-r-2 px-2 py-1 font-medium whitespace-nowrap group-hover:bg-sky-100 dark:group-hover:bg-sky-900/60', GRID, 'border-r-slate-500 dark:border-r-slate-400', zebra)}>
                    <span className="mr-1.5 inline-block w-5 text-right text-[10px] font-normal text-muted-foreground">{i + 1}</span>{e.ho_ten}
                  </td>
                  {days.map(d => {
                    const key = `${e.id}|${d.iso}`
                    const c = cells.get(key)
                    const p = presence.get(key)
                    const def = codeDef(c?.ky_hieu)
                    const tip = [
                      d.holiday ? `Lễ: ${d.holiday}` : '',
                      p ? `Điểm danh: ${fmtTime(p.first)}${p.last && p.last !== p.first ? ` → ${fmtTime(p.last)}` : ''}${p.valid ? '' : ' (ngoài phạm vi)'}` : '',
                      p?.sharedWith.length ? `⚠ Cùng thiết bị điểm danh cho: ${p.sharedWith.join(', ')}` : '',
                      p?.newDevice ? '⚠ Điểm danh từ thiết bị mới' : '',
                      p?.remotePending.length ? `Điểm danh ngoài chờ duyệt: ${p.remotePending.join(', ')}` : '',
                      def ? def.label : '',
                    ].filter(Boolean).join(' · ')
                    return (
                      <td
                        key={d.iso} title={tip || undefined}
                        className={cn(
                          'relative h-9 border-b border-r p-0 text-center group-hover:bg-sky-50 dark:group-hover:bg-sky-950/40',
                          GRID, weekSep(d.weekday),
                          d.holiday ? 'bg-red-50 dark:bg-red-950/40' : d.weekend ? WEEKEND_CELL[d.weekday] : zebra,
                          dirty.has(key) && 'outline outline-1 -outline-offset-1 outline-primary/60',
                        )}
                      >
                        {mode === 'code' ? (
                          <button
                            type="button" onClick={() => paint(key)}
                            className={cn('h-full w-full font-semibold', def?.tone)}
                          >
                            {c?.ky_hieu ?? ''}
                          </button>
                        ) : (
                          <input
                            type="number" min={0} disabled={locked} step={mode === 'ngoai_gio' ? 0.5 : 1}
                            value={(mode === 'ngoai_gio' ? c?.ngoai_gio : c?.so_km) || ''}
                            onChange={ev => setCell(key, { [mode]: Number(ev.target.value) || 0 } as Partial<Cell>)}
                            className="h-full w-full bg-transparent text-center outline-none [appearance:textfield] focus:bg-primary/10"
                          />
                        )}
                        {p && (
                          <span className={cn('pointer-events-none absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full', p.valid ? 'bg-green-500' : 'bg-amber-500')} />
                        )}
                        {p && p.remotePending.length > 0 && (
                          <span className="pointer-events-none absolute left-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-sky-500" />
                        )}
                        {p && (p.sharedWith.length > 0 || p.newDevice) && (
                          <span className={cn(
                            'pointer-events-none absolute bottom-0 left-0 h-0 w-0 border-b-[7px] border-r-[7px] border-r-transparent',
                            p.sharedWith.length ? 'border-b-red-600' : 'border-b-violet-500',
                          )} />
                        )}
                      </td>
                    )
                  })}
                  {sumFields.map(f => (
                    <td key={f} className={cn('border-b border-r bg-sky-50/70 px-1.5 text-center font-mono tabular-nums dark:bg-sky-950/40', GRID)}>
                      {sum[f] ? sum[f] : <span className="text-muted-foreground">·</span>}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        {isRules202611(monthYear) ? (
          <>Quy tắc tổng hợp từ 11/2026: đi làm <strong>ngày lễ</strong> hưởng đủ công ngày đó và thêm 1 công "Lễ ĐL". <strong>Thứ 7/CN</strong> tính "T7CN"
            với văn phòng, trạm và bảo vệ không đi ca đêm; lái xe và bảo vệ đi ca giữ nguyên cột công. P/L/H/R hưởng lương; Ô/TS/KL/V/NB không tính lương. </>
        ) : (
          <>Quy tắc tổng hợp: ký hiệu đi làm vào <strong>Thứ 7/CN</strong> tính "T7CN", vào <strong>ngày lễ</strong> tính "Lễ đi làm";
            P/L/H/R tính "Phép/Lễ" (hưởng lương); Ô/TS/KL/V không tính lương. </>
        )}
        Ngày lễ do quản trị khai báo ở Cài đặt → Điểm danh & ngày lễ.
      </p>
    </div>
  )
}
