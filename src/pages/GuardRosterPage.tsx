/**
 * /guard-roster — Lịch trực bảo vệ hằng tháng (v0.41, migration 040).
 * Lưới NV tổ bảo vệ × ngày; mỗi ô 1 ký hiệu: Ca 1 / Ca 2 / Ca 3 / HC / Nghỉ / Phép.
 *  - Chỉ huy (TP TCHC / admin): tô ô, xếp xoay ca tự động (nối tiếp tháng trước),
 *    lưu nháp, công bố. Cảnh báo ngày thiếu người ca 1/2/3 trước khi công bố.
 *  - Tổ bảo vệ: xem bảng đã công bố, dòng của mình được tô nổi.
 *  - In khổ A4 ngang.
 * Danh sách NV = phòng TCHC_BV trong tháng (lịch sử công tác, RPC guard_roster_members).
 * v0.42 (migration 041): đơn nghỉ đã duyệt tự điền P; nút "Chuyển sang chấm công" ghi
 * lịch trực vào Chấm công theo ngày (Ca 1/2/HC → X, Ca 3 → Đ, P → P/Ô/R).
 */
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRightLeft, CalendarClock, Eraser, Loader2, Megaphone, Printer, Save, Undo2, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useAuth } from '@/contexts/AuthContext'
import {
  getGuardRoster, guardRosterToDaily, isGuardCommander, listAttendanceSites, listGuardLeaves, listGuardMembers,
  listHolidays, saveGuardRoster,
} from '@/lib/api'
import { monthDays, weekdayLabel, type MonthDay } from '@/lib/dailyAttendance'
import {
  DEFAULT_PATTERN, LEAVE_TYPE_LABEL, ROSTER_CODES, applyLeaves, autoRotate, continueOffsets, dayCoverage, dd,
  leaveDays, memberTotals, rosterCode, uncoveredDays, type RosterCells, type RosterCode,
} from '@/lib/guardRoster'
import type { GuardMember, GuardRoster } from '@/lib/types'
import { cn } from '@/lib/utils'

const GRID = 'border-slate-300 dark:border-slate-600'
const WEEKEND_HEAD: Record<number, string> = {
  6: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  0: 'bg-orange-200 text-orange-900 dark:bg-orange-900/70 dark:text-orange-200',
}
const weekSep = (wd: number) => (wd === 0 ? 'border-r-2 border-r-slate-500 dark:border-r-slate-400' : '')
const errMsg = (e: unknown, f: string) => (e as { message?: string })?.message ?? f

