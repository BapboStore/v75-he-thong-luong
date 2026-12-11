/** Module 10 — xem tài sản: hồ sơ, biến động, sửa chữa, file đính kèm và các thao tác theo quyền. */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { FileUp, Printer, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Field, Modal, StatusBadge, Tabs } from '@/components/assets/common'
import { printQrLabels } from '@/lib/assetReports'
import {
  DEP_LABEL, FILE_LABEL, FUNDING_LABEL, KIND_LABEL, MOVE_LABEL, MOVE_STATUS_LABEL, ORIGIN_LABEL, REDUCE_LABEL, SERVICE_LABEL, SERVICE_STATUS_LABEL, STATUS_LABEL, UNITS, UNIT_FULL, UNIT_LABEL,
  assetError, deleteAsset, dmy, dt, fileUrl, hasRole, inUnit, isoToday, listFiles, listMovements, listService, num, numText, removeAssetFile, requestMove, saveService, setAssetStatus, updateVehicle,
  uploadAssetFile, vnd, type Asset, type AssetAccess, type AssetFile, type AssetStatus, type Movement, type MoveType, type Person, type ServiceLog,
} from '@/lib/assets'

type Tab = 'info' | 'moves' | 'service' | 'files'
type Action = MoveType | 'trang_thai' | 'xe' | 'service'

const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <div className="flex justify-between gap-4 border-b py-1.5 text-sm last:border-0"><dt className="text-muted-foreground">{k}</dt><dd className="text-right">{v || '–'}</dd></div>
)

