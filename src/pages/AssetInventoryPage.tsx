/**
 * Module 10 — Tài sản › Kiểm kê: 5 bước (chuẩn bị → quét hiện trường → đối soát → ký chốt → in, lưu).
 * Ghi phiếu quét ở /ts (điện thoại); trang này theo dõi, xử lý chênh lệch, ký và in biểu.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, FileDown, Printer, QrCode } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AssetForm } from '@/components/assets/AssetForm'
import { InventorySessionForm } from '@/components/assets/InventorySessionForm'
import { AssetGate, Field, Modal } from '@/components/assets/common'
import { useAuth } from '@/contexts/AuthContext'
import { brokenReport, excelReport, inventoryMinutes, printQrLabels, printReport, varianceReport } from '@/lib/assetReports'
import {
  DUTY_LABEL, INV_STATUS_LABEL, REDUCE_LABEL, RESULT_LABEL, SETTLE_LABEL, UNITS, UNIT_FULL, UNIT_LABEL, assetError, dmy, dt, fileUrl, hasRole, inUnit, invOverview, invPremark, invRows, invSettle, invSign,
  invStep, invTech, invUnsign, listAssets, listCategories, listMembers, listPeople, listSessions, startSession, useAssetAccess, variances, vnd,
  type Category, type InvMember, type InvOverview, type InvResult, type InvRow, type InvSession, type InvTotals, type Person, type Settle, type UnitCode,
} from '@/lib/assets'
import { cn } from '@/lib/utils'

const STEPS = ['Lập kế hoạch, chốt sổ', 'Quét hiện trường', 'Đối soát', 'Ký chốt', 'In và lưu trữ']
type Dlg =
  | { t: 'mark'; row: InvRow } | { t: 'tech'; row: InvRow } | { t: 'settle'; rows: InvRow[] }
  | { t: 'sign'; unit: UnitCode | null } | { t: 'unsign'; unit: UnitCode } | { t: 'cancel' } | { t: 'form'; s: InvSession | null } | { t: 'add' }

const needSettle = (r: InvRow) => !r.is_removed && !!r.result && (r.result === 'hong' || r.result === 'khong_thay' || Number(r.counted_qty) < Number(r.quantity))
/** Việc còn tồn chặn ký chốt. */
const blockers = (t: InvTotals) => [
  t.chua_kiem && `${t.chua_kiem} chưa kiểm`, t.cho_ky_thuat && `${t.cho_ky_thuat} chờ KT-DV kết luận`, t.cho_xu_ly && `${t.cho_xu_ly} chờ hướng xử lý`, t.cho_duyet && `${t.cho_duyet} phiếu ghi giảm chờ duyệt`,
].filter(Boolean) as string[]