function thisMonth(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()).slice(0, 7)
}
function prevMonthOf(m: string): string {
  const [y, mo] = m.split('-').map(Number)
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`
}
const daysIn = (m: string) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).getUTCDate() }
const monthLabel = (m: string) => `tháng ${Number(m.slice(5))}/${m.slice(0, 4)}`

export default function GuardRosterPage() {
  const { profile } = useAuth()
  const myEmp = profile?.employee?.id ?? null

  const [month, setMonth] = useState(thisMonth())
  const [sites, setSites] = useState<string[]>([])
  const [mucTieu, setMucTieu] = useState('')
  const [isCmd, setIsCmd] = useState(false)
  const [members, setMembers] = useState<GuardMember[]>([])
  const [roster, setRoster] = useState<GuardRoster | null>(null)
  const [cells, setCells] = useState<RosterCells>({})
  const [order, setOrder] = useState<string[]>([])
  const [holidays, setHolidays] = useState<Map<string, string>>(new Map())
  // { employee_id: { "03": "om" } } — ngày có đơn nghỉ đã duyệt
  const [leaves, setLeaves] = useState<Record<string, Record<string, string>>>({})
  const [brush, setBrush] = useState<RosterCode | null>('1')
  const [dirty, setDirty] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err' | 'warn'; text: string } | null>(null)

  useEffect(() => {
    (async () => {
      let names: string[] = []
      try { names = (await listAttendanceSites()).filter(s => s.is_active).map(s => s.name) } catch { /* mặc định */ }
      if (!names.length) names = ['Trụ sở 1']
      setSites(names); setMucTieu(m => m || names[0])
      setIsCmd(await isGuardCommander())
    })()
  }, [])

  useEffect(() => {
    if (!mucTieu) return
    let alive = true
    setLoading(true); setMsg(null)
    ;(async () => {
      try {
        const n = daysIn(month)
        const [mem, r, hol, lv] = await Promise.all([
          listGuardMembers(month),
          getGuardRoster(month, mucTieu),
          listHolidays(`${month}-01`, `${month}-${dd(n)}`).catch(() => []),
          listGuardLeaves(month).catch(() => []),
        ])
        if (!alive) return
        setMembers(mem); setRoster(r)
        setHolidays(new Map(hol.map(h => [h.ngay, h.ten])))
        const lvDays = leaveDays(lv, month, n)
        setLeaves(lvDays)
        // Đơn nghỉ đã duyệt (kể cả duyệt sau khi lập lịch) tự hiện P trên bảng đã có
        const merged = r ? applyLeaves(r.cells as RosterCells, lvDays) : { cells: {} as RosterCells, changed: 0 }
        setCells(merged.cells)
        // Thứ tự: theo bảng đã lưu, thêm NV mới vào tổ ở cuối
        const saved = r?.members ?? []
        setOrder([...saved, ...mem.map(m => m.id).filter(id => !saved.includes(id))])
        setDirty(merged.changed > 0)
        if (merged.changed > 0) {
          setMsg({ tone: 'warn', text: `Đã tự điền P cho ${merged.changed} ngày có đơn nghỉ phép đã duyệt — chỉ huy bấm Lưu (hoặc Công bố lại) để giữ.` })
        }
      } catch (e) {
        if (alive) setMsg({ tone: 'err', text: errMsg(e, 'Không tải được lịch trực.') })
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [month, mucTieu])

  const days: MonthDay[] = useMemo(() => monthDays(month, holidays), [month, holidays])
  const nameOf = useMemo(() => new Map(members.map(m => [m.id, m])), [members])
  const uncovered = useMemo(() => uncoveredDays(cells, order, days.length), [cells, order, days.length])
  const editable = isCmd
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())

  const switchTo = (m: string, t: string) => {
    if (dirty && !confirm('Lịch trực đang có thay đổi chưa lưu. Bỏ thay đổi?')) return
    setMonth(m); setMucTieu(t)
  }

  const paint = (id: string, day: number) => {
    if (!editable) return
    setCells(c => {
      const row = { ...(c[id] ?? {}) }
      if (brush) row[dd(day)] = brush
      else delete row[dd(day)]
      return { ...c, [id]: row }
    })
    setDirty(true)
  }

  const onAuto = async () => {
    if (!order.length) return
    const hasData = Object.values(cells).some(r => Object.keys(r).length)
    if (hasData && !confirm('Xếp tự động sẽ ghi đè toàn bộ lịch tháng này. Tiếp tục?')) return
    setBusy('auto'); setMsg(null)
    try {
      // Nối tiếp chu kỳ tháng trước nếu có bảng tháng trước
      const pm = prevMonthOf(month)
      const prev = await getGuardRoster(pm, mucTieu).catch(() => null)
      const offsets = prev ? continueOffsets(prev.cells as RosterCells, daysIn(pm)) : undefined
      const { cells: next, changed } = applyLeaves(autoRotate(order, days.length, DEFAULT_PATTERN, offsets), leaves)
      setCells(next)
      setDirty(true)
      setMsg({ tone: 'ok', text: `Đã xếp xoay ca 1 → 2 → 3 → Nghỉ${prev ? ' (nối tiếp tháng trước)' : ''}${changed ? `, điền P cho ${changed} ngày nghỉ phép đã duyệt` : ''}. Chỉnh từng ô nếu cần rồi bấm Lưu.` })
    } finally {
      setBusy(null)
    }
  }

  const persist = async (status: 'draft' | 'published'): Promise<GuardRoster> => {
    // Bỏ dòng của người không còn trong tổ và không có ô nào
    const keep = order.filter(id => nameOf.has(id) || Object.keys(cells[id] ?? {}).length)
    const r = await saveGuardRoster(roster?.id ?? null, {
      month_year: month, muc_tieu: mucTieu, members: keep,
      cells: Object.fromEntries(keep.map(id => [id, cells[id] ?? {}])), note: roster?.note ?? null, status,
    })
    setRoster(r); setOrder(keep); setDirty(false)
    return r
  }

  const toAttendance = async () => {
    if (!confirm(`Chuyển lịch trực ${monthLabel(month)} (${mucTieu}) sang Chấm công theo ngày?\n`
      + 'Ca 1 / Ca 2 / HC → X · Ca 3 → Đ · P → P (ốm → Ô, việc riêng → R) · Nghỉ → bỏ qua.\n'
      + 'Ô trưởng phòng đã nhập tay ký hiệu khác (CT, L, X/2…) được giữ nguyên.')) return
    setBusy('daily'); setMsg(null)
    try {
      const r = roster && !dirty ? roster : await persist(roster?.status ?? 'draft')
      const res = await guardRosterToDaily(r.id)
      setMsg({ tone: 'ok', text: `Đã ghi ${res.written} ô vào Chấm công theo ngày${res.kept ? `, giữ nguyên ${res.kept} ô đã nhập tay` : ''}. `
        + 'Vào Tiền lương → Chấm công theo ngày (phòng TCHC – Bảo vệ) → "Tổng hợp sang bảng công tháng" để ra bảng công.' })
    } catch (e) {
      setMsg({ tone: 'err', text: errMsg(e, 'Chuyển sang chấm công thất bại.') })
    } finally {
      setBusy(null)
    }
  }

  const save = async (status: 'draft' | 'published') => {
    if (status === 'published' && uncovered.length &&
      !confirm(`Còn ${uncovered.length} ngày thiếu người ở ca 1/2/3 (ngày ${uncovered.join(', ')}). Vẫn công bố?`)) return
    setBusy(status); setMsg(null)
    try {
      await persist(status)
      setMsg({ tone: 'ok', text: status === 'published'
        ? `Đã công bố lịch trực ${monthLabel(month)} — tổ bảo vệ xem được ngay.`
        : 'Đã lưu nháp lịch trực (tổ bảo vệ chưa thấy).' })
    } catch (e) {
      setMsg({ tone: 'err', text: errMsg(e, 'Lưu lịch trực thất bại.') })
    } finally {
      setBusy(null)
    }
  }

  const status = roster?.status ?? null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><CalendarClock className="h-6 w-6 text-primary" /> Lịch trực bảo vệ</h1>
          <p className="text-sm text-muted-foreground">
            Phân công ca trực cả tháng cho tổ bảo vệ. {editable ? 'Chọn ký hiệu rồi bấm vào ô để xếp.' : 'Dòng của bạn được tô nổi.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <>
              <Button variant="outline" onClick={onAuto} disabled={!!busy || loading || !order.length}>
                {busy === 'auto' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Wand2 className="mr-1.5 h-4 w-4" />} Xếp tự động
              </Button>
              <Button variant="outline" onClick={() => save('draft')} disabled={!!busy || loading}>
                {busy === 'draft' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Lưu nháp
              </Button>
              {status === 'published' ? (
                <Button variant="outline" onClick={() => save('draft')} disabled={!!busy || loading} title="Chuyển về nháp — tổ bảo vệ không thấy nữa">
                  <Undo2 className="mr-1.5 h-4 w-4" /> Huỷ công bố
                </Button>
              ) : null}
              <Button onClick={() => save('published')} disabled={!!busy || loading || !order.length}>
                {busy === 'published' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Megaphone className="mr-1.5 h-4 w-4" />}
                {status === 'published' ? 'Lưu & công bố lại' : 'Công bố'}
              </Button>
              <Button variant="outline" onClick={toAttendance} disabled={!!busy || loading || !order.length}
                title="Ghi lịch trực vào Chấm công theo ngày của tổ bảo vệ">
                {busy === 'daily' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ArrowRightLeft className="mr-1.5 h-4 w-4" />}
                Chuyển sang chấm công
              </Button>
            </>
          )}
          <Button variant="outline" onClick={() => window.print()} disabled={loading || !order.length}><Printer className="mr-1.5 h-4 w-4" /> In</Button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <Label htmlFor="gr_month">Tháng</Label>
          <Input id="gr_month" type="month" value={month} onChange={e => e.target.value && switchTo(e.target.value, mucTieu)} className="w-40" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="gr_mt">Mục tiêu</Label>
          <Select id="gr_mt" value={mucTieu} onChange={e => switchTo(month, e.target.value)} className="w-48">
            {sites.map(s => <option key={s} value={s}>{s}</option>)}
          </Select>
        </div>
        <div className="flex items-center gap-2 pb-2">
          {status === 'published' && <Badge variant="success">Đã công bố</Badge>}
          {status === 'draft' && <Badge variant="warning">Nháp</Badge>}
          {!roster && !loading && <Badge variant="outline">Chưa lập</Badge>}
          {dirty && editable && <span className="text-xs text-amber-600">Chưa lưu</span>}
        </div>
      </div>

      {msg && (
        <Alert variant={msg.tone === 'ok' ? 'success' : msg.tone === 'err' ? 'destructive' : 'default'}>
          <AlertDescription>{msg.text}</AlertDescription>
        </Alert>
      )}

      {/* Bảng ký hiệu / bút tô */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-md border bg-card p-2">
        {ROSTER_CODES.map(c => (
          <button key={c.code} type="button" disabled={!editable} onClick={() => setBrush(c.code)}
            className={cn('rounded px-2 py-1 text-xs font-semibold ring-offset-1', c.tone, editable && brush === c.code && 'ring-2 ring-primary',
              !editable && 'cursor-default')}>
            {c.code} <span className="font-normal opacity-80">{c.label}{c.time ? ` ${c.time}` : ''}</span>
          </button>
        ))}
        {editable && (
          <button type="button" onClick={() => setBrush(null)}
            className={cn('inline-flex items-center gap-1 rounded border px-2 py-1 text-xs', brush === null && 'ring-2 ring-primary')}>
            <Eraser className="h-3.5 w-3.5" /> Xoá ô
          </button>
        )}
      </div>

      {editable && uncovered.length > 0 && order.length > 0 && (
        <p className="text-sm text-red-600 dark:text-red-400">
          Thiếu người ở ca 1/2/3 các ngày: {uncovered.join(', ')} (ô đỏ ở dòng quân số cuối bảng).
        </p>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Đang tải…</p>
      ) : !editable && !roster ? (
        <Alert><AlertDescription>Chưa có lịch trực {monthLabel(month)} cho {mucTieu} — chỉ huy chưa công bố.</AlertDescription></Alert>
      ) : order.length === 0 ? (
        <Alert><AlertDescription>Tổ bảo vệ (phòng TCHC – Bảo vệ) chưa có nhân viên trong {monthLabel(month)}.</AlertDescription></Alert>
      ) : (
        <div className="max-h-[75vh] overflow-auto rounded-md border border-slate-400 dark:border-slate-500">
          <table className="w-max min-w-full border-separate border-spacing-0 text-xs">
            <thead>
              <tr>
                <th className={cn('sticky left-0 top-0 z-30 min-w-[170px] border-b-2 border-r-2 bg-muted px-2 py-1.5 text-left font-semibold', GRID, 'border-b-slate-500 border-r-slate-500')}>Họ tên</th>
                {days.map(d => (
                  <th key={d.iso} title={d.holiday ?? undefined}
                    className={cn('sticky top-0 z-20 w-9 border-b-2 border-r px-0.5 py-1 text-center font-medium', GRID, 'border-b-slate-500', weekSep(d.weekday),
                      d.holiday ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' : d.weekend ? WEEKEND_HEAD[d.weekday] : 'bg-muted',
                      d.iso === today && 'ring-2 ring-inset ring-primary')}>
                    <div>{d.day}</div>
                    <div className="text-[10px] font-normal">{weekdayLabel(d.weekday)}</div>
                  </th>
                ))}
                {['Ca 1', 'Ca 2', 'Ca 3', 'HC', 'Nghỉ', 'Phép', 'Tổng trực'].map(h => (
                  <th key={h} className={cn('sticky top-0 z-20 border-b-2 border-r bg-sky-50 px-1.5 py-1 text-center font-semibold whitespace-nowrap dark:bg-sky-950', GRID, 'border-b-slate-500')}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {order.map((id, i) => {
                const m = nameOf.get(id)
                const t = memberTotals(cells[id] as Record<string, RosterCode> | undefined)
                const mine = id === myEmp
                const zebra = mine ? 'bg-primary/10' : i % 2 ? 'bg-slate-50 dark:bg-slate-900/60' : 'bg-background'
                return (
                  <tr key={id}>
                    <td className={cn('sticky left-0 z-10 border-b border-r-2 px-2 py-1 font-medium whitespace-nowrap', GRID, 'border-r-slate-500', zebra)}>
                      <span className="mr-1.5 inline-block w-5 text-right text-[10px] font-normal text-muted-foreground">{i + 1}</span>
                      {m?.ho_ten ?? '(đã chuyển khỏi tổ)'}
                      {mine && <span className="ml-1 text-[10px] text-primary">(bạn)</span>}
                    </td>
                    {days.map(d => {
                      const code = cells[id]?.[dd(d.day)]
                      const def = rosterCode(code)
                      const lv = leaves[id]?.[dd(d.day)]
                      return (
                        <td key={d.iso} className={cn('h-8 border-b border-r p-0 text-center', GRID, weekSep(d.weekday),
                          d.holiday ? 'bg-red-50 dark:bg-red-950/40' : d.weekend ? (d.weekday === 6 ? 'bg-amber-50 dark:bg-amber-950/40' : 'bg-orange-100 dark:bg-orange-950/50') : zebra)}>
                          <button type="button" disabled={!editable} onClick={() => paint(id, d.day)}
                            title={[def ? `${def.label}${def.time ? ` (${def.time})` : ''}` : '', lv ? `Đơn đã duyệt: ${LEAVE_TYPE_LABEL[lv] ?? lv}` : '']
                              .filter(Boolean).join(' · ') || undefined}
                            className={cn('h-full w-full font-semibold disabled:cursor-default', def?.tone,
                              lv && code !== 'P' && 'outline outline-2 -outline-offset-2 outline-amber-500')}>
                            {code ?? ''}
                          </button>
                        </td>
                      )
                    })}
                    {[t['1'], t['2'], t['3'], t.HC, t.N, t.P, t.truc].map((v, k) => (
                      <td key={k} className={cn('border-b border-r bg-sky-50/70 px-1.5 text-center font-mono tabular-nums dark:bg-sky-950/40', GRID, k === 6 && 'font-bold')}>
                        {v || <span className="text-muted-foreground">·</span>}
                      </td>
                    ))}
                  </tr>
                )
              })}
              {(['1', '2', '3'] as const).map(ca => (
                <tr key={ca}>
                  <td className={cn('sticky left-0 z-10 border-b border-r-2 bg-muted px-2 py-1 text-right text-[11px] font-semibold', GRID, 'border-r-slate-500')}>
                    Quân số Ca {ca}
                  </td>
                  {days.map(d => {
                    const n = dayCoverage(cells, order, d.day)[ca]
                    return (
                      <td key={d.iso} className={cn('h-7 border-b border-r text-center font-mono text-[11px]', GRID, weekSep(d.weekday),
                        n === 0 ? 'bg-red-100 font-bold text-red-700 dark:bg-red-950 dark:text-red-300' : 'bg-muted/60')}>
                        {n}
                      </td>
                    )
                  })}
                  <td colSpan={7} className={cn('border-b border-r bg-muted/60', GRID)} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Ký hiệu: 1 = Ca 1 (06:00–14:00) · 2 = Ca 2 (14:00–22:00) · 3 = Ca 3 (22:00–06:00, trực đêm) · HC = hành chính (08:00–17:00) · N = nghỉ · P = phép.
        Xếp tự động xoay vòng Ca 1 → Ca 2 → Ca 3 → Nghỉ, mỗi người lệch nhau 1 ngày và nối tiếp chu kỳ tháng trước.
      </p>

      {order.length > 0 && createPortal(
        <RosterPrint month={month} mucTieu={mucTieu} days={days} order={order} cells={cells} nameOf={nameOf} status={status} />,
        document.body,
      )}
    </div>
  )
}

/** Bản in A4 ngang — chỉ hiện khi in. */
function RosterPrint({ month, mucTieu, days, order, cells, nameOf, status }: {
  month: string; mucTieu: string; days: MonthDay[]; order: string[]; cells: RosterCells
  nameOf: Map<string, GuardMember>; status: GuardRoster['status'] | null
}) {
  const c = 'border border-black px-0.5 py-0.5 text-center'
  return (
    <div className="roster-print-root">
      <style>{`
        .roster-print-root { display: none; }
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          body > *:not(.roster-print-root) { display: none !important; }
          .roster-print-root { display: block !important; font-family: 'Times New Roman', serif; font-size: 10pt; color: #000; }
          .roster-print-root table { border-collapse: collapse; width: 100%; }
        }
      `}</style>
      <div className="flex justify-between text-[10pt]">
        <div className="text-center"><div>TRUNG TÂM VẬN TẢI ĐỐI NGOẠI V75</div><div className="font-bold underline">PHÒNG TỔ CHỨC HÀNH CHÍNH</div></div>
        <div className="text-center"><div className="font-bold">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</div><div className="font-bold underline">Độc lập – Tự do – Hạnh phúc</div></div>
      </div>
      <h1 className="mt-3 text-center text-[14pt] font-bold">LỊCH TRỰC BẢO VỆ {monthLabel(month).toUpperCase()}</h1>
      <p className="mb-2 text-center">Mục tiêu: {mucTieu}{status === 'draft' ? ' — (BẢN NHÁP)' : ''}</p>
      <table>
        <thead>
          <tr>
            <th className={c}>TT</th>
            <th className={cn(c, 'text-left')}>Họ tên</th>
            {days.map(d => <th key={d.iso} className={c}>{d.day}<br />{weekdayLabel(d.weekday)}</th>)}
            <th className={c}>Trực</th><th className={c}>Đêm</th>
          </tr>
        </thead>
        <tbody>
          {order.map((id, i) => {
            const t = memberTotals(cells[id] as Record<string, RosterCode> | undefined)
            return (
              <tr key={id}>
                <td className={c}>{i + 1}</td>
                <td className={cn(c, 'whitespace-nowrap text-left')}>{nameOf.get(id)?.ho_ten ?? ''}</td>
                {days.map(d => <td key={d.iso} className={c}>{cells[id]?.[dd(d.day)] ?? ''}</td>)}
                <td className={c}>{t.truc}</td><td className={c}>{t.dem}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-2 text-[9pt]">Ký hiệu: 1 = Ca 1 (06–14) · 2 = Ca 2 (14–22) · 3 = Ca 3 (22–06) · HC = hành chính · N = nghỉ · P = phép.</p>
      <div className="mt-4 flex justify-between px-10 text-center">
        <div><div className="font-bold">NGƯỜI LẬP</div><div className="h-16" /></div>
        <div><div className="font-bold">TRƯỞNG PHÒNG TỔ CHỨC HÀNH CHÍNH</div><div className="h-16" /></div>
      </div>
    </div>
  )
}
