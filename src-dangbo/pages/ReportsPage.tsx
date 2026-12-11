import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileSpreadsheet, Lock, Printer, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn, errorText } from '@/lib/utils'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { useParty } from '@dangbo/lib/PartyContext'
import { PERIOD_LABEL, fetchOverview, localMonthIso, periodRange, type OverviewBranch, type PeriodType } from '@dangbo/lib/partyReview'
import {
  buildReportModel, exportReportExcel, finalizeCouncilReport, listBranchReportsOfPeriod, listCouncilReports, printReport,
  type BranchReportRef, type CouncilReport, type ReportModel,
} from '@dangbo/lib/councilReport'

const pct = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('vi-VN')}%`)

/** Báo cáo định kỳ toàn Đảng bộ — xem trước, xuất Excel / in PDF, chốt số liệu. */
export default function ReportsPage() {
  const party = useParty()
  const [type, setType] = useState<PeriodType>('quarter')
  const [month, setMonth] = useState(() => localMonthIso())
  const ref = new Date(`${month}-01T00:00:00`)
  const period = periodRange(type, Number.isNaN(ref.getTime()) ? new Date() : ref)

  const [branches, setBranches] = useState<OverviewBranch[]>([])
  const [branchReports, setBranchReports] = useState<BranchReportRef[]>([])
  const [finals, setFinals] = useState<CouncilReport[]>([])
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const final = finals.find((f) => f.period_type === type && f.period_start === period.from) ?? null

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [o, br, fs] = await Promise.all([fetchOverview(period.from, period.to), listBranchReportsOfPeriod(type, period.from), listCouncilReports()])
      setBranches(o); setBranchReports(br); setFinals(fs)
    } catch (e) { setError(errorText(e, 'Không tải được số liệu.')) } finally { setLoading(false) }
  }, [period.from, period.to, type])
  useEffect(() => { void load() }, [load])
  useEffect(() => { setNote(final?.note ?? '') }, [final?.id, final?.note])

  /** Kỳ đã chốt → báo cáo dựng từ snapshot (không đổi theo dữ liệu về sau); chưa chốt → số liệu trực tiếp. */
  const model: ReportModel = useMemo(() => final
    ? buildReportModel(final.period_label, final.period_start, final.period_end, final.snapshot.branches, final.snapshot.branch_reports, note,
      { by: final.finalized_by_name, at: final.finalized_at })
    : buildReportModel(period.label, period.from, period.to, branches, branchReports, note), [final, period, branches, branchReports, note])

  const run = async (fn: () => Promise<void> | void, ok?: string) => {
    setBusy(true); setError(null); setMsg(null)
    try { await fn(); if (ok) setMsg(ok) } catch (e) { setError(errorText(e, 'Thao tác không thành công.')) } finally { setBusy(false) }
  }

  if (!party.loading && !party.isAdmin && !party.isDangUy) {
    return <InternalLayout><p className="text-sm text-muted-foreground">Chỉ Đảng ủy V75 và quản trị hệ thống được xem trang này.</p></InternalLayout>
  }

  return (
    <InternalLayout>
      <div className="border-b-2 border-party-gold pb-3">
        <h1 className="text-xl font-bold text-party-red">Báo cáo định kỳ</h1>
        <p className="text-sm text-muted-foreground">Tổng hợp tự động số liệu các chi bộ theo tháng / quý / năm. Xuất Excel hoặc in, lưu PDF để gửi Đảng ủy cấp trên theo đường văn bản.</p>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-2">
        <div className="space-y-1"><Label htmlFor="rp-t" className="text-xs">Kỳ</Label>
          <Select id="rp-t" className="w-auto" value={type} onChange={(e) => setType(e.target.value as PeriodType)}>
            {(Object.keys(PERIOD_LABEL) as PeriodType[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
          </Select></div>
        <div className="space-y-1"><Label htmlFor="rp-m" className="text-xs">Thuộc tháng</Label>
          <Input id="rp-m" type="month" className="w-auto" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}><RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} /></Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy || loading} onClick={() => run(() => exportReportExcel(model))}>
            <FileSpreadsheet className="mr-1 h-4 w-4" /> Xuất Excel
          </Button>
          <Button variant="outline" disabled={busy || loading} onClick={() => run(() => printReport(model))}>
            <Printer className="mr-1 h-4 w-4" /> In / Lưu PDF
          </Button>
          {party.isDangUy && (
            <Button disabled={busy || loading} onClick={() => window.confirm(`Chốt số liệu ${period.label}? Báo cáo sẽ cố định theo số liệu hiện tại (chốt lại được nếu cần).`)
              && run(async () => { await finalizeCouncilReport(type, period.from, note); await load() }, `Đã chốt số liệu ${period.label}.`)}>
              <Lock className="mr-1 h-4 w-4" /> {final ? 'Chốt lại' : 'Chốt số liệu kỳ'}
            </Button>
          )}
        </div>
      </div>

      <p className={cn('mt-3 rounded-md border px-3 py-2 text-sm', final ? 'border-green-300 bg-green-50 text-green-900' : 'border-amber-300 bg-amber-50 text-amber-900')}>
        <b>{model.periodLabel}</b> ({new Date(model.from).toLocaleDateString('vi-VN')} – {new Date(model.to).toLocaleDateString('vi-VN')}) ·{' '}
        {final ? `Đã chốt ${new Date(final.finalized_at).toLocaleString('vi-VN')}${final.finalized_by_name ? ` bởi ${final.finalized_by_name}` : ''} — báo cáo dùng số liệu đã chốt.`
          : 'Chưa chốt — số liệu tạm tính theo dữ liệu hiện tại.'}
      </p>
      {error && <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
      {msg && <p className="mt-3 rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900" role="status">{msg}</p>}

      {/* Xem trước */}
      <section className="mt-4 rounded-xl border bg-white p-4 shadow-sm">
        <h2 className="font-bold text-party-red">I. Kết quả chung</h2>
        <p className="mt-1 text-sm leading-relaxed">
          {model.totals.branches} chi bộ · {model.totals.members} đảng viên · {model.totals.announcements} nhiệm vụ · {model.totals.required} lượt yêu cầu ·
          Đạt <b>{model.totals.approved}</b> · chờ {model.totals.pending} · bổ sung {model.totals.revision_needed} · chưa nộp {model.totals.not_submitted} ·
          Tỷ lệ hoàn thành <b>{pct(model.totals.rate)}</b>
        </p>

        <h2 className="mt-4 font-bold text-party-red">II. Theo chi bộ</h2>
        <div className="mt-1 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-party-bg text-right text-xs uppercase text-muted-foreground">
              <tr><th className="px-2 py-1.5 text-left">Chi bộ</th><th className="px-2 py-1.5">ĐV</th><th className="px-2 py-1.5">Nhiệm vụ</th><th className="px-2 py-1.5">Lượt YC</th>
                <th className="px-2 py-1.5">Đạt</th><th className="px-2 py-1.5">Chờ</th><th className="px-2 py-1.5">Bổ sung</th><th className="px-2 py-1.5">Chưa nộp</th>
                <th className="px-2 py-1.5">Tỷ lệ</th><th className="px-2 py-1.5 text-left">Báo cáo chi bộ</th></tr>
            </thead>
            <tbody className="divide-y text-right tabular-nums">
              {model.byBranch.map((b) => (
                <tr key={b.name}><td className="px-2 py-1.5 text-left font-medium">{b.name}</td><td className="px-2 py-1.5">{b.members}</td>
                  <td className="px-2 py-1.5">{b.announcements}</td><td className="px-2 py-1.5">{b.required}</td><td className="px-2 py-1.5">{b.approved}</td>
                  <td className="px-2 py-1.5">{b.pending}</td><td className="px-2 py-1.5">{b.revision_needed}</td><td className="px-2 py-1.5">{b.not_submitted}</td>
                  <td className="px-2 py-1.5 font-semibold">{pct(b.rate)}</td><td className="px-2 py-1.5 text-left text-xs">{b.reported}</td></tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 className="mt-4 font-bold text-party-red">III. Theo từng nhiệm vụ ({model.byTask.length})</h2>
        {model.byTask.length === 0 ? <p className="text-sm text-muted-foreground">Không có nhiệm vụ nào trong kỳ.</p> : (
          <div className="mt-1 overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-party-bg text-right text-xs uppercase text-muted-foreground">
                <tr><th className="px-2 py-1.5 text-left">Chi bộ</th><th className="px-2 py-1.5 text-left">Nhiệm vụ</th><th className="px-2 py-1.5">Lượt YC</th>
                  <th className="px-2 py-1.5">Đạt</th><th className="px-2 py-1.5">Chờ</th><th className="px-2 py-1.5">Bổ sung</th><th className="px-2 py-1.5">Chưa nộp</th><th className="px-2 py-1.5">Điểm TB</th></tr>
              </thead>
              <tbody className="divide-y text-right tabular-nums">
                {model.byTask.map((t, i) => (
                  <tr key={i}><td className="px-2 py-1.5 text-left">{t.branch}</td><td className="px-2 py-1.5 text-left">{t.title}</td><td className="px-2 py-1.5">{t.required}</td>
                    <td className="px-2 py-1.5">{t.approved}</td><td className="px-2 py-1.5">{t.pending}</td><td className="px-2 py-1.5">{t.revision_needed}</td>
                    <td className="px-2 py-1.5">{t.not_submitted}</td><td className="px-2 py-1.5">{t.avg == null ? '—' : `${t.avg}%`}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <h2 className="mt-4 font-bold text-party-red">IV. Đánh giá, nhận xét của Đảng ủy</h2>
        <Textarea rows={5} maxLength={8000} className="mt-1" value={note} onChange={(e) => setNote(e.target.value)} disabled={!party.isDangUy}
          placeholder={party.isDangUy ? 'Ưu điểm, hạn chế, phương hướng kỳ tới… (được lưu khi Chốt số liệu; in/xuất dùng nội dung đang nhập)' : 'Chỉ Đảng ủy nhập đánh giá.'} />
      </section>

      {finals.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-2 text-base font-bold text-party-red">Các kỳ đã chốt</h2>
          <ul className="divide-y rounded-lg border bg-white text-sm">
            {finals.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <b>{f.period_label}</b>
                <span className="text-xs text-muted-foreground">chốt {new Date(f.finalized_at).toLocaleString('vi-VN')}{f.finalized_by_name ? ` · ${f.finalized_by_name}` : ''}</span>
                <span className="ml-auto flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => run(() => exportReportExcel(buildReportModel(f.period_label, f.period_start, f.period_end,
                    f.snapshot.branches, f.snapshot.branch_reports, f.note ?? '', { by: f.finalized_by_name, at: f.finalized_at })))}>
                    <FileSpreadsheet className="mr-1 h-4 w-4" /> Excel</Button>
                  <Button size="sm" variant="outline" onClick={() => printReport(buildReportModel(f.period_label, f.period_start, f.period_end,
                    f.snapshot.branches, f.snapshot.branch_reports, f.note ?? '', { by: f.finalized_by_name, at: f.finalized_at }))}>
                    <Printer className="mr-1 h-4 w-4" /> In</Button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </InternalLayout>
  )
}