export default function AssetInventoryPage() {
  const { profile } = useAuth()
  const access = useAssetAccess(profile?.user.id)
  const staff = !!access && (access.is_admin || access.roles.length > 0)
  const kt = hasRole(access, 'quan_tri')
  // Ký và duyệt phải có vai trò đích danh, admin hệ thống không ký thay
  const isBgd = !!access?.roles.some(r => r.role === 'bgd')
  const isHead = (u: UnitCode) => !!access?.roles.some(r => r.role === 'truong_phong' && r.unit_code === u)
  const tech = !!access && inUnit(access, 'KTDV'), khdv = !!access && inUnit(access, 'KHDV')

  const [sessions, setSessions] = useState<InvSession[]>([])
  const [sid, setSid] = useState<string | null>(null)
  const [rows, setRows] = useState<InvRow[]>([])
  const [ov, setOv] = useState<InvOverview | null>(null)
  const [members, setMembers] = useState<InvMember[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [cats, setCats] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dlg, setDlg] = useState<Dlg | null>(null)
  const [f, setF] = useState<Record<string, string>>({})
  const [unit, setUnit] = useState('')
  const [view, setView] = useState('all')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [limit, setLimit] = useState(100)
  const [repUnit, setRepUnit] = useState('')

  const s = sessions.find(x => x.id === sid) ?? null
  const loadSessions = useCallback(async (pick?: string) => {
    try {
      const l = await listSessions()
      setSessions(l); setSid(cur => pick ?? cur ?? l.find(x => x.status !== 'huy')?.id ?? null)
    } catch (e) { setErr(assetError(e)) } finally { setLoading(false) }
  }, [])
  const loadData = useCallback(async (id: string, planned: boolean) => {
    try {
      const [m, r, o] = await Promise.all([listMembers(id), planned ? [] : invRows(id), planned ? null : invOverview(id)])
      setMembers(m); setRows(r); setOv(o)
    } catch (e) { setErr(assetError(e)) }
  }, [])
  useEffect(() => {
    if (!staff) return
    void loadSessions()
    Promise.all([listPeople(), listCategories()]).then(([p, c]) => { setPeople(p); setCats(c) }).catch(e => setErr(assetError(e)))
  }, [staff, loadSessions])
  const status = s?.status
  useEffect(() => {
    if (!sid || !status) return
    setPicked(new Set())
    void loadData(sid, status === 'chuan_bi')
  }, [sid, status, loadData])

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try {
      await fn(); setDlg(null); setPicked(new Set())
      await loadSessions()
      if (s) await loadData(s.id, s.status === 'chuan_bi')
    } catch (e) { setErr(assetError(e)) } finally { setBusy(false) }
  }
  const open = (d: Dlg, init: Record<string, string> = {}) => { setErr(null); setF(init); setDlg(d) }
  const set = (k: string, v: string) => setF(p => ({ ...p, [k]: v }))

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase()
    return rows.filter(r => (!unit || r.unit_code === unit) && (!k || [r.code, r.name, r.plate_number, r.holder_name, r.location].filter(Boolean).join(' ').toLowerCase().includes(k))
      && (view === 'all' || (view === 'chua' && !r.record_id && !r.is_added && !r.is_removed) || (view === 'xuly' && needSettle(r)) || (view === 'lech' && variances(r).length > 0) || (view === 'tang' && r.is_added) || (view === 'xe' && r.is_vehicle)))
  }, [rows, unit, view, q])

  const openS = s && (s.status === 'dang_kiem_ke' || s.status === 'doi_soat')
  const step = !s ? 0 : s.status === 'chuan_bi' ? 0 : s.status === 'dang_kiem_ke' ? 1 : s.status === 'doi_soat' ? (ov?.units.some(u => u.signature) ? 3 : 2) : 4
  const signed = (u: UnitCode) => !!ov?.units.find(x => x.unit_code === u)?.signature
  const pickedRows = rows.filter(r => picked.has(r.asset_id))
  const rep = (repUnit || null) as UnitCode | null
  const photo = async (p: string) => { try { window.open(await fileUrl(p), '_blank', 'noopener') } catch (e) { setErr(assetError(e)) } }

  // In bù tem: chỉ các tài sản trong đợt, đọc lại để lấy mã QR
  const labels = async () => {
    const ids = new Set(shown.map(r => r.asset_id))
    await printQrLabels((await listAssets()).filter(a => ids.has(a.id)), 'nho')
  }

  const submit = () => {
    if (!dlg || !s) return
    if (dlg.t === 'mark') void run(() => invPremark(s.id, dlg.row.asset_id, (f.mark || null) as InvResult | null, f.note ?? ''))
    if (dlg.t === 'tech') void run(() => invTech(s.id, dlg.row.asset_id, f.ok === '1', f.note ?? ''))
    if (dlg.t === 'settle') void run(() => invSettle(s.id, dlg.rows.map(r => r.asset_id), f.settle as Settle, f))
    if (dlg.t === 'sign') void run(() => invSign(s.id, dlg.unit))
    if (dlg.t === 'unsign') void run(() => invUnsign(s.id, dlg.unit, f.note ?? ''))
    if (dlg.t === 'cancel') void run(() => invStep(s.id, 'huy', f.note))
  }

  return (
    <AssetGate access={access}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-2xl font-bold">Kiểm kê tài sản</h1>
          {sessions.length > 0 && <Select className="w-72" aria-label="Đợt kiểm kê" value={sid ?? ''} onChange={e => setSid(e.target.value)}>{sessions.map(x => <option key={x.id} value={x.id}>{x.code} – {x.name} ({INV_STATUS_LABEL[x.status]})</option>)}</Select>}
          {kt && !sessions.some(x => ['chuan_bi', 'dang_kiem_ke', 'doi_soat'].includes(x.status)) && <Button onClick={() => open({ t: 'form', s: null })}>Lập đợt kiểm kê</Button>}
        </div>
        {err && !dlg && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        {loading && <p className="text-sm text-muted-foreground">Đang tải…</p>}
        {!loading && !s && <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">Chưa có đợt kiểm kê nào.{kt ? ' Bấm Lập đợt kiểm kê để bắt đầu.' : ' Phòng TCHC-KT sẽ lập đợt khi có quyết định.'}</p>}

        {s && <>
          <ol className="flex gap-1 overflow-x-auto text-sm" aria-label="Các bước kiểm kê">{STEPS.map((l, i) => (
            <li key={l} aria-current={i === step ? 'step' : undefined} className={cn('flex min-w-max flex-1 items-center gap-2 rounded border px-3 py-2', i === step ? 'border-primary bg-primary/10 font-semibold text-primary' : i < step ? 'text-foreground' : 'text-muted-foreground')}>
              {i < step || s.status === 'da_khoa' ? <Check className="h-4 w-4" /> : <span>{i + 1}</span>}{l}</li>))}</ol>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card p-3 text-sm">
            <span><b>{s.name}</b>. Thời điểm kiểm kê {dmy(s.count_date)}, thực hiện {dmy(s.start_date)} đến {dmy(s.end_date)}{s.decision_no && `, QĐ ${s.decision_no}`}</span>
            <span className="flex-1" />
            {s.status === 'huy' && <Badge variant="destructive">Đã huỷ: {s.cancel_reason}</Badge>}
            {s.status === 'da_khoa' && <Badge variant="success">Khoá lúc {dt(s.locked_at)}</Badge>}
            {s.status === 'dang_kiem_ke' && <Link to="/ts" className="inline-flex items-center font-medium text-primary hover:underline"><QrCode className="mr-1 h-4 w-4" />Mở trang quét</Link>}
            {kt && (s.status === 'chuan_bi' || openS) && <>
              <Button size="sm" variant="outline" onClick={() => open({ t: 'form', s })}>Sửa, thành viên</Button>
              {s.status === 'chuan_bi' && <Button size="sm" disabled={busy} onClick={() => { if (window.confirm('Chốt sổ đầu kỳ và mở kiểm kê? Trong đợt sẽ tạm dừng điều chuyển phòng và đổi nguyên giá.')) void run(() => startSession(s.id)) }}>Chốt sổ, mở kiểm kê</Button>}
              {s.status === 'dang_kiem_ke' && <Button size="sm" disabled={busy || !ov || ov.total.chua_kiem > 0} onClick={() => void run(() => invStep(s.id, 'doi_soat'))}>{ov && ov.total.chua_kiem > 0 ? `Còn ${ov.total.chua_kiem} chưa kiểm` : 'Chuyển sang đối soát'}</Button>}
              {s.status === 'doi_soat' && <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => invStep(s.id, 'dang_kiem_ke'))}>Quay lại quét</Button>}
              {openS && <Button size="sm" variant="outline" onClick={() => open({ t: 'add' })}>Ghi tăng mới, thừa</Button>}
              <Button size="sm" variant="ghost" className="text-destructive" onClick={() => open({ t: 'cancel' })}>Huỷ đợt</Button>
            </>}
          </div>

          {s.status === 'chuan_bi' && <div className="rounded-lg border p-4 text-sm"><h2 className="mb-2 font-semibold">Hội đồng và Tổ kiểm kê ({members.length})</h2>
            {members.length === 0 ? <p className="text-muted-foreground">Chưa có ai. Cần ít nhất một người có tài khoản để quét.</p> : <ul className="space-y-1">{members.map(m => <li key={m.id}>{m.full_name}, {DUTY_LABEL[m.duty]}, {m.unit_code ? UNIT_LABEL[m.unit_code] : 'cả 3 phòng'}{!m.user_id && ' (chưa có tài khoản)'}</li>)}</ul>}</div>}

          {ov && s.status !== 'huy' && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {ov.units.map(({ unit_code: u, totals: t, signature: g }) => {
                const b = blockers(t)
                return (
                  <section key={u} className="flex flex-col rounded-lg border bg-card p-3 text-sm">
                    <h2 className="font-semibold">{UNIT_FULL[u]}</h2>
                    <TotalsTable t={t} />
                    {b.length > 0 && <p className="mt-2 text-amber-700 dark:text-amber-400">Còn: {b.join(', ')}</p>}
                    <div className="mt-auto pt-3">
                      {g ? <div className="text-green-700 dark:text-green-400">{g.signer_name} đã ký {dt(g.signed_at)}<div className="text-xs text-muted-foreground">IP {g.client_ip ?? 'không rõ'}</div>
                        {s.status === 'doi_soat' && (isHead(u) || isBgd) && <button type="button" className="text-xs text-destructive underline" onClick={() => open({ t: 'unsign', unit: u })}>Thu hồi chữ ký</button>}</div>
                        : s.status === 'doi_soat' && isHead(u) ? <Button className="w-full" disabled={b.length > 0} onClick={() => open({ t: 'sign', unit: u })}>Xác nhận & Ký chốt</Button>
                        : <span className="text-muted-foreground">Trưởng phòng chưa ký</span>}
                    </div>
                  </section>)
              })}
              <section className="flex flex-col rounded-lg border-2 border-primary/30 bg-card p-3 text-sm">
                <h2 className="font-semibold">Toàn Trung tâm</h2>
                <TotalsTable t={ov.total} />
                <div className="mt-auto pt-3">
                  {ov.bgd ? <div className="text-green-700 dark:text-green-400">{ov.bgd.signer_name} phê duyệt, khoá kỳ {dt(ov.bgd.signed_at)}</div>
                    : s.status === 'doi_soat' && isBgd ? <Button className="w-full" disabled={ov.units.some(u => !u.signature)} onClick={() => open({ t: 'sign', unit: null })}>Phê duyệt & Khoá kỳ</Button>
                    : <span className="text-muted-foreground">Ban Giám đốc chưa phê duyệt</span>}
                </div>
              </section>
            </div>)}

          {ov && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
              <b>In biểu</b>
              <Select className="w-44" aria-label="Phạm vi in" value={repUnit} onChange={e => setRepUnit(e.target.value)}><option value="">Toàn Trung tâm</option>{UNITS.map(u => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</Select>
              {([['Biên bản kiểm kê', () => inventoryMinutes(s, rows, members, ov, rep)], ['Tài sản hư hỏng', () => brokenReport(s, rows, rep)], ['Chênh lệch', () => varianceReport(s, rows, rep)]] as const).map(([l, mk]) => (
                <span key={l} className="inline-flex items-center rounded-md border">
                  <button type="button" className="inline-flex items-center px-3 py-1.5 hover:bg-accent" onClick={() => printReport(mk())}><Printer className="mr-1 h-4 w-4" />{l}</button>
                  <button type="button" className="inline-flex items-center border-l px-2 py-1.5 hover:bg-accent" aria-label={`${l}, xuất Excel`} onClick={() => { excelReport(mk()).catch(e => setErr(assetError(e))) }}><FileDown className="mr-1 h-4 w-4" />Excel</button>
                </span>))}
            </div>)}

          {s.status !== 'chuan_bi' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Input className="w-64" type="search" placeholder="Tìm mã, tên, biển số" aria-label="Tìm" value={q} onChange={e => setQ(e.target.value)} />
                <Select className="w-40" aria-label="Phòng" value={unit} onChange={e => setUnit(e.target.value)}><option value="">Tất cả phòng</option>{UNITS.map(u => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</Select>
                <Select className="w-52" aria-label="Nhóm" value={view} onChange={e => setView(e.target.value)}><option value="all">Tất cả ({rows.length})</option><option value="chua">Chưa kiểm</option><option value="xuly">Hỏng, thiếu</option><option value="lech">Có chênh lệch</option><option value="tang">Ghi tăng trong kỳ</option><option value="xe">Xe ô tô</option></Select>
                <span className="flex-1" />
                {openS && <Button size="sm" variant="outline" onClick={() => { labels().catch(e => setErr(assetError(e))) }}><Printer className="mr-1 h-4 w-4" />In bù tem ({shown.length})</Button>}
                {kt && s.status === 'doi_soat' && pickedRows.length > 0 && <Button size="sm" onClick={() => open({ t: 'settle', rows: pickedRows }, { settle: 'cho_quyet_dinh', reduce_kind: '' })}>Xử lý {pickedRows.length} tài sản</Button>}
              </div>
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader><TableRow><TableHead className="w-8" /><TableHead>Tài sản</TableHead><TableHead>Phòng</TableHead><TableHead className="text-right">SL sổ / thực tế</TableHead><TableHead className="text-right">Nguyên giá</TableHead><TableHead>Kết quả</TableHead><TableHead>Ghi chú, xử lý</TableHead><TableHead /></TableRow></TableHeader>
                  <TableBody>
                    {shown.length === 0 && <TableEmpty colSpan={8}>Không có tài sản ở nhóm này.</TableEmpty>}
                    {shown.slice(0, limit).map(r => {
                      const v = variances(r), lock = signed(r.unit_code)
                      return (
                        <TableRow key={r.asset_id} className={cn(r.is_removed && 'opacity-60')}>
                          <TableCell>{kt && s.status === 'doi_soat' && needSettle(r) && !lock && <input type="checkbox" aria-label={`Chọn ${r.code}`} checked={picked.has(r.asset_id)} onChange={() => setPicked(p => { const n = new Set(p); if (!n.delete(r.asset_id)) n.add(r.asset_id); return n })} />}</TableCell>
                          <TableCell><div className="font-medium">{r.code} {r.plate_number && `(${r.plate_number})`}</div><div className="text-xs text-muted-foreground">{r.name}</div></TableCell>
                          <TableCell className="whitespace-nowrap">{UNIT_LABEL[r.unit_code]}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.is_added ? 0 : Number(r.quantity)} / {r.is_added ? Number(r.quantity) : r.counted_qty === null ? '–' : Number(r.counted_qty)}</TableCell>
                          <TableCell className="text-right tabular-nums">{vnd(r.original_cost)}</TableCell>
                          <TableCell>
                            {r.is_removed ? <Badge variant="outline">Đã ghi giảm</Badge> : r.is_added ? <Badge variant="info">Ghi tăng</Badge> : r.result ? <Badge variant={r.result === 'hong' || r.result === 'khong_thay' ? 'destructive' : r.result === 'tot' ? 'success' : 'warning'}>{RESULT_LABEL[r.result]}</Badge>
                              : r.pre_mark ? <Badge variant="warning">Báo trước: {RESULT_LABEL[r.pre_mark]}</Badge> : <span className="text-muted-foreground">Chưa kiểm</span>}
                            {v.length > 0 && <div className="mt-0.5 text-xs text-destructive">{v.join(', ')}</div>}
                          </TableCell>
                          <TableCell className="max-w-xs text-xs">
                            {[r.note ?? r.pre_mark_note, r.found_location && `Thực tế ở: ${r.found_location}`, r.odometer_km !== null && `${vnd(r.odometer_km)} km`].filter(Boolean).join('. ')}
                            {r.counted_name && <div className="text-muted-foreground">{r.counted_name}, {dt(r.counted_at)}{r.via_qr ? ', quét QR' : ', nhập mã tay'}</div>}
                            {r.tech_note && <div>KT-DV: {r.tech_ok ? 'xác nhận hỏng' : 'còn dùng được'}. {r.tech_note}</div>}
                            {r.settle && <div className="font-medium">{SETTLE_LABEL[r.settle]}{r.move_status === 'cho_duyet' && ' (chờ BGĐ duyệt)'}</div>}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right">
                            {r.photo_path && <Button size="sm" variant="ghost" onClick={() => void photo(r.photo_path!)}>Ảnh</Button>}
                            {s.status === 'dang_kiem_ke' && r.is_vehicle && !r.is_added && !r.record_id && (kt || khdv || tech) && <Button size="sm" variant="outline" onClick={() => open({ t: 'mark', row: r }, { mark: r.pre_mark ?? (tech && !khdv ? 'nam_xuong' : 'cong_tac'), note: r.pre_mark_note ?? '' })}>Đánh dấu</Button>}
                            {openS && r.result === 'hong' && !r.is_removed && tech && !lock && <Button size="sm" variant="outline" onClick={() => open({ t: 'tech', row: r }, { ok: r.tech_ok === false ? '0' : '1', note: r.tech_note ?? '' })}>Kết luận KT</Button>}
                          </TableCell>
                        </TableRow>)
                    })}
                  </TableBody>
                </Table>
              </div>
              {shown.length > limit && <div className="text-center"><Button variant="outline" onClick={() => setLimit(l => l + 100)}>Xem thêm ({shown.length - limit})</Button></div>}
            </div>)}
        </>}
      </div>

      {dlg?.t === 'form' && <InventorySessionForm session={dlg.s} members={dlg.s ? members : []} people={people} onClose={() => setDlg(null)} onSaved={id => { setDlg(null); void loadSessions(id); void listMembers(id).then(setMembers) }} />}
      {dlg?.t === 'add' && s && <AssetForm asset={null} cats={cats} people={people} defaultOrigin="thua_kiem_ke" onClose={() => setDlg(null)} onSaved={() => { setDlg(null); void loadData(s.id, false) }} />}
      {dlg && dlg.t !== 'form' && dlg.t !== 'add' && s && (
        <Modal width="max-w-lg" onClose={() => setDlg(null)}
          title={{ mark: 'Đánh dấu xe trước khi kiểm', tech: 'Kết luận kỹ thuật', settle: 'Xử lý tài sản hỏng, thiếu', sign: dlg.t === 'sign' && !dlg.unit ? 'Phê duyệt & Khoá kỳ' : 'Xác nhận & Ký chốt online', unsign: 'Thu hồi chữ ký', cancel: 'Huỷ đợt kiểm kê' }[dlg.t]}
          desc={dlg.t === 'mark' || dlg.t === 'tech' ? `${dlg.row.code} ${dlg.row.name}` : dlg.t === 'settle' ? `${dlg.rows.length} tài sản` : undefined}
          footer={<><Button variant="outline" onClick={() => setDlg(null)}>Đóng</Button><Button disabled={busy} variant={dlg.t === 'cancel' || dlg.t === 'unsign' ? 'destructive' : 'default'} onClick={submit}>{dlg.t === 'sign' ? (dlg.unit ? 'Ký chốt' : 'Phê duyệt & Khoá') : dlg.t === 'cancel' ? 'Huỷ đợt' : dlg.t === 'unsign' ? 'Thu hồi' : 'Lưu'}</Button></>}>
          <div className="space-y-3 text-sm">
            {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
            {dlg.t === 'mark' && <Field label="Tình trạng"><Select value={f.mark} onChange={e => set('mark', e.target.value)}><option value="">Bỏ đánh dấu</option>{(kt || khdv) && <option value="cong_tac">Đang đi công tác xa</option>}{(kt || tech) && <option value="nam_xuong">Đang nằm xưởng</option>}</Select></Field>}
            {dlg.t === 'tech' && <Field label="Kết luận"><Select value={f.ok} onChange={e => set('ok', e.target.value)}><option value="1">Xác nhận hỏng, không sử dụng được</option><option value="0">Còn sử dụng được, giữ lại</option></Select></Field>}
            {dlg.t === 'settle' && <>
              <Field label="Hướng xử lý"><Select value={f.settle} onChange={e => set('settle', e.target.value)}>{Object.entries(SETTLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              {f.settle === 'cho_quyet_dinh' && <p className="text-muted-foreground">Tài sản vẫn trên sổ cuối kỳ, chuyển trạng thái Chờ thanh lý cho tới khi có quyết định của cấp có thẩm quyền.</p>}
              {f.settle === 'ghi_giam' && <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Hình thức"><Select value={f.reduce_kind} onChange={e => set('reduce_kind', e.target.value)}><option value="">Theo kết quả kiểm kê</option>{Object.entries(REDUCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                <Field label="Số quyết định"><Input value={f.decision_no ?? ''} onChange={e => set('decision_no', e.target.value)} /></Field></div>}
            </>}
            {dlg.t === 'sign' && ov && <>
              <p>Bạn xác nhận số liệu {dlg.unit ? UNIT_FULL[dlg.unit] : 'toàn Trung tâm'} dưới đây là đúng:</p>
              <TotalsTable t={dlg.unit ? ov.units.find(u => u.unit_code === dlg.unit)!.totals : ov.total} />
              <p className="text-muted-foreground">{dlg.unit ? 'Sau khi ký, số liệu của phòng bị khoá.' : 'Sau khi khoá, không ai sửa được số liệu kỳ này.'} Hệ thống lưu tên tài khoản, thời gian và địa chỉ IP. Đây là xác nhận nội bộ, không phải chữ ký số; biên bản lưu trữ vẫn in ra ký tay.</p>
            </>}
            {dlg.t === 'unsign' && <p>{UNIT_FULL[dlg.unit]} sẽ phải ký lại sau khi sửa số liệu.</p>}
            {dlg.t !== 'sign' && !(dlg.t === 'mark' && !f.mark) && <Field required label={dlg.t === 'mark' ? 'Số lệnh, nơi công tác hoặc nội dung sửa chữa' : dlg.t === 'tech' ? 'Nội dung kết luận' : dlg.t === 'settle' ? 'Căn cứ xử lý' : 'Lý do'}><Textarea rows={3} value={f.note ?? ''} onChange={e => set('note', e.target.value)} /></Field>}
          </div>
        </Modal>)}
    </AssetGate>
  )
}

function TotalsTable({ t }: { t: InvTotals }) {
  return (
    <><table className="mt-2 w-full tabular-nums"><tbody>
      {([['Đầu kỳ', t.dau_ky_n, t.dau_ky_ng], ['+ Ghi tăng', t.tang_n, t.tang_ng], ['− Ghi giảm', t.giam_n, t.giam_ng]] as const).map(([l, n, g]) => <tr key={l}><td className="whitespace-nowrap">{l}</td><td className="text-right">{n}</td><td className="text-right">{vnd(g)}</td></tr>)}
      <tr className="border-t font-semibold"><td>= Cuối kỳ</td><td className="text-right">{t.cuoi_ky_n}</td><td className="text-right">{vnd(t.cuoi_ky_ng)}</td></tr>
    </tbody></table>
    <p className="mt-1 text-xs text-muted-foreground">Đã kiểm {t.da_kiem}/{t.dau_ky_n}. Hỏng {t.hong}, thiếu {t.thieu}, thừa {t.thua}, sai vị trí {t.sai_vi_tri}</p></>
  )
}
