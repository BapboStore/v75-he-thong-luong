import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ChevronRight, Eye, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { cn, errorText } from '@/lib/utils'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { Modal } from '@dangbo/components/Modal'
import { StatusBar } from '@dangbo/components/StatusBar'
import { useParty } from '@dangbo/lib/PartyContext'
import {
  PERIOD_LABEL, TRACK_COLOR, TRACK_LABEL, TRACK_ORDER, completionRate, fetchOverview, listBranchReports, periodRange, receiveBranchReport,
  type BranchReport, type OverviewBranch, type PeriodType, localMonthIso,
} from '@dangbo/lib/partyReview'

/** Điều hành Đảng ủy V75 — tổng quan, giám sát chi bộ, nhận báo cáo. */
export default function CouncilPage() {
  const party = useParty()
  const [type, setType] = useState<PeriodType>('month')
  const [month, setMonth] = useState(() => localMonthIso())
  const ref = new Date(`${month}-01T00:00:00`)
  const period = periodRange(type, Number.isNaN(ref.getTime()) ? new Date() : ref)

  const [data, setData] = useState<OverviewBranch[]>([])
  const [reports, setReports] = useState<BranchReport[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<BranchReport | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [o, r] = await Promise.all([fetchOverview(period.from, period.to), listBranchReports(null)])
      setData(o); setReports(r)
    } catch (e) { setError(errorText(e, 'Không tải được số liệu.')) } finally { setLoading(false) }
  }, [period.from, period.to])
  useEffect(() => { void load() }, [load])

  const total = useMemo(() => {
    const t = { members: 0, announcements: 0, required: 0, approved: 0, pending: 0, revision_needed: 0, not_submitted: 0 }
    for (const b of data) {
      t.members += b.stats.members; t.announcements += b.stats.totals.announcements
      for (const k of ['required', ...TRACK_ORDER] as const) t[k] += b.stats.totals[k]
    }
    return t
  }, [data])
  const rate = completionRate(total.approved, total.required)
  const branchName = (id: string) => party.branches.find((b) => b.id === id)?.name ?? '—'

  if (!party.loading && !party.isAdmin && !party.isDangUy) {
    return <InternalLayout><p className="text-sm text-muted-foreground">Chỉ Đảng ủy V75 và quản trị hệ thống được xem trang này.</p></InternalLayout>
  }

  return (
    <InternalLayout>
      <div className="flex flex-wrap items-end gap-3 border-b-2 border-party-gold pb-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-party-red">Điều hành Đảng ủy V75</h1>
          <p className="text-sm text-muted-foreground">Tỷ lệ hoàn thành nhiệm vụ toàn Đảng bộ, tự cập nhật từ dữ liệu các chi bộ trực thuộc.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Loại kỳ" className="w-auto" value={type} onChange={(e) => setType(e.target.value as PeriodType)}>
            {(Object.keys(PERIOD_LABEL) as PeriodType[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
          </Select>
          <Input aria-label="Thuộc tháng" type="month" className="w-auto" value={month} onChange={(e) => setMonth(e.target.value)} />
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          </Button>
        </div>
      </div>
      <p className="mt-2 text-sm">Kỳ: <b>{period.label}</b> · tính các nhiệm vụ đăng trong kỳ</p>
      {error && <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}

      {/* Chỉ số toàn Đảng bộ */}
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Tỷ lệ hoàn thành toàn Đảng bộ" value={rate == null ? '—' : `${rate.toLocaleString('vi-VN')}%`} hint={`${total.approved}/${total.required} lượt Đạt`} strong />
        <Tile label="Đảng viên" value={total.members.toLocaleString('vi-VN')} hint={`${data.length} chi bộ trực thuộc`} />
        <Tile label="Nhiệm vụ đã triển khai" value={total.announcements.toLocaleString('vi-VN')} hint="có yêu cầu thực hiện / nộp file" />
        <Tile label="Đang chờ Chi ủy duyệt" value={total.pending.toLocaleString('vi-VN')} hint={`${total.revision_needed} cần bổ sung · ${total.not_submitted} chưa nộp`} />
      </div>

      {/* Biểu đồ + bảng giám sát chi bộ */}
      <section className="mt-6">
        <h2 className="mb-2 text-base font-bold text-party-red">Giám sát các chi bộ trực thuộc</h2>
        <div className="space-y-3">
          {data.map((b) => {
            const t = b.stats.totals
            return (
              <div key={b.branch_id} className="rounded-xl border bg-white p-3 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{b.name}</h3>
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {b.stats.members} đảng viên · {t.announcements} nhiệm vụ
                  </span>
                  <span className="ml-auto text-sm font-bold tabular-nums">
                    {t.completion_rate == null ? 'Chưa có nhiệm vụ' : `Hoàn thành ${Number(t.completion_rate).toLocaleString('vi-VN')}%`}
                  </span>
                  <Link to={`/noi-bo/chi-bo/kiem-tra?chi-bo=${b.branch_id}`}
                    className="inline-flex items-center text-sm font-medium text-party-red hover:underline">
                    Xem chi tiết <ChevronRight className="h-4 w-4" />
                  </Link>
                </div>
                {t.required > 0 && <StatusBar className="mt-2 border-0 p-0" counts={t} label="Kết quả trong kỳ" showLegend={false} />}
                <p className="mt-2 text-xs text-muted-foreground">
                  Báo cáo gần nhất: {b.last_report ? `${b.last_report.period_label} — ${b.last_report.status === 'received' ? 'Đảng ủy đã nhận' : 'chờ xác nhận'}` : 'chưa gửi'}
                </p>
              </div>
            )
          })}
          {data.length > 0 && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-slate-700" aria-label="Chú giải">
              {TRACK_ORDER.map((s) => <li key={s} className="inline-flex items-center gap-1.5"><Legend s={s} />{TRACK_LABEL[s]}</li>)}
            </ul>
          )}
        </div>

        {/* Bảng số (bản xem dạng bảng cho biểu đồ) */}
        <div className="mt-3 overflow-x-auto rounded-lg border bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <caption className="sr-only">Số liệu hoàn thành theo chi bộ, {period.label}</caption>
            <thead className="bg-party-bg text-right text-xs uppercase text-muted-foreground">
              <tr><th className="px-3 py-2 text-left">Chi bộ</th><th className="px-3 py-2">Lượt yêu cầu</th>
                {TRACK_ORDER.map((s) => <th key={s} className="px-3 py-2">{TRACK_LABEL[s]}</th>)}
                <th className="px-3 py-2">Tỷ lệ</th></tr>
            </thead>
            <tbody className="divide-y text-right tabular-nums">
              {data.map((b) => (
                <tr key={b.branch_id}>
                  <td className="px-3 py-2 text-left font-medium">{b.name}</td>
                  <td className="px-3 py-2">{b.stats.totals.required}</td>
                  {TRACK_ORDER.map((s) => <td key={s} className="px-3 py-2">{b.stats.totals[s]}</td>)}
                  <td className="px-3 py-2 font-semibold">{b.stats.totals.completion_rate == null ? '—' : `${b.stats.totals.completion_rate}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Báo cáo các chi bộ gửi lên */}
      <section className="mt-6">
        <h2 className="mb-2 text-base font-bold text-party-red">Báo cáo các chi bộ gửi lên</h2>
        {reports.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có báo cáo nào.</p> : (
          <ul className="divide-y rounded-lg border bg-white text-sm">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <b>{branchName(r.branch_id)}</b> · {r.period_label}
                <span className="tabular-nums text-muted-foreground">· {r.snapshot.totals.completion_rate == null ? '—' : `${r.snapshot.totals.completion_rate}%`}</span>
                <span className="text-xs text-muted-foreground">gửi {new Date(r.submitted_at).toLocaleString('vi-VN')}</span>
                <span className="ml-auto flex items-center gap-2">
                  {r.status === 'received'
                    ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-800"><CheckCircle2 className="h-4 w-4" /> Đã nhận</span>
                    : party.isDangUy && <Button size="sm" onClick={async () => {
                        try { await receiveBranchReport(r.id); await load() } catch (e) { setError(errorText(e, 'Không xác nhận được.')) }
                      }}>Xác nhận đã nhận</Button>}
                  <Button size="sm" variant="outline" onClick={() => setViewing(r)}><Eye className="mr-1 h-4 w-4" /> Xem</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal open={Boolean(viewing)} onClose={() => setViewing(null)} size="lg"
        title={viewing ? `${branchName(viewing.branch_id)} — Báo cáo ${viewing.period_label}` : ''}>
        {viewing && (
          <div className="space-y-3 text-sm">
            <p>{viewing.snapshot.members} đảng viên · {viewing.snapshot.totals.announcements} nhiệm vụ · tỷ lệ hoàn thành <b>{viewing.snapshot.totals.completion_rate ?? '—'}%</b></p>
            <StatusBar counts={viewing.snapshot.totals} label="Tổng hợp kỳ báo cáo" />
            <div className="overflow-x-auto rounded border">
              <table className="w-full text-xs">
                <thead className="bg-party-bg text-right uppercase text-muted-foreground">
                  <tr><th className="px-2 py-1.5 text-left">Nhiệm vụ</th><th className="px-2 py-1.5">Yêu cầu</th>
                    {TRACK_ORDER.map((s) => <th key={s} className="px-2 py-1.5">{TRACK_LABEL[s]}</th>)}<th className="px-2 py-1.5">Điểm TB</th></tr>
                </thead>
                <tbody className="divide-y text-right tabular-nums">
                  {viewing.snapshot.announcements.map((a) => (
                    <tr key={a.id}><td className="px-2 py-1.5 text-left">{a.title}</td><td className="px-2 py-1.5">{a.required}</td>
                      {TRACK_ORDER.map((s) => <td key={s} className="px-2 py-1.5">{a[s]}</td>)}
                      <td className="px-2 py-1.5">{a.avg_score_pct == null ? '—' : `${a.avg_score_pct}%`}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            {viewing.note && <p className="whitespace-pre-wrap rounded bg-party-bg p-3"><b>Ghi chú của Chi ủy:</b> {viewing.note}</p>}
            <p className="text-xs text-muted-foreground">Gửi bởi {viewing.submitted_by_name ?? '—'} lúc {new Date(viewing.submitted_at).toLocaleString('vi-VN')}
              {viewing.received_at && ` · Đảng ủy (${viewing.received_by_name ?? '—'}) nhận ${new Date(viewing.received_at).toLocaleString('vi-VN')}`}</p>
          </div>
        )}
      </Modal>
    </InternalLayout>
  )
}

function Tile({ label, value, hint, strong }: { label: string; value: string; hint: string; strong?: boolean }) {
  return (
    <div className={cn('rounded-xl border bg-white p-3 shadow-sm', strong ? 'border-t-4 border-t-party-gold' : 'border-t-4 border-t-party-red')}>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn('mt-1 font-bold tabular-nums text-slate-900', strong ? 'text-4xl' : 'text-3xl')}>{value}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

function Legend({ s }: { s: (typeof TRACK_ORDER)[number] }) {
  return <span className="h-2.5 w-2.5 rounded-sm" style={{ background: TRACK_COLOR[s] }} aria-hidden />
}
