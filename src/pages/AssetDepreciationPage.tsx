/** Module 10 — Tài sản › Hao mòn, khấu hao theo năm (TT 141/2025/TT-BTC): tính, kiểm, chốt, in. */
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileDown, Printer } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AssetGate, Stat } from '@/components/assets/common'
import { useAuth } from '@/contexts/AuthContext'
import { depReport, excelReport, printReport } from '@/lib/assetReports'
import { DEP_LABEL, UNIT_LABEL, assetError, calcDep, closeDep, dt, hasRole, isoToday, listDepEntries, listDepYears, reopenDep, useAssetAccess, vnd, type DepEntry, type DepYear } from '@/lib/assets'

export default function AssetDepreciationPage() {
  const { profile } = useAuth()
  const access = useAssetAccess(profile?.user.id)
  const staff = !!access && (access.is_admin || access.roles.length > 0)
  const kt = hasRole(access, 'quan_tri'), bgd = !!access?.roles.some(r => r.role === 'bgd')
  const thisYear = Number(isoToday().slice(0, 4))
  const [year, setYear] = useState(thisYear)
  const [years, setYears] = useState<DepYear[]>([])
  const [rows, setRows] = useState<DepEntry[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [onlyIssue, setOnlyIssue] = useState(false)

  const load = useCallback(async (y: number) => {
    setLoading(true)
    try { const [a, b] = await Promise.all([listDepYears(), listDepEntries(y)]); setYears(a); setRows(b) }
    catch (e) { setErr(assetError(e)) } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (staff) void load(year) }, [staff, year, load])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await fn(); await load(year) } catch (e) { setErr(assetError(e)) } finally { setBusy(false) }
  }
  const cur = years.find(y => y.year === year)
  const closed = cur?.status === 'da_chot'
  const issues = rows.filter(r => r.issue)
  const total = (f: (r: DepEntry) => number) => rows.reduce((s, r) => s + Number(f(r)), 0)
  const opts = [...new Set([thisYear + 1, thisYear, thisYear - 1, ...years.map(y => y.year)])].filter(y => y >= 2026).sort((a, b) => b - a)
  const reopen = () => {
    const r = window.prompt(`Lý do mở lại số liệu năm ${year}:`)
    if (r) void run(() => reopenDep(year, r))
  }

  return (
    <AssetGate access={access}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-2xl font-bold">Hao mòn, khấu hao</h1>
          <Select className="w-32" aria-label="Năm" value={year} onChange={e => setYear(Number(e.target.value))}>{opts.map(y => <option key={y} value={y}>Năm {y}</option>)}</Select>
          {kt && !closed && <Button variant="outline" disabled={busy} onClick={() => void run(() => calcDep(year))}>{busy ? 'Đang tính…' : rows.length ? 'Tính lại' : 'Tính năm này'}</Button>}
          {kt && !closed && rows.length > 0 && <Button disabled={busy || issues.length > 0} onClick={() => { if (window.confirm(`Chốt hao mòn, khấu hao năm ${year}? Số liệu sẽ khoá.`)) void run(() => closeDep(year)) }}>Chốt năm</Button>}
          {bgd && closed && <Button variant="ghost" disabled={busy} onClick={reopen}>Mở lại</Button>}
          <Button variant="outline" disabled={!rows.length} onClick={() => printReport(depReport(year, closed, rows))}><Printer className="mr-1 h-4 w-4" />In bảng</Button>
          <Button variant="outline" disabled={!rows.length} onClick={() => { excelReport(depReport(year, closed, rows)).catch(e => setErr(assetError(e))) }}><FileDown className="mr-1 h-4 w-4" />Excel</Button>
        </div>
        <p className="text-sm text-muted-foreground">Tính theo Thông tư 141/2025/TT-BTC, áp dụng từ năm 2026. Hao mòn tính một lần vào tháng 12; chế độ của từng tài sản do kế toán chọn trong hồ sơ.
          {cur && <> {closed ? <Badge variant="success">Đã chốt {dt(cur.closed_at)}</Badge> : <Badge variant="warning">Bản nháp, tính lúc {dt(cur.calculated_at)}</Badge>}</>}</p>
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        {issues.length > 0 && <Alert variant="warning"><AlertDescription>{issues.length} tài sản thiếu dữ liệu nên chưa tính được. Bổ sung trong hồ sơ rồi bấm Tính lại. <button type="button" className="font-medium underline" onClick={() => setOnlyIssue(v => !v)}>{onlyIssue ? 'Hiện tất cả' : 'Chỉ hiện các tài sản này'}</button></AlertDescription></Alert>}
        {rows.length > 0 && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Nguyên giá" value={vnd(total(r => r.cost))} /><Stat label={`Hao mòn năm ${year}`} value={vnd(total(r => r.hao_mon))} /><Stat label={`Khấu hao năm ${year}`} value={vnd(total(r => r.khau_hao))} /><Stat label={`Còn lại 31/12/${year}`} value={vnd(total(r => r.residual))} />
        </div>}
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow><TableHead>Tài sản</TableHead><TableHead>Phòng</TableHead><TableHead>Chế độ</TableHead><TableHead className="text-right">Nguyên giá</TableHead><TableHead className="text-right">Luỹ kế đầu năm</TableHead><TableHead className="text-right">Hao mòn</TableHead><TableHead className="text-right">Khấu hao</TableHead><TableHead className="text-right">Còn lại</TableHead><TableHead>Ghi chú</TableHead></TableRow></TableHeader>
            <TableBody>
              {loading && <TableEmpty colSpan={9}>Đang tải…</TableEmpty>}
              {!loading && !rows.length && <TableEmpty colSpan={9}>Chưa có bảng tính năm {year}.{kt && ' Bấm Tính năm này.'}</TableEmpty>}
              {rows.filter(r => !onlyIssue || r.issue).map(r => (
                <TableRow key={r.asset_id}>
                  <TableCell><Link to={`/tai-san/list?ma=${r.code}`} className="font-medium text-primary hover:underline">{r.code}</Link><div className="text-xs text-muted-foreground">{r.name}</div></TableCell>
                  <TableCell className="whitespace-nowrap">{UNIT_LABEL[r.unit_code]}</TableCell><TableCell className="text-xs">{DEP_LABEL[r.dep_mode]}{r.life_years && `, ${Number(r.life_years)} năm`}</TableCell>
                  {[r.cost, r.accum_begin, r.hao_mon, r.khau_hao, r.residual].map((n, i) => <TableCell key={i} className="text-right tabular-nums">{vnd(n)}</TableCell>)}
                  <TableCell className={r.issue ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>{r.issue ?? r.note}</TableCell>
                </TableRow>))}
            </TableBody>
          </Table>
        </div>
      </div>
    </AssetGate>
  )
}
