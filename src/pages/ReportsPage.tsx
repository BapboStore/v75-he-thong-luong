/**
 * /reports -- Bao cao tong hop luong (Module 6, phien 15, v0.11.0).
 *
 * Cho admin_luong + admin_he_thong:
 *  - Filter: ky luong (thang/nam) + trang thai ban luong.
 *  - 4 KPI cards: Tong NV, Tong qui luong, Tong thue TNCN, Tong thuc linh.
 *  - Bieu do cot recharts: Thuc linh + Thue TNCN + BHXH NLD theo phong ban.
 *  - Bang tong hop theo phong ban voi cac cot so tien chinh.
 *  - Nut Xuat Excel tong hop (2 sheet: Tong hop + Chi tiet NV).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, Download, FileText, RotateCw, TrendingUp, Users, Wallet,
} from 'lucide-react'
import {
  BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { fetchSalaryReport, fetchSalaryTrend, listDepartments, type SalaryTrendPoint } from '@/lib/api'
import { exportSalaryReportToExcel, type DeptSummaryRow } from '@/lib/excel'
import { fmtVND, fmtVNDShort } from '@/lib/utils'
import type { Department, SalaryRecord, SalaryRecordStatus } from '@/lib/types'
import { SR_STATUS_LABEL } from '@/lib/types'

// helpers

function currentMonthYear(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  return `${y}-${m}`
}

function monthOptions(): string[] {
  const opts: string[] = []
  const d = new Date()
  for (let i = 0; i < 24; i++) {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    opts.push(`${y}-${m}`)
    d.setMonth(d.getMonth() - 1)
  }
  return opts
}

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

const STATUS_OPTIONS: Array<{ value: '' | SalaryRecordStatus; label: string }> = [
  { value: '', label: 'Tất cả trạng thái' },
  { value: 'approved', label: SR_STATUS_LABEL.approved },
  { value: 'pending',  label: SR_STATUS_LABEL.pending },
  { value: 'draft',    label: SR_STATUS_LABEL.draft },
  { value: 'cancelled', label: SR_STATUS_LABEL.cancelled },
]

// KPI Card sub-component

interface KpiCardProps {
  icon: React.ReactNode
  label: string
  value: string
  unit?: string
  bg?: string
  highlight?: boolean
}

function KpiCard({ icon, label, value, unit, bg = 'bg-card', highlight }: KpiCardProps) {
  return (
    <div className={`rounded-lg border p-4 ${bg}`}>
      <div className="flex items-center gap-2 text-sm text-muted-foreground mb-1">
        {icon}
        <span>{label}</span>
      </div>
      <div className={`text-2xl font-bold ${highlight ? 'text-primary' : ''}`}>{value}</div>
      {unit && (
        <div className="text-xs text-muted-foreground mt-0.5 truncate" title={unit}>{unit}</div>
      )}
    </div>
  )
}

// Main page

type ActiveTab = 'summary' | 'trend' | 'compare'
const TREND_MONTHS_OPTIONS = [6, 12, 18, 24] as const

/** Tháng liền trước của 'YYYY-MM'. */
function prevMonthOf(monthYear: string): string {
  const [y, m] = monthYear.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Dòng so sánh 2 kỳ theo phòng ban (C1). */
interface CompareRow {
  key: string
  name: string
  code: string
  soNVA: number
  soNVB: number
  thucLinhA: number
  thucLinhB: number
}

function DeltaCell({ a, b, money }: { a: number; b: number; money?: boolean }) {
  const diff = a - b
  if (b === 0 && a === 0) return <span className="text-muted-foreground">—</span>
  const pct = b > 0 ? (diff / b) * 100 : null
  const cls = diff > 0
    ? 'text-green-600 dark:text-green-400'
    : diff < 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'
  return (
    <span className={`font-medium ${cls}`}>
      {diff > 0 ? '+' : ''}{money ? fmtVNDShort(diff) : diff}
      {pct !== null && <span className="ml-1 text-xs">({pct > 0 ? '+' : ''}{Math.round(pct)}%)</span>}
    </span>
  )
}

export default function ReportsPage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('summary')

  // Tab "Tổng hợp"
  const [monthYear, setMonthYear] = useState(currentMonthYear)
  const [statusFilter, setStatusFilter] = useState<'' | SalaryRecordStatus>('')
  const [records, setRecords] = useState<SalaryRecord[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [exportingPdf, setExportingPdf] = useState(false)

  // Tab "Xu hướng"
  const [trendMonths, setTrendMonths] = useState<number>(12)
  const [trendData, setTrendData] = useState<SalaryTrendPoint[]>([])
  const [trendLoading, setTrendLoading] = useState(false)
  const [trendError, setTrendError] = useState<string | null>(null)

  // Tab "So sánh 2 kỳ" (C1)
  const [monthA, setMonthA] = useState(currentMonthYear)             // kỳ mới
  const [monthB, setMonthB] = useState(() => prevMonthOf(currentMonthYear())) // kỳ gốc
  const [cmpA, setCmpA] = useState<SalaryRecord[]>([])
  const [cmpB, setCmpB] = useState<SalaryRecord[]>([])
  const [cmpLoading, setCmpLoading] = useState(false)
  const [cmpError, setCmpError] = useState<string | null>(null)

  const deptMap = useMemo<Map<string, Department>>(() => {
    const m = new Map<string, Department>()
    departments.forEach(d => m.set(d.id, d))
    return m
  }, [departments])

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [recs, depts] = await Promise.all([
        fetchSalaryReport(monthYear, statusFilter || null),
        departments.length === 0 ? listDepartments() : Promise.resolve(departments),
      ])
      setRecords(recs)
      if (departments.length === 0) setDepartments(depts)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được báo cáo.')
    } finally {
      setLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthYear, statusFilter])

  useEffect(() => { load() }, [load])

  // ─── Xu hướng ──────────────────────────────────────────────────────────────
  const loadTrend = useCallback(async () => {
    setTrendLoading(true); setTrendError(null)
    try {
      const data = await fetchSalaryTrend(trendMonths)
      setTrendData(data)
    } catch (err) {
      setTrendError(err instanceof Error ? err.message : 'Không tải được dữ liệu xu hướng.')
    } finally {
      setTrendLoading(false)
    }
  }, [trendMonths])

  useEffect(() => {
    if (activeTab === 'trend') loadTrend()
  }, [activeTab, loadTrend])

  // ─── So sánh 2 kỳ (C1) ─────────────────────────────────────────────────────
  const loadCompare = useCallback(async () => {
    setCmpLoading(true); setCmpError(null)
    try {
      const [a, b, depts] = await Promise.all([
        fetchSalaryReport(monthA, null),
        fetchSalaryReport(monthB, null),
        departments.length === 0 ? listDepartments() : Promise.resolve(departments),
      ])
      setCmpA(a.filter(r => r.status !== 'cancelled'))
      setCmpB(b.filter(r => r.status !== 'cancelled'))
      if (departments.length === 0) setDepartments(depts)
    } catch (err) {
      setCmpError(err instanceof Error ? err.message : 'Không tải được dữ liệu so sánh.')
    } finally {
      setCmpLoading(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthA, monthB])

  useEffect(() => {
    if (activeTab === 'compare') loadCompare()
  }, [activeTab, loadCompare])

  const compareRows = useMemo<CompareRow[]>(() => {
    const agg = (recs: SalaryRecord[]) => {
      const m = new Map<string, { soNV: number; thucLinh: number }>()
      for (const r of recs) {
        const cur = m.get(r.department_id) ?? { soNV: 0, thucLinh: 0 }
        cur.soNV += 1
        cur.thucLinh += num(r.thuc_linh)
        m.set(r.department_id, cur)
      }
      return m
    }
    const a = agg(cmpA), b = agg(cmpB)
    const keys = new Set([...a.keys(), ...b.keys()])
    const rows: CompareRow[] = []
    keys.forEach(k => {
      const dept = deptMap.get(k)
      rows.push({
        key: k,
        name: dept?.name ?? k,
        code: dept?.code ?? k,
        soNVA: a.get(k)?.soNV ?? 0,
        soNVB: b.get(k)?.soNV ?? 0,
        thucLinhA: a.get(k)?.thucLinh ?? 0,
        thucLinhB: b.get(k)?.thucLinh ?? 0,
      })
    })
    return rows.sort((x, y) => x.code.localeCompare(y.code))
  }, [cmpA, cmpB, deptMap])

  // Top NV biến động nhiều nhất giữa 2 kỳ (theo |chênh lệch tiền|)
  const topMovers = useMemo(() => {
    const byEmpB = new Map<string, SalaryRecord>()
    for (const r of cmpB) {
      if (!byEmpB.has(r.employee_id) || r.status === 'approved') byEmpB.set(r.employee_id, r)
    }
    const seen = new Set<string>()
    const movers: Array<{ id: string; ho_ten: string; dept: string; a: number; b: number }> = []
    for (const r of cmpA) {
      if (seen.has(r.employee_id)) continue
      seen.add(r.employee_id)
      const prev = byEmpB.get(r.employee_id)
      if (!prev) continue
      movers.push({
        id: r.employee_id,
        ho_ten: r.ho_ten,
        dept: deptMap.get(r.department_id)?.code ?? '',
        a: num(r.thuc_linh),
        b: num(prev.thuc_linh),
      })
    }
    return movers
      .filter(m => m.a !== m.b)
      .sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b))
      .slice(0, 10)
  }, [cmpA, cmpB, deptMap])

  const trendChartData = useMemo(() =>
    trendData.map((p) => ({
      month: p.month_year,
      'Quỹ lương':  Math.round(p.tongQuiLuong / 1_000_000),
      'Thực lĩnh':  Math.round(p.tongThucLinh / 1_000_000),
      'Thuế TNCN':  Math.round(p.tongThueTNCN / 1_000_000),
    })),
  [trendData])

  const summaries = useMemo<DeptSummaryRow[]>(() => {
    const byDept = new Map<string, SalaryRecord[]>()
    for (const r of records) {
      const arr = byDept.get(r.department_id) ?? []
      arr.push(r)
      byDept.set(r.department_id, arr)
    }
    const rows: DeptSummaryRow[] = []
    byDept.forEach((recs, deptId) => {
      const dept = deptMap.get(deptId)
      rows.push({
        deptId,
        deptName: dept?.name ?? deptId,
        deptCode: dept?.code ?? deptId,
        soNV:          recs.length,
        tongChiuThue:  recs.reduce((s, r) => s + num(r.tong_chiu_thue), 0),
        tongKhongCT:   recs.reduce((s, r) => s + num(r.tong_khong_ct),  0),
        tongTrichNLD:  recs.reduce((s, r) => s + num(r.trich_nld),      0),
        tongCDP:       recs.reduce((s, r) => s + num(r.cdp),            0),
        tongThueTNCN:  recs.reduce((s, r) => s + num(r.thue_tncn),      0),
        tongTruyLinh:  recs.reduce((s, r) => s + num(r.truy_linh),      0),
        tongTruyThu:   recs.reduce((s, r) => s + num(r.truy_thu),       0),
        tongThucLinh:  recs.reduce((s, r) => s + num(r.thuc_linh),      0),
      })
    })
    return rows.sort((a, b) => a.deptCode.localeCompare(b.deptCode))
  }, [records, deptMap])

  const totals = useMemo(() => ({
    soNV:         summaries.reduce((s, r) => s + r.soNV, 0),
    tongQuiLuong: summaries.reduce((s, r) => s + r.tongChiuThue + r.tongKhongCT, 0),
    tongThueTNCN: summaries.reduce((s, r) => s + r.tongThueTNCN, 0),
    tongThucLinh: summaries.reduce((s, r) => s + r.tongThucLinh, 0),
  }), [summaries])

  const chartData = useMemo(() =>
    summaries.map((s) => ({
      name: s.deptCode.length > 8 ? s.deptCode.slice(0, 8) + '…' : s.deptCode,
      fullName: s.deptName,
      'Thực lĩnh': Math.round(s.tongThucLinh / 1_000_000),
      'Thuế TNCN':      Math.round(s.tongThueTNCN / 1_000_000),
      'BHXH NLĐ':      Math.round(s.tongTrichNLD / 1_000_000),
    })),
  [summaries])

  const MONTH_OPTIONS = useMemo(monthOptions, [])

  const onExport = async () => {
    if (summaries.length === 0) return
    setExporting(true); setError(null)
    try {
      exportSalaryReportToExcel({ summaries, records, monthYear })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xuất Excel thất bại.')
    } finally {
      setExporting(false)
    }
  }

  const onExportPdf = async () => {
    if (summaries.length === 0) return
    setExportingPdf(true); setError(null)
    try {
      const { jsPDF } = await import('jspdf')
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })

      // Header
      doc.setFontSize(14)
      doc.text('BAO CAO TONG HOP LUONG', 148, 14, { align: 'center' })
      doc.setFontSize(10)
      doc.text(`Ky luong: ${monthYear}${statusFilter ? '  |  Trang thai: ' + SR_STATUS_LABEL[statusFilter] : ''}`, 148, 21, { align: 'center' })

      // Table columns
      const cols = ['Phong ban', 'So NV', 'Chiu thue', 'Khong CT', 'BHXH NLD', 'CDP', 'Thue TNCN', 'Thuc linh']
      const colWidths = [50, 16, 32, 30, 28, 24, 28, 32]
      const startX = 10
      let y = 30

      const drawRow = (cells: string[], bold = false, bg?: string) => {
        let x = startX
        if (bg) {
          doc.setFillColor(bg)
          doc.rect(startX, y - 5, colWidths.reduce((a, b) => a + b, 0), 7, 'F')
        }
        doc.setFontSize(bold ? 9 : 8)
        doc.setFont('helvetica', bold ? 'bold' : 'normal')
        cells.forEach((cell, i) => {
          const align = i === 0 ? 'left' : 'right'
          const textX = align === 'right' ? x + colWidths[i] - 1 : x + 1
          doc.text(String(cell), textX, y, { align })
          x += colWidths[i]
        })
        // bottom border
        doc.setDrawColor(200, 200, 200)
        doc.line(startX, y + 2, startX + colWidths.reduce((a, b) => a + b, 0), y + 2)
        y += 7
      }

      // Header row
      drawRow(cols, true, '#e8e8f0')
      y += 1

      for (const s of summaries) {
        drawRow([
          s.deptName.slice(0, 28),
          String(s.soNV),
          (s.tongChiuThue / 1_000_000).toFixed(1),
          (s.tongKhongCT / 1_000_000).toFixed(1),
          (s.tongTrichNLD / 1_000_000).toFixed(1),
          (s.tongCDP / 1_000_000).toFixed(1),
          (s.tongThueTNCN / 1_000_000).toFixed(1),
          (s.tongThucLinh / 1_000_000).toFixed(1),
        ])
      }

      // Total row
      drawRow([
        `TONG CONG (${summaries.length} phong)`,
        String(totals.soNV),
        (summaries.reduce((s, r) => s + r.tongChiuThue, 0) / 1_000_000).toFixed(1),
        (summaries.reduce((s, r) => s + r.tongKhongCT, 0) / 1_000_000).toFixed(1),
        (summaries.reduce((s, r) => s + r.tongTrichNLD, 0) / 1_000_000).toFixed(1),
        (summaries.reduce((s, r) => s + r.tongCDP, 0) / 1_000_000).toFixed(1),
        (totals.tongThueTNCN / 1_000_000).toFixed(1),
        (totals.tongThucLinh / 1_000_000).toFixed(1),
      ], true, '#f0f0f8')

      doc.setFontSize(7)
      doc.setFont('helvetica', 'normal')
      doc.text('Don vi: trieu dong', startX, y + 3)

      doc.save(`bao-cao-luong-${monthYear}.pdf`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xuất PDF thất bại.')
    } finally {
      setExportingPdf(false)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <TrendingUp className="h-6 w-6 text-primary" /> Báo cáo tổng hợp lương
        </h1>
        <p className="text-sm text-muted-foreground">
          Tổng hợp bảng lương theo phòng ban. Chọn tab Tổng hợp để xem 1 kỳ, hoặc Xu hướng để so sánh nhiều tháng.
        </p>
      </div>

      {/* Tab switcher */}
      <div className="flex gap-1 border-b">
        {(['summary', 'trend', 'compare'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab === 'summary' ? 'Tổng hợp theo tháng' : tab === 'trend' ? 'Xu hướng nhiều tháng' : 'So sánh 2 kỳ'}
          </button>
        ))}
      </div>

      {/* ─── TAB: Xu hướng ─── */}
      {activeTab === 'trend' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end gap-4 rounded-md border bg-card p-4">
            <div className="space-y-1">
              <Label htmlFor="trend_months">Số tháng hiển thị</Label>
              <Select
                id="trend_months"
                value={String(trendMonths)}
                onChange={(e) => setTrendMonths(Number(e.target.value))}
                className="w-36"
              >
                {TREND_MONTHS_OPTIONS.map((m) => (
                  <option key={m} value={m}>{m} tháng</option>
                ))}
              </Select>
            </div>
            <Button variant="outline" onClick={loadTrend} disabled={trendLoading}>
              <RotateCw className={`mr-2 h-4 w-4 ${trendLoading ? 'animate-spin' : ''}`} />
              Tải lại
            </Button>
          </div>

          {trendError && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Lỗi</AlertTitle>
              <AlertDescription>{trendError}</AlertDescription>
            </Alert>
          )}

          {trendLoading && (
            <p className="text-sm text-muted-foreground animate-pulse">Đang tải dữ liệu xu hướng…</p>
          )}

          {!trendLoading && trendData.length === 0 && !trendError && (
            <p className="text-sm text-muted-foreground">
              Không có dữ liệu bảng lương trong {trendMonths} tháng gần nhất.
            </p>
          )}

          {!trendLoading && trendChartData.length > 0 && (
            <>
              <div className="rounded-md border bg-card p-4">
                <h2 className="text-base font-semibold mb-3">
                  Xu hướng quỹ lương {trendMonths} tháng gần nhất (đơn vị: triệu đồng)
                </h2>
                <ResponsiveContainer width="100%" height={300}>
                  <LineChart data={trendChartData} margin={{ top: 5, right: 20, bottom: 5, left: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} unit="tr" />
                    <Tooltip formatter={(val) => [`${val} triệu đ`]} />
                    <Legend />
                    <Line type="monotone" dataKey="Quỹ lương"  stroke="#6366f1" strokeWidth={2} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Thực lĩnh"  stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} />
                    <Line type="monotone" dataKey="Thuế TNCN"  stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              {/* Bảng tổng hợp theo tháng */}
              <div>
                <h2 className="text-base font-semibold mb-2">Chi tiết theo tháng</h2>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Kỳ lương</TableHead>
                      <TableHead className="text-right">Số NV</TableHead>
                      <TableHead className="text-right">Tổng quỹ lương</TableHead>
                      <TableHead className="text-right">Thuế TNCN</TableHead>
                      <TableHead className="text-right font-semibold">Thực lĩnh</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trendData.map((p) => (
                      <TableRow key={p.month_year}>
                        <TableCell className="font-mono">{p.month_year}</TableCell>
                        <TableCell className="text-right">{p.soNV}</TableCell>
                        <TableCell className="text-right text-sm">{fmtVND(p.tongQuiLuong)}</TableCell>
                        <TableCell className="text-right text-sm text-amber-600">{fmtVND(p.tongThueTNCN)}</TableCell>
                        <TableCell className="text-right font-semibold text-primary">{fmtVND(p.tongThucLinh)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ─── TAB: So sánh 2 kỳ (C1) ─── */}
      {activeTab === 'compare' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end gap-4 rounded-md border bg-card p-4">
            <div className="space-y-1">
              <Label htmlFor="cmp_month_b">Kỳ gốc</Label>
              <Select id="cmp_month_b" value={monthB} onChange={(e) => setMonthB(e.target.value)} className="w-40">
                {MONTH_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
              </Select>
            </div>
            <div className="pb-2 text-muted-foreground">so với</div>
            <div className="space-y-1">
              <Label htmlFor="cmp_month_a">Kỳ mới</Label>
              <Select id="cmp_month_a" value={monthA} onChange={(e) => setMonthA(e.target.value)} className="w-40">
                {MONTH_OPTIONS.map((m) => <option key={m} value={m}>{m}</option>)}
              </Select>
            </div>
            <Button variant="outline" onClick={loadCompare} disabled={cmpLoading}>
              <RotateCw className={`mr-2 h-4 w-4 ${cmpLoading ? 'animate-spin' : ''}`} />
              Tải lại
            </Button>
          </div>

          {cmpError && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Lỗi</AlertTitle>
              <AlertDescription>{cmpError}</AlertDescription>
            </Alert>
          )}

          {cmpLoading && <p className="text-sm text-muted-foreground animate-pulse">Đang tải dữ liệu so sánh…</p>}

          {!cmpLoading && compareRows.length === 0 && !cmpError && (
            <p className="text-sm text-muted-foreground">Cả hai kỳ đều chưa có dữ liệu bảng lương.</p>
          )}

          {!cmpLoading && compareRows.length > 0 && (
            <>
              <div>
                <h2 className="text-base font-semibold mb-2">Theo phòng ban — {monthB} → {monthA}</h2>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Phòng ban</TableHead>
                        <TableHead className="text-right">Số NV {monthB}</TableHead>
                        <TableHead className="text-right">Số NV {monthA}</TableHead>
                        <TableHead className="text-right">Thực lĩnh {monthB}</TableHead>
                        <TableHead className="text-right">Thực lĩnh {monthA}</TableHead>
                        <TableHead className="text-right">Chênh lệch</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {compareRows.map(row => (
                        <TableRow key={row.key}>
                          <TableCell>
                            <div className="font-medium">{row.name}</div>
                            <div className="text-xs text-muted-foreground">{row.code}</div>
                          </TableCell>
                          <TableCell className="text-right">{row.soNVB}</TableCell>
                          <TableCell className="text-right">{row.soNVA}</TableCell>
                          <TableCell className="text-right text-sm">{fmtVND(row.thucLinhB)}</TableCell>
                          <TableCell className="text-right text-sm">{fmtVND(row.thucLinhA)}</TableCell>
                          <TableCell className="text-right text-sm"><DeltaCell a={row.thucLinhA} b={row.thucLinhB} money /></TableCell>
                        </TableRow>
                      ))}
                      <TableRow className="bg-muted/50 font-bold border-t-2">
                        <TableCell>TỔNG CỘNG</TableCell>
                        <TableCell className="text-right">{compareRows.reduce((s, r) => s + r.soNVB, 0)}</TableCell>
                        <TableCell className="text-right">{compareRows.reduce((s, r) => s + r.soNVA, 0)}</TableCell>
                        <TableCell className="text-right">{fmtVND(compareRows.reduce((s, r) => s + r.thucLinhB, 0))}</TableCell>
                        <TableCell className="text-right">{fmtVND(compareRows.reduce((s, r) => s + r.thucLinhA, 0))}</TableCell>
                        <TableCell className="text-right">
                          <DeltaCell
                            a={compareRows.reduce((s, r) => s + r.thucLinhA, 0)}
                            b={compareRows.reduce((s, r) => s + r.thucLinhB, 0)}
                            money
                          />
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
              </div>

              {topMovers.length > 0 && (
                <div>
                  <h2 className="text-base font-semibold mb-2">Top nhân viên biến động nhiều nhất</h2>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Nhân viên</TableHead>
                          <TableHead>Phòng</TableHead>
                          <TableHead className="text-right">Thực lĩnh {monthB}</TableHead>
                          <TableHead className="text-right">Thực lĩnh {monthA}</TableHead>
                          <TableHead className="text-right">Chênh lệch</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {topMovers.map(m => (
                          <TableRow key={m.id}>
                            <TableCell className="font-medium">{m.ho_ten}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">{m.dept}</TableCell>
                            <TableCell className="text-right text-sm">{fmtVND(m.b)}</TableCell>
                            <TableCell className="text-right text-sm">{fmtVND(m.a)}</TableCell>
                            <TableCell className="text-right text-sm"><DeltaCell a={m.a} b={m.b} money /></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ─── TAB: Tổng hợp ─── */}
      {activeTab === 'summary' && (
        <div className="space-y-5">

      {error && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap items-end gap-4 rounded-md border bg-card p-4">
        <div className="space-y-1">
          <Label htmlFor="month_year">Kỳ lương</Label>
          <Select
            id="month_year"
            value={monthYear}
            onChange={(e) => setMonthYear(e.target.value)}
            className="w-40"
          >
            {MONTH_OPTIONS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor="status_filter">Trạng thái</Label>
          <Select
            id="status_filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as '' | SalaryRecordStatus)}
            className="w-48"
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </Select>
        </div>

        <Button variant="outline" onClick={load} disabled={loading}>
          <RotateCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Tải lại
        </Button>

        <div className="ml-auto flex gap-2">
          <Button
            variant="outline"
            onClick={onExportPdf}
            disabled={loading || exportingPdf || summaries.length === 0}
          >
            <FileText className="mr-2 h-4 w-4" />
            {exportingPdf ? 'Đang xuất...' : 'Xuất PDF'}
          </Button>
          <Button
            onClick={onExport}
            disabled={loading || exporting || summaries.length === 0}
          >
            <Download className="mr-2 h-4 w-4" />
            {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </Button>
        </div>
      </div>

      {loading && (
        <p className="text-sm text-muted-foreground animate-pulse">Đang tải dữ liệu báo cáo…</p>
      )}

      {!loading && records.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Không có bản lương nào cho kỳ <strong>{monthYear}</strong>
          {statusFilter ? ` với trạng thái "${SR_STATUS_LABEL[statusFilter]}"` : ''}.
        </p>
      )}

      {!loading && records.length > 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <KpiCard
              icon={<Users className="h-5 w-5 text-blue-500" />}
              label="Tổng số NV"
              value={String(totals.soNV)}
              unit="người"
              bg="bg-blue-50 dark:bg-blue-950/40"
            />
            <KpiCard
              icon={<Wallet className="h-5 w-5 text-green-500" />}
              label="Tổng quỹ lương"
              value={fmtVNDShort(totals.tongQuiLuong)}
              unit={fmtVND(totals.tongQuiLuong)}
              bg="bg-green-50 dark:bg-green-950/40"
            />
            <KpiCard
              icon={<TrendingUp className="h-5 w-5 text-amber-500" />}
              label="Tổng thuế TNCN"
              value={fmtVNDShort(totals.tongThueTNCN)}
              unit={fmtVND(totals.tongThueTNCN)}
              bg="bg-amber-50 dark:bg-amber-950/40"
            />
            <KpiCard
              icon={<Wallet className="h-5 w-5 text-primary" />}
              label="Tổng thực lĩnh"
              value={fmtVNDShort(totals.tongThucLinh)}
              unit={fmtVND(totals.tongThucLinh)}
              bg="bg-primary/5"
              highlight
            />
          </div>

          {chartData.length > 0 && (
            <div className="rounded-md border bg-card p-4">
              <h2 className="text-base font-semibold mb-3">
                Biểu đồ so sánh theo phòng ban (đơn vị: triệu đồng)
              </h2>
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={chartData} margin={{ top: 5, right: 10, bottom: 5, left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} unit="tr" />
                  <Tooltip
                    formatter={(val) => [`${val} triệu đ`]}
                    labelFormatter={(label) => {
                      const row = chartData.find(c => c.name === String(label))
                      return row?.fullName ?? String(label)
                    }}
                  />
                  <Legend />
                  <Bar dataKey="Thực lĩnh" fill="#6366f1" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Thuế TNCN"      fill="#f59e0b" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="BHXH NLĐ"       fill="#10b981" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          <div>
            <h2 className="text-base font-semibold mb-2">
              Chi tiết theo phòng ban — kỳ {monthYear}
              {statusFilter && (
                <Badge variant="secondary" className="ml-2 text-xs">
                  {SR_STATUS_LABEL[statusFilter]}
                </Badge>
              )}
            </h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Phòng ban</TableHead>
                  <TableHead className="text-right">Số NV</TableHead>
                  <TableHead className="text-right">Tổng chịu thuế</TableHead>
                  <TableHead className="text-right">Tổng KCT</TableHead>
                  <TableHead className="text-right">BHXH NLĐ</TableHead>
                  <TableHead className="text-right">CĐP</TableHead>
                  <TableHead className="text-right">Thuế TNCN</TableHead>
                  <TableHead className="text-right">Truy lĩnh</TableHead>
                  <TableHead className="text-right font-semibold">Thực lĩnh</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summaries.length === 0 ? (
                  <TableEmpty colSpan={9}>Không có dữ liệu.</TableEmpty>
                ) : (
                  <>
                    {summaries.map((s) => (
                      <TableRow key={s.deptId}>
                        <TableCell>
                          <div className="font-medium">{s.deptName}</div>
                          <div className="text-xs text-muted-foreground">{s.deptCode}</div>
                        </TableCell>
                        <TableCell className="text-right">{s.soNV}</TableCell>
                        <TableCell className="text-right text-sm">{fmtVND(s.tongChiuThue)}</TableCell>
                        <TableCell className="text-right text-sm">{fmtVND(s.tongKhongCT)}</TableCell>
                        <TableCell className="text-right text-sm">{fmtVND(s.tongTrichNLD)}</TableCell>
                        <TableCell className="text-right text-sm">{fmtVND(s.tongCDP)}</TableCell>
                        <TableCell className="text-right text-sm text-amber-600">{fmtVND(s.tongThueTNCN)}</TableCell>
                        <TableCell className="text-right text-sm">
                          {s.tongTruyLinh !== 0 ? fmtVND(s.tongTruyLinh) : '—'}
                        </TableCell>
                        <TableCell className="text-right font-semibold text-primary">{fmtVND(s.tongThucLinh)}</TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-muted/50 font-bold border-t-2">
                      <TableCell>TỔNG CỘNG ({summaries.length} phòng)</TableCell>
                      <TableCell className="text-right">{totals.soNV}</TableCell>
                      <TableCell className="text-right">{fmtVND(summaries.reduce((s, r) => s + r.tongChiuThue, 0))}</TableCell>
                      <TableCell className="text-right">{fmtVND(summaries.reduce((s, r) => s + r.tongKhongCT, 0))}</TableCell>
                      <TableCell className="text-right">{fmtVND(summaries.reduce((s, r) => s + r.tongTrichNLD, 0))}</TableCell>
                      <TableCell className="text-right">{fmtVND(summaries.reduce((s, r) => s + r.tongCDP, 0))}</TableCell>
                      <TableCell className="text-right text-amber-600">{fmtVND(totals.tongThueTNCN)}</TableCell>
                      <TableCell className="text-right">{fmtVND(summaries.reduce((s, r) => s + r.tongTruyLinh, 0))}</TableCell>
                      <TableCell className="text-right text-primary">{fmtVND(totals.tongThucLinh)}</TableCell>
                    </TableRow>
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
        </div>
      )}
    </div>
  )
}
