import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ClipboardCheck, RefreshCw, Search, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { supabase } from '@/lib/supabase'
import { cn, errorText } from '@/lib/utils'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { Modal } from '@dangbo/components/Modal'
import { ReviewDialog } from '@dangbo/components/ReviewDialog'
import { StatusBadge } from '@dangbo/components/StatusBadge'
import { StatusBar } from '@dangbo/components/StatusBar'
import { useParty } from '@dangbo/lib/PartyContext'
import {
  PERIOD_LABEL, TRACK_COLOR, TRACK_LABEL, TRACK_ORDER, completionRate, countBranchMembers, fetchTracking, kpiFromTracking,
  listBranchReports, periodRange, submitBranchReport,
  type BranchReport, type PeriodType, type TrackStatus, type TrackingRow, localMonthIso,
} from '@dangbo/lib/partyReview'

/** Chi bộ · Tab 2 "Kiểm tra, Kiểm soát Kết quả". */
export default function ReviewPage() {
  const party = useParty()
  const [params, setParams] = useSearchParams()
  const branches = useMemo(() => party.branches.filter((b) => party.canView(b.id)), [party])
  const branchId = params.get('chi-bo') && branches.some((b) => b.id === params.get('chi-bo'))
    ? params.get('chi-bo')! : (branches.find((b) => b.id === party.ctx?.member?.branch_id) ?? branches[0])?.id ?? ''
  const canManage = branchId ? party.canManage(branchId) : false

  const [rows, setRows] = useState<TrackingRow[]>([])
  const [members, setMembers] = useState(0)
  const [reports, setReports] = useState<BranchReport[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [annFilter, setAnnFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState<'' | TrackStatus>('')
  const [q, setQ] = useState('')
  const [reviewing, setReviewing] = useState<string | null>(null)
  const [reportOpen, setReportOpen] = useState(false)
  const [live, setLive] = useState(false)

  const load = useCallback(async () => {
    if (!branchId) return
    setLoading(true); setError(null)
    try {
      const [t, m, r] = await Promise.all([fetchTracking(branchId, null), countBranchMembers(branchId), listBranchReports(branchId)])
      setRows(t); setMembers(m); setReports(r)
    } catch (e) {
      setError(errorText(e, 'Không tải được kết quả.'))
    } finally {
      setLoading(false)
    }
  }, [branchId])

  useEffect(() => { void load() }, [load])

  // Realtime: đảng viên nộp / cấp ủy duyệt → tự làm mới (gộp sự kiện dồn dập trong 0,8 giây)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    if (!branchId) return
    const ch = supabase.channel(`party-sub-${branchId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'party_submissions', filter: `branch_id=eq.${branchId}` }, () => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => { void load() }, 800)
      })
      .subscribe((st) => setLive(st === 'SUBSCRIBED'))
    return () => { if (timer.current) clearTimeout(timer.current); void supabase.removeChannel(ch) }
  }, [branchId, load])

  const anns = useMemo(() => {
    const m = new Map<string, { id: string; title: string }>()
    for (const r of rows) if (!m.has(r.announcement_id)) m.set(r.announcement_id, { id: r.announcement_id, title: r.title })
    return [...m.values()]
  }, [rows])

  const scoped = rows.filter((r) => !annFilter || r.announcement_id === annFilter)
  const kpi = kpiFromTracking(scoped, members)
  const rate = completionRate(kpi.approved, kpi.required)
  const shown = scoped.filter((r) =>
    (!statusFilter || r.status === statusFilter) &&
    (!q.trim() || r.full_name.toLowerCase().includes(q.trim().toLowerCase())))

  return (
    <InternalLayout>
      <div className="flex flex-wrap items-end gap-3 border-b-2 border-party-gold pb-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-party-red">Kiểm tra, Kiểm soát Kết quả</h1>
          <p className="text-sm text-muted-foreground">Theo dõi việc thực hiện nhiệm vụ của đảng viên và kết luận của Chi ủy.</p>
        </div>
        {canManage && (
          <Button onClick={() => setReportOpen(true)}><Send className="mr-1 h-4 w-4" /> Gửi báo cáo lên Đảng ủy</Button>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {branches.length > 1 ? (
          <Select aria-label="Chọn chi bộ" className="w-auto min-w-[16rem]" value={branchId}
            onChange={(e) => setParams({ 'chi-bo': e.target.value }, { replace: true })}>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        ) : <span className="text-sm font-semibold">{branches[0]?.name}</span>}
        <span className={cn('inline-flex items-center gap-1 text-xs', live ? 'text-green-700' : 'text-muted-foreground')}>
          <span className={cn('h-2 w-2 rounded-full', live ? 'bg-green-600' : 'bg-slate-400')} aria-hidden />
          {live ? 'Cập nhật trực tiếp' : 'Chưa kết nối cập nhật trực tiếp'}
        </span>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn('mr-1 h-4 w-4', loading && 'animate-spin')} /> Tải lại
        </Button>
      </div>

      {error && <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}

      {/* KPI */}
      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Tổng số đảng viên" value={kpi.members} hint={`${anns.length} nhiệm vụ · ${kpi.required} lượt yêu cầu`} />
        <Kpi label="Đã hoàn thành (Đạt)" value={kpi.approved} hint={rate == null ? '—' : `Tỷ lệ ${rate.toLocaleString('vi-VN')}%`} dot="approved" />
        <Kpi label="Đang chờ duyệt" value={kpi.pending} hint="Chờ Chi ủy kiểm tra" dot="pending" />
        <Kpi label="Chưa nộp / Cần bổ sung" value={kpi.not_submitted + kpi.revision_needed}
          hint={`${kpi.not_submitted} chưa nộp · ${kpi.revision_needed} cần bổ sung`} dot="not_submitted" />
      </div>
      {kpi.required > 0 && <StatusBar className="mt-3" counts={kpi} label={annFilter ? 'Nhiệm vụ đang chọn' : 'Tất cả nhiệm vụ'} />}

      {/* Bộ lọc */}
      <div className="mt-5 flex flex-wrap items-end gap-2">
        <div className="min-w-[14rem] flex-1 space-y-1">
          <Label htmlFor="f-ann" className="text-xs">Thông báo</Label>
          <Select id="f-ann" value={annFilter} onChange={(e) => setAnnFilter(e.target.value)}>
            <option value="">Tất cả thông báo có nhiệm vụ ({anns.length})</option>
            {anns.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="f-st" className="text-xs">Trạng thái</Label>
          <Select id="f-st" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as TrackStatus | '')}>
            <option value="">Tất cả</option>
            {TRACK_ORDER.map((s) => <option key={s} value={s}>{TRACK_LABEL[s]}</option>)}
          </Select>
        </div>
        <div className="relative space-y-1">
          <Label htmlFor="f-q" className="text-xs">Tìm đảng viên</Label>
          <Search className="pointer-events-none absolute bottom-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
          <Input id="f-q" className="pl-8" placeholder="Họ tên" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {/* Bảng theo dõi */}
      <div className="mt-3 overflow-x-auto rounded-lg border bg-white">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-party-bg text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2">Đảng viên</th>
              {!annFilter && <th className="px-3 py-2">Thông báo</th>}
              <th className="px-3 py-2">Trạng thái</th>
              <th className="px-3 py-2 text-right">Điểm (link)</th>
              <th className="px-3 py-2 text-right">Tệp</th>
              <th className="px-3 py-2">Nộp lúc</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {shown.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                {rows.length === 0 ? 'Chưa có thông báo nào yêu cầu thực hiện / nộp file.' : 'Không có dòng nào khớp bộ lọc.'}
              </td></tr>
            )}
            {shown.map((r) => (
              <tr key={`${r.announcement_id}-${r.member_id}`} className="hover:bg-party-bg/60">
                <td className="px-3 py-2"><div className="font-medium">{r.full_name}</div>
                  {r.party_code && <div className="text-xs text-muted-foreground">{r.party_code}</div>}</td>
                {!annFilter && <td className="max-w-[18rem] truncate px-3 py-2" title={r.title}>{r.title}</td>}
                <td className="px-3 py-2"><StatusBadge status={r.status} />{r.is_late && <span className="ml-1 text-xs font-semibold text-red-700">muộn</span>}</td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {r.quiz_max != null ? `${Number(r.quiz_score).toLocaleString('vi-VN')}/${Number(r.quiz_max).toLocaleString('vi-VN')}`
                    : r.task_mode === 'external_url' && r.status !== 'not_submitted' ? 'Đã làm' : '—'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{r.file_count || '—'}</td>
                <td className="px-3 py-2 text-xs">{r.submitted_at ? new Date(r.submitted_at).toLocaleString('vi-VN') : '—'}</td>
                <td className="px-3 py-2 text-right">
                  {r.submission_id && r.status !== 'not_submitted' ? (
                    <Button size="sm" variant={r.status === 'pending' && canManage ? 'default' : 'outline'} onClick={() => setReviewing(r.submission_id)}>
                      <ClipboardCheck className="mr-1 h-4 w-4" /> Xem & Kiểm tra
                    </Button>
                  ) : <span className="text-xs text-muted-foreground">Chưa nộp</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Báo cáo đã gửi */}
      <section className="mt-6">
        <h2 className="mb-2 text-base font-bold text-party-red">Báo cáo đã gửi Đảng ủy</h2>
        {reports.length === 0 ? <p className="text-sm text-muted-foreground">Chưa gửi báo cáo nào.</p> : (
          <ul className="divide-y rounded-lg border bg-white text-sm">
            {reports.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <b>{r.period_label}</b>
                <span className="tabular-nums">· Tỷ lệ hoàn thành {r.snapshot.totals.completion_rate == null ? '—' : `${r.snapshot.totals.completion_rate}%`}
                  ({r.snapshot.totals.approved}/{r.snapshot.totals.required})</span>
                <span className="text-xs text-muted-foreground">gửi {new Date(r.submitted_at).toLocaleString('vi-VN')} bởi {r.submitted_by_name ?? '—'}</span>
                <span className={cn('ml-auto rounded-full border px-2 py-0.5 text-xs font-semibold',
                  r.status === 'received' ? 'border-green-300 bg-green-50 text-green-800' : 'border-amber-300 bg-amber-50 text-amber-900')}>
                  {r.status === 'received' ? `Đảng ủy đã nhận${r.received_at ? ' ' + new Date(r.received_at).toLocaleDateString('vi-VN') : ''}` : 'Chờ Đảng ủy xác nhận'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ReviewDialog submissionId={reviewing} onClose={() => setReviewing(null)} onReviewed={() => void load()} />
      {canManage && <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} branchId={branchId} onSent={() => void load()} />}
    </InternalLayout>
  )
}

function Kpi({ label, value, hint, dot }: { label: string; value: number; hint: string; dot?: TrackStatus }) {
  return (
    <div className="rounded-xl border border-t-4 border-t-party-red bg-white p-3 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {dot && <StatusDot status={dot} />}{label}
      </p>
      <p className="mt-1 text-3xl font-bold tabular-nums text-slate-900">{value.toLocaleString('vi-VN')}</p>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

function StatusDot({ status }: { status: TrackStatus }) {
  return <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: TRACK_COLOR[status] }} aria-hidden />
}

function ReportDialog({ open, onClose, branchId, onSent }: { open: boolean; onClose: () => void; branchId: string; onSent: () => void }) {
  const [type, setType] = useState<PeriodType>('month')
  const [month, setMonth] = useState(() => localMonthIso())
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const d = new Date(`${month}-01T00:00:00`)
  const period = periodRange(type, Number.isNaN(d.getTime()) ? new Date() : d)

  const send = async () => {
    setSaving(true); setError(null)
    try { await submitBranchReport(branchId, type, period.from, note); onSent(); onClose(); setNote('') }
    catch (e) { setError(errorText(e, 'Không gửi được báo cáo.')) }
    finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Gửi báo cáo kết quả lên Đảng ủy V75"
      footer={<><Button variant="outline" onClick={onClose}>Huỷ</Button><Button onClick={send} disabled={saving}>{saving ? 'Đang gửi…' : `Gửi báo cáo ${period.label}`}</Button></>}>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Máy chủ tự tổng hợp số liệu các nhiệm vụ đăng trong kỳ (số đảng viên, Đạt, chờ duyệt, cần bổ sung, chưa nộp, điểm trung bình) và khoá lại sau khi gửi. Gửi lại cùng kỳ sẽ cập nhật số liệu nếu Đảng ủy chưa xác nhận nhận.</p>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1"><Label htmlFor="rp-type">Kỳ báo cáo</Label>
            <Select id="rp-type" value={type} onChange={(e) => setType(e.target.value as PeriodType)}>
              {(Object.keys(PERIOD_LABEL) as PeriodType[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
            </Select></div>
          <div className="space-y-1"><Label htmlFor="rp-month">Thuộc tháng</Label>
            <Input id="rp-month" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
        </div>
        <p className="text-sm">Kỳ: <b>{period.label}</b> ({new Date(period.from).toLocaleDateString('vi-VN')} – {new Date(period.to).toLocaleDateString('vi-VN')})</p>
        <div className="space-y-1"><Label htmlFor="rp-note">Ghi chú / đánh giá của Chi ủy</Label>
          <Textarea id="rp-note" rows={4} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