export function AssetDetail({ asset: a, access, people, onClose, onChanged, onEdit }: {
  asset: Asset; access: AssetAccess; people: Person[]; onClose: () => void; onChanged: () => void; onEdit: () => void
}) {
  const [tab, setTab] = useState<Tab>('info')
  const [moves, setMoves] = useState<Movement[]>([])
  const [logs, setLogs] = useState<ServiceLog[]>([])
  const [files, setFiles] = useState<AssetFile[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [action, setAction] = useState<Action | null>(null)
  const [f, setF] = useState<Record<string, string>>({})
  const [logId, setLogId] = useState<string | null>(null)
  const [docType, setDocType] = useState('hoa_don')

  const kt = hasRole(access, 'quan_tri')
  const head = hasRole(access, 'truong_phong', a.unit_code)
  const mine = inUnit(access, a.unit_code)
  const tech = inUnit(access, 'KTDV')
  const live = a.status !== 'da_giam'

  const load = useCallback(async () => {
    try {
      const [m, l, x] = await Promise.all([listMovements(a.id), listService(a.id), listFiles(a.id)])
      setMoves(m); setLogs(l); setFiles(x)
    } catch (e) { setErr(assetError(e)) }
  }, [a.id])
  useEffect(() => { void load() }, [load])

  const set = (k: string, v: string) => setF(p => ({ ...p, [k]: v }))
  const open = (x: Action, init: Record<string, string> = {}) => { setErr(null); setF(init); setAction(x) }
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await fn(); setAction(null); setLogId(null); await load(); onChanged() }
    catch (e) { setErr(assetError(e)) }
    finally { setBusy(false) }
  }
  const submit = () => run(async () => {
    if (action === 'trang_thai') return setAssetStatus(a.id, f.status as AssetStatus, f.note ?? '')
    if (action === 'xe') return updateVehicle(a.id, { ...f, odometer_km: num(f.odometer_km ?? '') })
    if (action === 'service') return saveService(logId, a.id, { ...f, cost: num(f.cost ?? ''), odometer_km: num(f.odometer_km ?? '') })
    return requestMove(a.id, action!, { ...f, new_cost: num(f.new_cost ?? ''), extend_life: f.extend_life === '1' })
  })
  const openFile = async (x: AssetFile) => {
    try { window.open(await fileUrl(x.storage_path), '_blank', 'noopener') } catch (e) { setErr(assetError(e)) }
  }
  const unitPeople = people.filter(p => p.unit_code === (action === 'dieu_chuyen' ? f.to_unit : a.unit_code))

  return (
    <Modal title={a.name} desc={`${a.code}. ${a.category_name}`} onClose={onClose}>
      {err && <Alert variant="destructive" className="mb-3"><AlertDescription>{err}</AlertDescription></Alert>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <StatusBadge s={a.status} />
        {a.status_note && <span className="text-sm text-muted-foreground">{a.status_note}</span>}
        <span className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => void printQrLabels([a], 'nho')}><Printer className="mr-1 h-4 w-4" />In tem QR</Button>
        {kt && live && <Button size="sm" variant="outline" onClick={onEdit}>Sửa hồ sơ</Button>}
      </div>
      {live && !action && (
        <div className="mb-3 flex flex-wrap gap-2">
          {(kt || mine) && <Button size="sm" variant="secondary" onClick={() => open('ban_giao', { to_holder: a.holder_employee_id ?? '' })}>Bàn giao</Button>}
          {(kt || head) && <Button size="sm" variant="secondary" onClick={() => open('dieu_chuyen', { to_unit: '', effective_date: isoToday() })}>Điều chuyển phòng</Button>}
          {(kt || tech) && a.kind !== 'ccdc' && <Button size="sm" variant="secondary" onClick={() => open('doi_nguyen_gia', { effective_date: isoToday() })}>Đổi nguyên giá</Button>}
          {(kt || head) && <Button size="sm" variant="secondary" onClick={() => open('ghi_giam', { reduce_kind: 'thanh_ly', effective_date: isoToday() })}>Ghi giảm</Button>}
          {(kt || tech || mine) && <Button size="sm" variant="secondary" onClick={() => open('trang_thai', { status: a.status, note: a.status_note ?? '' })}>Đổi tình trạng</Button>}
          {a.is_vehicle && (kt || tech || mine) && <Button size="sm" variant="secondary" onClick={() => open('xe', { odometer_km: '', dk_expiry: a.dk_expiry ?? '', tnds_expiry: a.tnds_expiry ?? '', vc_expiry: a.vc_expiry ?? '' })}>Km, hạn giấy tờ</Button>}
          <Button size="sm" variant="secondary" onClick={() => open('service', { kind: kt || tech ? 'bao_duong' : 'bao_hong', status: 'xong', log_date: isoToday() })}>{kt || tech ? 'Ghi bảo dưỡng, sửa chữa' : 'Báo hỏng'}</Button>
        </div>
      )}

      {action && (
        <div className="mb-4 space-y-3 rounded-lg border bg-muted/30 p-3">
          <div className="font-semibold">{action === 'trang_thai' ? 'Đổi tình trạng' : action === 'xe' ? 'Cập nhật xe' : action === 'service' ? 'Phiếu bảo dưỡng, sửa chữa' : MOVE_LABEL[action]}</div>
          <div className="grid gap-3 sm:grid-cols-2">
            {action === 'dieu_chuyen' && <Field label="Phòng nhận" required><Select value={f.to_unit} onChange={e => set('to_unit', e.target.value)}><option value="">Chọn phòng</option>{UNITS.filter(u => u !== a.unit_code).map(u => <option key={u} value={u}>{UNIT_FULL[u]}</option>)}</Select></Field>}
            {(action === 'ban_giao' || action === 'dieu_chuyen') && (
              <Field label="Người nhận" hint={action === 'ban_giao' ? 'Để trống: thu về phòng' : undefined}>
                <Select value={f.to_holder ?? ''} onChange={e => set('to_holder', e.target.value)}><option value="">Chưa giao cho ai</option>{unitPeople.map(p => <option key={p.employee_id} value={p.employee_id}>{p.ho_ten}{p.dept_name ? ` – ${p.dept_name}` : ''}</option>)}</Select>
              </Field>)}
            {action === 'doi_nguyen_gia' && <>
              <Field label="Nguyên giá mới (đồng)" required hint={`Hiện tại ${vnd(a.original_cost)}`}><Input inputMode="numeric" value={f.new_cost ?? ''} onChange={e => set('new_cost', e.target.value)} /></Field>
              <label className="flex items-start gap-2 pt-6 text-sm"><input type="checkbox" className="mt-1" checked={f.extend_life === '1'} onChange={e => set('extend_life', e.target.checked ? '1' : '')} />Nâng cấp, mở rộng theo dự án được duyệt (kéo dài thời gian tính hao mòn)</label>
            </>}
            {action === 'ghi_giam' && <Field label="Hình thức" required><Select value={f.reduce_kind} onChange={e => set('reduce_kind', e.target.value)}>{Object.entries(REDUCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
            {['dieu_chuyen', 'doi_nguyen_gia', 'ghi_giam'].includes(action) && <>
              <Field label="Số quyết định"><Input value={f.decision_no ?? ''} onChange={e => set('decision_no', e.target.value)} /></Field>
              <Field label="Ngày hiệu lực"><Input type="date" value={f.effective_date ?? ''} onChange={e => set('effective_date', e.target.value)} /></Field>
            </>}
            {!['trang_thai', 'xe', 'service'].includes(action) && <Field label="Lý do, căn cứ" required={action !== 'ban_giao'} full><Textarea rows={2} value={f.reason ?? ''} onChange={e => set('reason', e.target.value)} /></Field>}
            {action === 'trang_thai' && <>
              <Field label="Tình trạng"><Select value={f.status} onChange={e => set('status', e.target.value)}>{Object.entries(STATUS_LABEL).filter(([k]) => k !== 'da_giam' && (k !== 'cho_thanh_ly' || kt || tech)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <Field label="Lý do"><Input value={f.note ?? ''} onChange={e => set('note', e.target.value)} /></Field>
            </>}
            {action === 'xe' && <>
              <Field label="Số km mới" hint={a.odometer_km !== null ? `Lần trước ${vnd(a.odometer_km)} km` : undefined}><Input inputMode="decimal" value={f.odometer_km} onChange={e => set('odometer_km', e.target.value)} /></Field>
              <Field label="Hạn đăng kiểm"><Input type="date" value={f.dk_expiry} onChange={e => set('dk_expiry', e.target.value)} /></Field>
              <Field label="Hạn bảo hiểm TNDS"><Input type="date" value={f.tnds_expiry} onChange={e => set('tnds_expiry', e.target.value)} /></Field>
              <Field label="Hạn bảo hiểm vật chất"><Input type="date" value={f.vc_expiry} onChange={e => set('vc_expiry', e.target.value)} /></Field>
              {a.vehicle_id && <p className="text-xs text-muted-foreground sm:col-span-2">Xe đã nối với Vận tải: giấy tờ khai ở Kỹ thuật xe được ưu tiên hiển thị.</p>}
            </>}
            {action === 'service' && <>
              {(kt || tech) && <>
                <Field label="Loại"><Select value={f.kind} onChange={e => set('kind', e.target.value)}>{Object.entries(SERVICE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                <Field label="Trạng thái"><Select value={f.status} onChange={e => set('status', e.target.value)}>{Object.entries(SERVICE_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                <Field label="Ngày"><Input type="date" value={f.log_date} onChange={e => set('log_date', e.target.value)} /></Field>
                <Field label="Chi phí (đồng)"><Input inputMode="numeric" value={f.cost ?? ''} onChange={e => set('cost', e.target.value)} /></Field>
                <Field label="Đơn vị thực hiện"><Input value={f.vendor ?? ''} onChange={e => set('vendor', e.target.value)} /></Field>
                <Field label="Lần bảo dưỡng tới" hint="Hiện trong cảnh báo trước 30 ngày"><Input type="date" value={f.next_due_date ?? ''} onChange={e => set('next_due_date', e.target.value)} /></Field>
              </>}
              <Field label="Nội dung" required full><Textarea rows={2} value={f.description ?? ''} onChange={e => set('description', e.target.value)} /></Field>
              {(kt || tech) && <Field label="Kết quả" full><Input value={f.result_note ?? ''} onChange={e => set('result_note', e.target.value)} /></Field>}
              {f.kind === 'nang_cap' && <p className="text-xs text-muted-foreground sm:col-span-2">Nâng cấp đủ điều kiện: lập thêm phiếu Đổi nguyên giá để BGĐ duyệt.</p>}
            </>}
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" onClick={() => { setAction(null); setLogId(null); setErr(null) }}>Huỷ</Button>
            <Button size="sm" disabled={busy} onClick={() => void submit()}>{['dieu_chuyen', 'doi_nguyen_gia', 'ghi_giam'].includes(action) ? 'Gửi duyệt' : 'Lưu'}</Button>
          </div>
        </div>
      )}

      <Tabs<Tab> value={tab} onChange={setTab} items={[['info', 'Hồ sơ'], ['moves', `Biến động (${moves.length})`], ['service', `Sửa chữa (${logs.length})`], ['files', `Giấy tờ (${files.length})`]]} />
      <div className="pt-3">
        {tab === 'info' && (
          <dl className="grid gap-x-8 sm:grid-cols-2">
            <div>
              <Row k="Phòng quản lý" v={UNIT_LABEL[a.unit_code]} /><Row k="Người giữ" v={a.holder_name} /><Row k="Vị trí" v={a.location} />
              <Row k="Số lượng" v={`${Number(a.quantity)} ${a.uom}`} /><Row k="Phân loại" v={KIND_LABEL[a.kind]} /><Row k="Hãng, model" v={[a.brand, a.model].filter(Boolean).join(' ')} />
              <Row k="Số seri" v={a.serial_no} /><Row k="Nước, năm sản xuất" v={[a.country, a.made_year].filter(Boolean).join(', ')} />
              {a.is_vehicle && <><Row k="Biển số" v={a.plate_number} /><Row k="Số khung" v={a.vin} /><Row k="Số máy" v={a.engine_no} /><Row k="Số km" v={a.odometer_km !== null && vnd(a.odometer_km)} /></>}
            </div>
            <div>
              <Row k="Nguồn hình thành" v={FUNDING_LABEL[a.funding]} /><Row k="Hình thức" v={ORIGIN_LABEL[a.origin]} /><Row k="Ngày sử dụng" v={dmy(a.in_use_date)} />
              <Row k="Nguyên giá" v={vnd(a.original_cost)} /><Row k="Hao mòn, khấu hao luỹ kế" v={vnd(a.accum)} /><Row k="Giá trị còn lại" v={<b>{vnd(a.residual)}</b>} />
              <Row k="Chế độ" v={DEP_LABEL[a.dep_mode]} />{a.dep_mode !== 'khong_tinh' && <Row k="Số năm sử dụng" v={a.life_years} />}
              {a.is_vehicle && <><Row k="Hạn đăng kiểm" v={dmy(a.dk_expiry)} /><Row k="Hạn BH TNDS" v={dmy(a.tnds_expiry)} /><Row k="Hạn BH vật chất" v={dmy(a.vc_expiry)} /><Row k="Định mức L/100 km" v={a.fuel_norm} /></>}
              <Row k="Ghi chú" v={a.note} />
            </div>
          </dl>
        )}
        {tab === 'moves' && (moves.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có biến động.</p> : (
          <ul className="space-y-2">{moves.map(m => (
            <li key={m.id} className="rounded border p-2 text-sm">
              <div className="flex flex-wrap items-center gap-2"><b>{MOVE_LABEL[m.move_type]}</b><span className="text-muted-foreground">{m.code}</span><Badge variant={m.status === 'da_duyet' ? 'success' : m.status === 'cho_duyet' ? 'warning' : 'outline'}>{MOVE_STATUS_LABEL[m.status]}</Badge></div>
              <div>{moveText(m)}</div>
              <div className="text-xs text-muted-foreground">{m.requested_name} lập {dt(m.requested_at)}{m.decided_name && m.move_type !== 'ban_giao' ? `; ${m.decided_name} xử lý ${dt(m.decided_at)}` : ''}{m.decide_note ? `: ${m.decide_note}` : ''}</div>
            </li>))}</ul>))}
        {tab === 'service' && (logs.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có phiếu nào.{a.vehicle_id ? ' Phiếu sửa chữa xe bên Vận tải xem ở Vận tải, mục Sửa chữa.' : ''}</p> : (
          <ul className="space-y-2">{logs.map(l => (
            <li key={l.id} className="rounded border p-2 text-sm">
              <div className="flex flex-wrap items-center gap-2"><b>{SERVICE_LABEL[l.kind]}</b><span>{dmy(l.log_date)}</span><Badge variant={l.status === 'xong' ? 'success' : l.status === 'huy' ? 'outline' : 'warning'}>{SERVICE_STATUS_LABEL[l.status]}</Badge>{l.cost !== null && <span>{vnd(l.cost)} đồng</span>}<span className="flex-1" />
                {(kt || tech) && live && <Button size="sm" variant="ghost" onClick={() => { setLogId(l.id); open('service', Object.fromEntries(Object.entries(l).map(([k, v]) => [k, numText(v)]))) }}>Xử lý</Button>}</div>
              <div className="whitespace-pre-wrap">{l.description}</div>{l.result_note && <div className="text-muted-foreground">Kết quả: {l.result_note}</div>}
            </li>))}</ul>))}
        {tab === 'files' && (
          <div className="space-y-3">
            {(kt || mine || tech) && live && (
              <div className="flex flex-wrap items-center gap-2">
                <Select className="w-48" value={docType} onChange={e => setDocType(e.target.value)} aria-label="Loại giấy tờ">{Object.entries(FILE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
                <label className="inline-flex h-10 cursor-pointer items-center rounded-md border px-3 text-sm font-medium hover:bg-accent"><FileUp className="mr-1 h-4 w-4" />{busy ? 'Đang tải lên…' : 'Tải lên PDF, ảnh'}
                  <input type="file" className="sr-only" accept="application/pdf,image/*" disabled={busy} onChange={e => { const x = e.target.files?.[0]; e.target.value = ''; if (x) void run(() => uploadAssetFile(a.id, docType, x)) }} /></label>
              </div>)}
            {files.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có giấy tờ đính kèm.</p> : <ul className="divide-y rounded border">{files.map(x => (
              <li key={x.id} className="flex items-center gap-2 p-2 text-sm"><Badge variant="secondary">{FILE_LABEL[x.doc_type]}</Badge><button type="button" className="flex-1 truncate text-left text-primary hover:underline" onClick={() => void openFile(x)}>{x.file_name}</button><span className="text-xs text-muted-foreground">{dt(x.uploaded_at)}</span>
                {kt && <button type="button" aria-label={`Xoá ${x.file_name}`} className="text-muted-foreground hover:text-destructive" onClick={() => { if (window.confirm(`Xoá giấy tờ "${x.file_name}"?`)) void run(() => removeAssetFile(x)) }}><Trash2 className="h-4 w-4" /></button>}</li>))}</ul>}
          </div>)}
      </div>
      {kt && live && tab === 'info' && (
        <div className="mt-4 border-t pt-3 text-right"><Button size="sm" variant="ghost" className="text-destructive" disabled={busy}
          onClick={() => { if (window.confirm(`Xoá hẳn hồ sơ ${a.code}? Chỉ dùng khi nhập nhầm.`)) void run(async () => { await deleteAsset(a.id); onClose() }) }}>Xoá hồ sơ nhập nhầm</Button></div>)}
    </Modal>
  )
}

/** Mô tả 1 phiếu biến động bằng 1 câu. */
// eslint-disable-next-line react-refresh/only-export-components
export function moveText(m: Movement): string {
  const tail = m.reason ? `. ${m.reason}` : ''
  switch (m.move_type) {
    case 'ban_giao': return `${m.from_holder_name ?? 'Chưa giao'} → ${m.to_holder_name ?? 'Thu về phòng'}${tail}`
    case 'dieu_chuyen': return `${m.from_unit ? UNIT_LABEL[m.from_unit] : ''} → ${m.to_unit ? UNIT_LABEL[m.to_unit] : ''}${m.to_holder_name ? `, giao ${m.to_holder_name}` : ''}${tail}`
    case 'doi_nguyen_gia': return `${vnd(m.old_cost)} → ${vnd(m.new_cost)} đồng${tail}`
    case 'ghi_giam': return `${REDUCE_LABEL[m.reduce_kind ?? 'khac']}, nguyên giá ${vnd(m.old_cost)} đồng${m.decision_no ? `, QĐ ${m.decision_no}` : ''}${tail}`
    default: return `${m.to_unit ? UNIT_LABEL[m.to_unit] : ''}, nguyên giá ${vnd(m.new_cost)} đồng${m.decision_no ? `, ${m.decision_no}` : ''}${tail}`
  }
}
