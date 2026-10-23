/**
 * /guard-shift — Sổ giao ca bảo vệ (v0.40, migration 038).
 *  Phần I   thông tin ca: ngày, ca (1/2/3), mục tiêu, ca trưởng giao / nhận
 *  Phần II  bảng kiểm trang thiết bị: Đủ / Hỏng / Thiếu + ghi chú
 *  Phần III tình hình trong ca: ANTT & sự cố, khách & xe ra vào, vật tư, tồn đọng
 *  Phần IV  ý kiến chỉ đạo + ký xác nhận 3 bên (giao → nhận → chỉ huy duyệt)
 * Lưu vào DB (mỗi ngày + ca + mục tiêu 1 tờ), xuất TXT/JSON, in khổ A4.
 * Ký giao + nhận xong → khoá nội dung; chỉ huy duyệt → khoá hẳn (trigger DB).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  CheckCircle2, ClipboardList, Download, FileJson, Loader2, PenLine, Plus, Printer, Save, ShieldCheck, Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/contexts/AuthContext'
import {
  getGuardRoster, getGuardShift, getPrevGuardShift, isGuardCommander, listAttendanceSites, listGuardMembers,
  listGuardShifts, saveGuardShift, signGuardShift, type GuardShiftDraft,
} from '@/lib/api'
import { dd } from '@/lib/guardRoster'
import {
  DEFAULT_EQUIPMENT, EQUIP_STATUS, SHIFTS, currentShift, guardShiftToText, guardStage, shiftLabel, type GuardStage,
} from '@/lib/guardShift'
import type { GuardEquipment, GuardShiftLog } from '@/lib/types'
import { cn } from '@/lib/utils'

interface FormState {
  giao_ten: string
  nhan_ten: string
  equipment: GuardEquipment[]
  an_ninh: string
  khach_ra_vao: string
  vat_tu: string
  ton_dong: string
  chi_dao: string
}

type Party = 'giao' | 'nhan' | 'duyet'

const PARTY_LABEL: Record<Party, string> = { giao: 'Người giao ca', nhan: 'Người nhận ca', duyet: 'Chỉ huy duyệt' }

const STAGE_BADGE: Record<GuardStage, { label: string; variant: 'warning' | 'info' | 'success' }> = {
  draft:    { label: 'Đang ghi',     variant: 'warning' },
  handed:   { label: 'Đã giao nhận', variant: 'info' },
  approved: { label: 'Đã duyệt',     variant: 'success' },
}

const PART3: { key: keyof Pick<FormState, 'an_ninh' | 'khach_ra_vao' | 'vat_tu' | 'ton_dong'>; label: string; hint: string }[] = [
  { key: 'an_ninh', label: 'An ninh trật tự, sự cố & hướng xử lý', hint: 'Giờ — sự việc — người liên quan — đã xử lý thế nào / báo ai' },
  { key: 'khach_ra_vao', label: 'Khách, phương tiện ra vào', hint: 'Khách đến làm việc, xe ngoài vào/ra, hàng hoá mang ra khỏi cơ quan…' },
  { key: 'vat_tu', label: 'Vật tư, tài sản', hint: 'Tài sản nhận gửi, vật tư cấp phát, hư hỏng phát hiện trong ca…' },
  { key: 'ton_dong', label: 'Công việc tồn đọng chuyển ca', hint: 'Việc gì — ai theo dõi — thời hạn' },
]

const errMsg = (e: unknown, f: string) => (e as { message?: string })?.message ?? f
const fmtTime = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
  : '')
const dmy = (iso: string) => iso.split('-').reverse().join('/')

function blankForm(giaoTen: string, prev: GuardShiftLog | null): FormState {
  // Ca mới kế thừa danh sách thiết bị ca trước (đặt lại trạng thái để kiểm lại); người nhận ca trước = người giao ca này
  const equipment = prev?.equipment?.length
    ? prev.equipment.map(e => ({ item: e.item, qty: e.qty, status: 'du' as const, note: '' }))
    : DEFAULT_EQUIPMENT.map(e => ({ ...e }))
  return {
    giao_ten: prev?.nhan_ten || giaoTen, nhan_ten: '', equipment,
    an_ninh: '', khach_ra_vao: '', vat_tu: '', ton_dong: '', chi_dao: '',
  }
}

function formOf(l: GuardShiftLog): FormState {
  return {
    giao_ten: l.giao_ten ?? '', nhan_ten: l.nhan_ten ?? '', equipment: l.equipment ?? [],
    an_ninh: l.an_ninh ?? '', khach_ra_vao: l.khach_ra_vao ?? '', vat_tu: l.vat_tu ?? '',
    ton_dong: l.ton_dong ?? '', chi_dao: l.chi_dao ?? '',
  }
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function GuardShiftPage() {
  const { profile } = useAuth()
  const myName = profile?.employee?.ho_ten ?? ''
  const init = useMemo(() => currentShift(), [])

  const [now, setNow] = useState(() => new Date())
  const [ngay, setNgay] = useState(init.ngay)
  const [ca, setCa] = useState<1 | 2 | 3>(init.ca)
  const [sites, setSites] = useState<string[]>([])
  const [mucTieu, setMucTieu] = useState('')
  const [log, setLog] = useState<GuardShiftLog | null>(null)
  const [prev, setPrev] = useState<GuardShiftLog | null>(null)
  const [form, setForm] = useState<FormState>(() => blankForm(myName, null))
  const [dirty, setDirty] = useState(false)
  const [signNames, setSignNames] = useState<Record<Party, string>>({ giao: '', nhan: '', duyet: '' })
  const [history, setHistory] = useState<GuardShiftLog[]>([])
  const [isCmd, setIsCmd] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null)
  // Theo Lịch trực bảo vệ (v0.41): ai trực ca này, ai trực ca nhận kế tiếp
  const [onDuty, setOnDuty] = useState<{ cur: string[]; next: string[] } | null>(null)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  const loadHistory = useCallback(async () => {
    try { setHistory(await listGuardShifts(30)) } catch { /* giữ danh sách cũ */ }
  }, [])

  useEffect(() => {
    (async () => {
      let names: string[] = []
      try { names = (await listAttendanceSites()).filter(s => s.is_active).map(s => s.name) } catch { /* dùng mặc định */ }
      if (!names.length) names = ['Trụ sở 1']
      setSites(names); setMucTieu(m => m || names[0])
      setIsCmd(await isGuardCommander())
      void loadHistory()
    })()
  }, [loadHistory])

  // Mở tờ giao ca theo ngày + ca + mục tiêu (chưa có → tờ mới kế thừa ca trước)
  useEffect(() => {
    if (!mucTieu) return
    let alive = true
    setLoading(true); setMsg(null)
    ;(async () => {
      try {
        const [cur, pv] = await Promise.all([getGuardShift(ngay, ca, mucTieu), getPrevGuardShift(ngay, ca, mucTieu)])
        if (!alive) return
        setLog(cur); setPrev(pv)
        const f = cur ? formOf(cur) : blankForm(myName, pv)
        setForm(f)
        setSignNames({
          giao: cur?.sign_giao_ten ?? f.giao_ten,
          nhan: cur?.sign_nhan_ten ?? f.nhan_ten,
          duyet: cur?.sign_duyet_ten ?? myName,
        })
        setDirty(false)
      } catch (e) {
        if (alive) setMsg({ tone: 'err', text: errMsg(e, 'Không tải được sổ giao ca.') })
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [ngay, ca, mucTieu, myName])

  useEffect(() => {
    if (!mucTieu) return
    let alive = true
    ;(async () => {
      try {
        const nextDay = ca === 3 ? new Date(Date.parse(`${ngay}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) : ngay
        const nextCa = ca === 3 ? 1 : ca + 1
        const m1 = ngay.slice(0, 7), m2 = nextDay.slice(0, 7)
        const [r1, r2, mem] = await Promise.all([
          getGuardRoster(m1, mucTieu),
          m2 === m1 ? Promise.resolve(null) : getGuardRoster(m2, mucTieu),
          listGuardMembers(m1),
        ])
        const names = new Map(mem.map(x => [x.id, x.ho_ten]))
        const pick = (cells: Record<string, Record<string, string>> | undefined, day: string, c: number) =>
          Object.entries(cells ?? {}).filter(([, row]) => row[dd(Number(day.slice(8)))] === String(c)).map(([id]) => names.get(id) ?? '?')
        if (!alive) return
        setOnDuty(r1 || r2 ? { cur: pick(r1?.cells, ngay, ca), next: pick((m2 === m1 ? r1 : r2)?.cells, nextDay, nextCa) } : null)
      } catch {
        if (alive) setOnDuty(null)
      }
    })()
    return () => { alive = false }
  }, [ngay, ca, mucTieu])

  const stage: GuardStage = log ? guardStage(log) : 'draft'
  const locked = stage !== 'draft'
  const chiDaoEditable = isCmd && stage !== 'approved'

  const confirmLeave = () => !dirty || confirm('Tờ giao ca đang có thay đổi chưa lưu. Bỏ thay đổi?')
  const openShift = (d: string, c: 1 | 2 | 3, m: string) => {
    if (!confirmLeave()) return
    setNgay(d); setCa(c); setMucTieu(m)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const patch = (p: Partial<FormState>) => { setForm(f => ({ ...f, ...p })); setDirty(true) }
  const patchEquip = (i: number, p: Partial<GuardEquipment>) =>
    patch({ equipment: form.equipment.map((e, j) => (j === i ? { ...e, ...p } : e)) })

  const draft = (): GuardShiftDraft => ({
    ngay, ca, muc_tieu: mucTieu,
    giao_ten: form.giao_ten.trim() || null,
    nhan_ten: form.nhan_ten.trim() || null,
    equipment: form.equipment.filter(e => e.item.trim()).map(e => ({ ...e, item: e.item.trim(), note: e.note.trim() })),
    an_ninh: form.an_ninh.trim() || null,
    khach_ra_vao: form.khach_ra_vao.trim() || null,
    vat_tu: form.vat_tu.trim() || null,
    ton_dong: form.ton_dong.trim() || null,
    chi_dao: form.chi_dao.trim() || null,
  })

  const persist = async (): Promise<GuardShiftLog> => {
    if (log && !dirty) return log
    const r = await saveGuardShift(log?.id ?? null, draft())
    setLog(r); setDirty(false)
    return r
  }

  const onSave = async () => {
    setBusy('save'); setMsg(null)
    try {
      await persist()
      setMsg({ tone: 'ok', text: 'Đã lưu dữ liệu giao ca thành công!' })
      void loadHistory()
    } catch (e) {
      setMsg({ tone: 'err', text: errMsg(e, 'Lưu thất bại.') })
    } finally {
      setBusy(null)
    }
  }

  const onSign = async (party: Party) => {
    const name = signNames[party].trim()
    if (!name) { setMsg({ tone: 'err', text: `Nhập họ tên ${PARTY_LABEL[party].toLowerCase()} trước khi ký.` }); return }
    if (!confirm(`${PARTY_LABEL[party]}: ký xác nhận với tên "${name}"?${party !== 'duyet' && (log?.sign_giao_at || party === 'nhan') ? '\nSau khi hai bên ký, nội dung ca sẽ bị khoá.' : ''}`)) return
    setBusy(party); setMsg(null)
    try {
      const saved = await persist()
      const r = await signGuardShift(saved.id, party, name)
      setLog(r)
      setMsg({ tone: 'ok', text: `${PARTY_LABEL[party]} đã ký xác nhận lúc ${fmtTime(r[`sign_${party}_at`])}.` })
      void loadHistory()
    } catch (e) {
      setMsg({ tone: 'err', text: errMsg(e, 'Ký xác nhận thất bại.') })
    } finally {
      setBusy(null)
    }
  }

  const exportData = () => ({
    ...draft(),
    sign_giao_ten: log?.sign_giao_ten ?? null, sign_giao_at: log?.sign_giao_at ?? null,
    sign_nhan_ten: log?.sign_nhan_ten ?? null, sign_nhan_at: log?.sign_nhan_at ?? null,
    sign_duyet_ten: log?.sign_duyet_ten ?? null, sign_duyet_at: log?.sign_duyet_at ?? null,
  })
  const fileBase = `so-giao-ca_${ngay}_ca${ca}`
  const exportTxt = () => download(`${fileBase}.txt`, guardShiftToText(exportData()), 'text/plain;charset=utf-8')
  const exportJson = () => download(`${fileBase}.json`, JSON.stringify(exportData(), null, 2), 'application/json')

  const clock = now.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })

  const sectionTitle = (n: string, t: string) => (
    <CardTitle className="flex items-center gap-2 text-base">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{n}</span>
      {t}
    </CardTitle>
  )

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border bg-card p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10">
            <ShieldCheck className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-wide sm:text-2xl">SỔ GIAO CA BẢO VỆ</h1>
            <p className="text-sm capitalize text-muted-foreground tabular-nums">{clock}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onSave} disabled={!!busy || loading || (locked && !chiDaoEditable)}>
            {busy === 'save' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
            Lưu ca trực
          </Button>
          <Button variant="outline" onClick={exportTxt} disabled={loading}><Download className="mr-1.5 h-4 w-4" /> Xuất TXT</Button>
          <Button variant="outline" onClick={exportJson} disabled={loading}><FileJson className="mr-1.5 h-4 w-4" /> JSON</Button>
          <Button variant="outline" onClick={() => window.print()} disabled={loading}><Printer className="mr-1.5 h-4 w-4" /> In sổ</Button>
        </div>
      </div>

      {msg && (
        <Alert variant={msg.tone === 'ok' ? 'success' : 'destructive'}>
          {msg.tone === 'ok' && <CheckCircle2 className="h-4 w-4" />}
          <AlertDescription>{msg.text}</AlertDescription>
        </Alert>
      )}

      {/* Phần I */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-3">
          {sectionTitle('I', 'Thông tin ca trực')}
          <div className="flex items-center gap-2">
            {dirty && <span className="text-xs text-amber-600">Chưa lưu</span>}
            {log ? <Badge variant={STAGE_BADGE[stage].variant}>{STAGE_BADGE[stage].label}</Badge> : <Badge variant="outline">Tờ mới</Badge>}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="gs_ngay">Ngày</Label>
              <Input id="gs_ngay" type="date" value={ngay} onChange={e => e.target.value && openShift(e.target.value, ca, mucTieu)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gs_ca">Ca trực</Label>
              <Select id="gs_ca" value={ca} onChange={e => openShift(ngay, Number(e.target.value) as 1 | 2 | 3, mucTieu)}>
                {SHIFTS.map(s => <option key={s.ca} value={s.ca}>{s.label} ({s.time})</option>)}
              </Select>
            </div>
            <div className="col-span-2 space-y-1.5">
              <Label htmlFor="gs_mt">Mục tiêu bảo vệ</Label>
              <Select id="gs_mt" value={mucTieu} onChange={e => openShift(ngay, ca, e.target.value)}>
                {sites.map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="gs_giao">Ca trưởng bàn giao</Label>
              <Input id="gs_giao" value={form.giao_ten} disabled={locked} placeholder="Họ tên"
                onChange={e => { patch({ giao_ten: e.target.value }); if (!log?.sign_giao_at) setSignNames(s => ({ ...s, giao: e.target.value })) }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="gs_nhan">Ca trưởng nhận ca</Label>
              <Input id="gs_nhan" value={form.nhan_ten} disabled={locked} placeholder="Họ tên"
                onChange={e => { patch({ nhan_ten: e.target.value }); if (!log?.sign_nhan_at) setSignNames(s => ({ ...s, nhan: e.target.value })) }} />
            </div>
          </div>
          {onDuty && (
            <p className="text-sm text-muted-foreground">
              Theo lịch trực: ca này <b className="text-foreground">{onDuty.cur.join(', ') || '—'}</b>
              {' · '}ca nhận kế tiếp <b className="text-foreground">{onDuty.next.join(', ') || '—'}</b>
            </p>
          )}
          {prev?.ton_dong && !log && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
              <div className="font-medium text-amber-900 dark:text-amber-200">
                Tồn đọng từ ca trước ({dmy(prev.ngay)} · {shiftLabel(prev.ca)}):
              </div>
              <p className="mt-1 whitespace-pre-wrap">{prev.ton_dong}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Phần II */}
      <Card>
        <CardHeader className="pb-3">{sectionTitle('II', 'Trang thiết bị & công cụ hỗ trợ')}</CardHeader>
        <CardContent className="space-y-2">
          <div className="hidden grid-cols-[2rem_1fr_4.5rem_13rem_1fr_2.25rem] gap-2 border-b pb-2 text-xs font-semibold uppercase text-muted-foreground md:grid">
            <span>TT</span><span>Hạng mục</span><span>SL</span><span>Tình trạng</span><span>Ghi chú</span><span />
          </div>
          {form.equipment.map((e, i) => (
            <div key={i} className="grid grid-cols-[2rem_1fr_4.5rem] items-center gap-2 rounded-md border p-2 md:grid-cols-[2rem_1fr_4.5rem_13rem_1fr_2.25rem] md:rounded-none md:border-0 md:border-b md:p-0 md:pb-2">
              <span className="text-center text-sm text-muted-foreground">{i + 1}</span>
              <Input value={e.item} disabled={locked} onChange={ev => patchEquip(i, { item: ev.target.value })} aria-label="Hạng mục" />
              <Input type="number" min={0} value={e.qty ?? ''} disabled={locked} aria-label="Số lượng"
                onChange={ev => patchEquip(i, { qty: ev.target.value === '' ? null : Number(ev.target.value) })} />
              <div className="col-span-3 flex gap-1 md:col-span-1">
                {(Object.keys(EQUIP_STATUS) as GuardEquipment['status'][]).map(st => (
                  <button key={st} type="button" disabled={locked} onClick={() => patchEquip(i, { status: st })}
                    className={cn('flex-1 rounded-md border px-2 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed',
                      e.status === st ? EQUIP_STATUS[st].tone : 'border-input bg-background text-muted-foreground hover:bg-accent')}>
                    {EQUIP_STATUS[st].label}
                  </button>
                ))}
              </div>
              <Input className="col-span-3 md:col-span-1" value={e.note} disabled={locked} placeholder="Ghi chú"
                onChange={ev => patchEquip(i, { note: ev.target.value })} aria-label="Ghi chú" />
              <Button type="button" size="icon" variant="ghost" className="hidden h-9 w-9 md:inline-flex" disabled={locked} title="Bỏ dòng"
                onClick={() => patch({ equipment: form.equipment.filter((_, j) => j !== i) })}>
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </Button>
            </div>
          ))}
          {!locked && (
            <Button type="button" variant="outline" size="sm"
              onClick={() => patch({ equipment: [...form.equipment, { item: '', qty: 1, status: 'du', note: '' }] })}>
              <Plus className="mr-1.5 h-4 w-4" /> Thêm hạng mục
            </Button>
          )}
        </CardContent>
      </Card>

      {/* Phần III */}
      <Card>
        <CardHeader className="pb-3">{sectionTitle('III', 'Tình hình thực tế trong ca')}</CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {PART3.map(p => (
            <div key={p.key} className="space-y-1.5">
              <Label htmlFor={`gs_${p.key}`}>{p.label}</Label>
              <Textarea id={`gs_${p.key}`} rows={5} value={form[p.key]} disabled={locked} placeholder={p.hint}
                onChange={e => patch({ [p.key]: e.target.value } as Partial<FormState>)} />
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Phần IV */}
      <Card>
        <CardHeader className="pb-3">{sectionTitle('IV', 'Chỉ đạo & ký xác nhận')}</CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="gs_chidao">Ý kiến chỉ đạo của chỉ huy</Label>
            <Textarea id="gs_chidao" rows={3} value={form.chi_dao} disabled={!chiDaoEditable}
              placeholder={isCmd ? 'Ghi ý kiến chỉ đạo (nếu có)' : 'Chỉ huy (trưởng phòng TCHC) ghi'}
              onChange={e => patch({ chi_dao: e.target.value })} />
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {(['giao', 'nhan', 'duyet'] as Party[]).map(party => {
              const ten = log?.[`sign_${party}_ten`]
              const at = log?.[`sign_${party}_at`]
              const waiting = party === 'nhan' ? !log?.sign_giao_at
                : party === 'duyet' ? !(log?.sign_giao_at && log?.sign_nhan_at) : false
              const canSign = !at && !waiting && (party !== 'duyet' || isCmd) && stage !== 'approved'
              return (
                <div key={party} className={cn('flex flex-col gap-2 rounded-lg border p-3',
                  at ? 'border-green-300 bg-green-50 dark:border-green-800 dark:bg-green-950/30' : 'bg-muted/30')}>
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{PARTY_LABEL[party]}</div>
                  {at ? (
                    <div className="flex flex-1 flex-col justify-center gap-0.5">
                      <div className="flex items-center gap-1.5 font-semibold text-green-800 dark:text-green-300">
                        <CheckCircle2 className="h-4 w-4" /> {ten}
                      </div>
                      <div className="text-xs text-muted-foreground">Đã ký lúc {fmtTime(at)}</div>
                    </div>
                  ) : (
                    <>
                      <Input value={signNames[party]} placeholder="Họ tên người ký" disabled={!canSign}
                        onChange={e => setSignNames(s => ({ ...s, [party]: e.target.value }))} />
                      <Button size="sm" onClick={() => onSign(party)} disabled={!canSign || !!busy}>
                        {busy === party ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <PenLine className="mr-1.5 h-4 w-4" />}
                        Ký xác nhận
                      </Button>
                      {waiting && <p className="text-xs text-muted-foreground">{party === 'nhan' ? 'Chờ người giao ký trước.' : 'Chờ đủ chữ ký giao – nhận.'}</p>}
                      {!waiting && party === 'duyet' && !isCmd && <p className="text-xs text-muted-foreground">Chỉ huy (trưởng phòng TCHC) ký duyệt.</p>}
                    </>
                  )}
                </div>
              )
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Ký ghi nhận giờ máy chủ và tài khoản đăng nhập. Người nhận ký bằng tài khoản của mình. Hai bên ký xong, nội dung ca bị khoá; chỉ huy duyệt xong, tờ giao ca khoá hẳn.
          </p>
        </CardContent>
      </Card>

      {/* Lịch sử */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base"><ClipboardList className="h-4 w-4 text-primary" /> Các ca gần đây</CardTitle>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có tờ giao ca nào.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                    <th className="py-2 pr-2 font-semibold">Ngày</th>
                    <th className="py-2 pr-2 font-semibold">Ca</th>
                    <th className="py-2 pr-2 font-semibold">Mục tiêu</th>
                    <th className="py-2 pr-2 font-semibold">Giao → Nhận</th>
                    <th className="py-2 font-semibold">Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map(h => {
                    const st = guardStage(h)
                    const active = h.ngay === ngay && h.ca === ca && h.muc_tieu === mucTieu
                    return (
                      <tr key={h.id} onClick={() => openShift(h.ngay, h.ca, h.muc_tieu)}
                        className={cn('cursor-pointer border-b hover:bg-accent/60', active && 'bg-primary/5 font-medium')}>
                        <td className="py-2 pr-2 tabular-nums">{dmy(h.ngay)}</td>
                        <td className="py-2 pr-2">Ca {h.ca}</td>
                        <td className="py-2 pr-2">{h.muc_tieu}</td>
                        <td className="py-2 pr-2">{h.giao_ten || '—'} → {h.nhan_ten || '—'}</td>
                        <td className="py-2"><Badge variant={STAGE_BADGE[st].variant}>{STAGE_BADGE[st].label}</Badge></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {createPortal(<PrintSheet ngay={ngay} ca={ca} mucTieu={mucTieu} form={form} log={log} />, document.body)}
    </div>
  )
}

/** Bản in A4 — chỉ hiện khi in (gắn thẳng vào <body>, ẩn toàn bộ app). */
function PrintSheet({ ngay, ca, mucTieu, form, log }: {
  ngay: string; ca: number; mucTieu: string; form: FormState; log: GuardShiftLog | null
}) {
  const cell = 'border border-black px-2 py-1 align-top'
  const signBox = (title: string, ten: string | null | undefined, at: string | null | undefined) => (
    <td className={cn(cell, 'w-1/3 text-center')}>
      <div className="font-bold">{title}</div>
      <div className="h-14" />
      <div className="font-semibold">{ten || '……………………'}</div>
      <div className="text-[11pt]">{at ? `Ký lúc ${fmtTime(at)}` : ''}</div>
    </td>
  )
  return (
    <div className="guard-print-root">
      <style>{`
        .guard-print-root { display: none; }
        @media print {
          @page { size: A4 portrait; margin: 12mm 14mm; }
          body > *:not(.guard-print-root) { display: none !important; }
          .guard-print-root { display: block !important; font-family: 'Times New Roman', serif; font-size: 12.5pt; color: #000; }
          .guard-print-root table { border-collapse: collapse; width: 100%; }
          .guard-print-root tr { break-inside: avoid; }
          .guard-print-root h2 { font-size: 13pt; font-weight: bold; margin: 10px 0 4px; }
        }
      `}</style>
      <div className="flex justify-between text-[11pt]">
        <div className="text-center"><div>TRUNG TÂM VẬN TẢI ĐỐI NGOẠI V75</div><div className="font-bold underline">PHÒNG TỔ CHỨC HÀNH CHÍNH</div></div>
        <div className="text-center"><div className="font-bold">CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM</div><div className="font-bold underline">Độc lập – Tự do – Hạnh phúc</div></div>
      </div>
      <h1 className="mt-4 text-center text-[16pt] font-bold">SỔ GIAO CA BẢO VỆ</h1>
      <p className="mb-2 text-center">Ngày {dmy(ngay)} — {shiftLabel(ca)} — Mục tiêu: {mucTieu}</p>

      <h2>I. THÔNG TIN CA TRỰC</h2>
      <table><tbody><tr>
        <td className={cell}>Ca trưởng bàn giao: <b>{form.giao_ten}</b></td>
        <td className={cell}>Ca trưởng nhận ca: <b>{form.nhan_ten}</b></td>
      </tr></tbody></table>

      <h2>II. TRANG THIẾT BỊ &amp; CÔNG CỤ HỖ TRỢ</h2>
      <table>
        <thead><tr>
          <th className={cn(cell, 'w-8')}>TT</th><th className={cell}>Hạng mục</th><th className={cn(cell, 'w-12')}>SL</th>
          <th className={cn(cell, 'w-16')}>Đủ</th><th className={cn(cell, 'w-16')}>Hỏng</th><th className={cn(cell, 'w-16')}>Thiếu</th><th className={cell}>Ghi chú</th>
        </tr></thead>
        <tbody>
          {form.equipment.filter(e => e.item.trim()).map((e, i) => (
            <tr key={i}>
              <td className={cn(cell, 'text-center')}>{i + 1}</td><td className={cell}>{e.item}</td>
              <td className={cn(cell, 'text-center')}>{e.qty ?? ''}</td>
              {(['du', 'hong', 'thieu'] as const).map(st => <td key={st} className={cn(cell, 'text-center')}>{e.status === st ? '✔' : ''}</td>)}
              <td className={cell}>{e.note}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>III. TÌNH HÌNH THỰC TẾ TRONG CA</h2>
      <table><tbody>
        {PART3.map(p => (
          <tr key={p.key}>
            <td className={cn(cell, 'w-1/4 font-semibold')}>{p.label}</td>
            <td className={cn(cell, 'whitespace-pre-wrap')}>{form[p.key] || ' '}</td>
          </tr>
        ))}
      </tbody></table>

      <h2>IV. Ý KIẾN CHỈ ĐẠO &amp; XÁC NHẬN</h2>
      <table><tbody>
        <tr><td className={cn(cell, 'whitespace-pre-wrap')} colSpan={3}><b>Ý kiến chỉ đạo:</b> {form.chi_dao}</td></tr>
        <tr>
          {signBox('NGƯỜI GIAO CA', log?.sign_giao_ten ?? form.giao_ten, log?.sign_giao_at)}
          {signBox('NGƯỜI NHẬN CA', log?.sign_nhan_ten ?? form.nhan_ten, log?.sign_nhan_at)}
          {signBox('CHỈ HUY DUYỆT', log?.sign_duyet_ten, log?.sign_duyet_at)}
        </tr>
      </tbody></table>
    </div>
  )
}
