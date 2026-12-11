/** Module 10 — Tài sản › Sổ tài sản: tra cứu, ghi tăng, nhập Excel, in tem QR, xuất sổ. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileDown, FileUp, Plus, Printer } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AssetDetail } from '@/components/assets/AssetDetail'
import { AssetForm } from '@/components/assets/AssetForm'
import { AssetGate, Modal, StatusBadge } from '@/components/assets/common'
import { useAuth } from '@/contexts/AuthContext'
import { carReport, excelReport, printQrLabels, printReport, registerReport } from '@/lib/assetReports'
import type { ImportRow } from '@/lib/assetImport'
import {
  KIND_LABEL, STATUS_LABEL, UNITS, UNIT_LABEL, assetError, hasRole, listAssets, listCategories, listPeople, saveAsset, useAssetAccess, vnd,
  type Asset, type Category, type Origin, type Person,
} from '@/lib/assets'

const PAGE = 100
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()

export default function AssetsListPage() {
  const { profile } = useAuth()
  const access = useAssetAccess(profile?.user.id)
  const staff = !!access && (access.is_admin || access.roles.length > 0)
  const kt = hasRole(access, 'quan_tri')
  const [params, setParams] = useSearchParams()
  const [assets, setAssets] = useState<Asset[]>([])
  const [cats, setCats] = useState<Category[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [unit, setUnit] = useState('')
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('con')
  const [limit, setLimit] = useState(PAGE)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [openId, setOpenId] = useState<string | null>(null)
  const [form, setForm] = useState<{ asset: Asset | null; origin: Origin } | null>(null)
  const [importing, setImporting] = useState(false)

  const reload = useCallback(async () => {
    try { setAssets(await listAssets()); setErr(null) }
    catch (e) { setErr(assetError(e)) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => {
    if (!staff) return
    void reload()
    Promise.all([listCategories(), listPeople()]).then(([c, p]) => { setCats(c); setPeople(p) }).catch(e => setErr(assetError(e)))
  }, [staff, reload])

  // Mở thẳng hồ sơ từ link ?ma=<mã>
  const wanted = params.get('ma')
  useEffect(() => {
    if (!wanted || !assets.length) return
    const a = assets.find(x => x.code === wanted)
    if (a) setOpenId(a.id)
    setParams({}, { replace: true })
  }, [wanted, assets, setParams])

  const rows = useMemo(() => {
    const k = fold(q.trim())
    return assets.filter(a => (!unit || a.unit_code === unit) && (!kind || a.kind === kind) && (status === 'con' ? a.status !== 'da_giam' : !status || a.status === status)
      && (!k || fold([a.code, a.name, a.plate_number, a.holder_name, a.location, a.category_name, a.serial_no].filter(Boolean).join(' ')).includes(k)))
  }, [assets, q, unit, kind, status])
  const shown = rows.slice(0, limit)
  const chosen = rows.filter(a => picked.has(a.id))
  const current = assets.find(a => a.id === openId) ?? null
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n })
  const allOn = rows.length > 0 && rows.every(a => picked.has(a.id))
  const label = [unit ? UNIT_LABEL[unit as keyof typeof UNIT_LABEL] : 'Toàn bộ', kind ? KIND_LABEL[kind as keyof typeof KIND_LABEL] : ''].filter(Boolean).join(', ')
  const run = (p: Promise<void>) => { p.catch(e => setErr(assetError(e))) }

  return (
    <AssetGate access={access}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-2xl font-bold">Sổ tài sản</h1>
          {kt && <>
            <Button variant="outline" onClick={() => setImporting(true)}><FileUp className="mr-1 h-4 w-4" />Nhập Excel</Button>
            <Button variant="outline" onClick={() => setForm({ asset: null, origin: 'so_cu' })}>Thêm tài sản cũ</Button>
            <Button onClick={() => setForm({ asset: null, origin: 'mua_moi' })}><Plus className="mr-1 h-4 w-4" />Ghi tăng mới</Button>
          </>}
        </div>
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        {msg && <Alert variant="success"><AlertDescription>{msg}</AlertDescription></Alert>}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <Input className="lg:col-span-2" type="search" placeholder="Tìm mã, tên, biển số, người giữ, vị trí" aria-label="Tìm tài sản" value={q} onChange={e => { setQ(e.target.value); setLimit(PAGE) }} />
          <Select aria-label="Phòng" value={unit} onChange={e => setUnit(e.target.value)}><option value="">Tất cả phòng</option>{UNITS.map(u => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</Select>
          <Select aria-label="Phân loại" value={kind} onChange={e => setKind(e.target.value)}><option value="">Tất cả phân loại</option>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <Select aria-label="Tình trạng" value={status} onChange={e => setStatus(e.target.value)}><option value="con">Còn trên sổ</option><option value="">Tất cả tình trạng</option>{Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="mr-auto text-muted-foreground">{rows.length} tài sản, nguyên giá {vnd(rows.reduce((s, a) => s + Number(a.original_cost), 0))} đồng{chosen.length > 0 && `. Đã chọn ${chosen.length}`}</span>
          <Button size="sm" variant="outline" disabled={!chosen.length} onClick={() => run(printQrLabels(chosen, 'nho'))}><Printer className="mr-1 h-4 w-4" />In tem nhỏ ({chosen.length})</Button>
          <Button size="sm" variant="outline" disabled={!chosen.length} onClick={() => run(printQrLabels(chosen, 'lon'))}>In tem lớn</Button>
          <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => printReport(registerReport(rows, label))}>In sổ</Button>
          <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => run(excelReport(registerReport(rows, label)))}><FileDown className="mr-1 h-4 w-4" />Sổ Excel</Button>
          <Button size="sm" variant="outline" disabled={!rows.some(a => a.is_vehicle)} onClick={() => run(excelReport(carReport(rows)))}><FileDown className="mr-1 h-4 w-4" />Danh sách xe ô tô</Button>
        </div>
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-8"><input type="checkbox" aria-label="Chọn tất cả" checked={allOn} onChange={() => setPicked(allOn ? new Set() : new Set(rows.map(a => a.id)))} /></TableHead>
              <TableHead>Mã</TableHead><TableHead>Tài sản</TableHead><TableHead>Phòng</TableHead><TableHead>Người giữ, vị trí</TableHead><TableHead className="text-right">Nguyên giá</TableHead><TableHead className="text-right">Còn lại</TableHead><TableHead>Tình trạng</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {loading && <TableEmpty colSpan={8}>Đang tải…</TableEmpty>}
              {!loading && !rows.length && <TableEmpty colSpan={8}>{assets.length ? 'Không có tài sản khớp bộ lọc.' : kt ? 'Sổ đang trống. Bấm Nhập Excel để đưa danh mục hiện có vào.' : 'Chưa có tài sản nào.'}</TableEmpty>}
              {shown.map(a => (
                <TableRow key={a.id}>
                  <TableCell><input type="checkbox" aria-label={`Chọn ${a.code}`} checked={picked.has(a.id)} onChange={() => toggle(a.id)} /></TableCell>
                  <TableCell className="whitespace-nowrap"><button type="button" className="font-medium text-primary hover:underline" onClick={() => setOpenId(a.id)}>{a.code}</button></TableCell>
                  <TableCell><div className="font-medium">{a.name}</div><div className="text-xs text-muted-foreground">{[a.plate_number, a.category_name, Number(a.quantity) !== 1 && `${Number(a.quantity)} ${a.uom}`].filter(Boolean).join(', ')}</div></TableCell>
                  <TableCell className="whitespace-nowrap">{UNIT_LABEL[a.unit_code]}</TableCell>
                  <TableCell><div>{a.holder_name ?? '–'}</div><div className="text-xs text-muted-foreground">{a.location}</div></TableCell>
                  <TableCell className="text-right tabular-nums">{vnd(a.original_cost)}</TableCell><TableCell className="text-right tabular-nums">{vnd(a.residual)}</TableCell>
                  <TableCell><StatusBadge s={a.status} /></TableCell>
                </TableRow>))}
            </TableBody>
          </Table>
        </div>
        {rows.length > limit && <div className="text-center"><Button variant="outline" onClick={() => setLimit(l => l + PAGE)}>Xem thêm ({rows.length - limit})</Button></div>}
      </div>

      {current && access && !form && <AssetDetail key={current.id} asset={current} access={access} people={people} onClose={() => setOpenId(null)} onChanged={() => void reload()} onEdit={() => setForm({ asset: current, origin: current.origin })} />}
      {form && <AssetForm asset={form.asset} cats={cats} people={people} defaultOrigin={form.origin} onClose={() => setForm(null)} onSaved={id => { setForm(null); setOpenId(id); void reload() }} />}
      {importing && <ImportModal cats={cats} onClose={() => setImporting(false)} onDone={n => { setImporting(false); setMsg(`Đã nhập ${n} tài sản.`); void reload() }} />}
    </AssetGate>
  )
}

function ImportModal({ cats, onClose, onDone }: { cats: Category[]; onClose: () => void; onDone: (n: number) => void }) {
  const [rows, setRows] = useState<ImportRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<number | null>(null)
  const [saved, setSaved] = useState(0)
  const good = rows?.filter(r => r.payload) ?? []
  const bad = rows?.filter(r => !r.payload) ?? []

  const read = async (f: File) => {
    setErr(null); setRows(null)
    try { setRows(await (await import('@/lib/assetImport')).readAssetFile(f, cats)) } catch (e) { setErr(assetError(e, 'Không đọc được file.')) }
  }
  const template = async () => (await import('@/lib/assetImport')).downloadAssetTemplate(cats)
  // Ghi lần lượt: dòng nào máy chủ từ chối thì giữ lại để sửa, dòng đã ghi không ghi lại.
  const go = async () => {
    const fail: ImportRow[] = []
    let ok = 0
    setErr(null)
    for (const [i, r] of good.entries()) {
      setDone(i + 1)
      try { await saveAsset(r.payload!); ok++ } catch (e) { fail.push({ ...r, payload: null, errors: [assetError(e)] }) }
    }
    setDone(null)
    const total = saved + ok
    if (!fail.length && !bad.length) { onDone(total); return }
    setSaved(total); setRows([...bad, ...fail].sort((a, b) => a.rowNumber - b.rowNumber))
  }
  const busy = done !== null

  return (
    <Modal title="Nhập danh mục tài sản từ Excel" onClose={() => { if (busy) return; if (saved) onDone(saved); else onClose() }}
      footer={<Button disabled={!good.length || busy} onClick={() => void go()}>{busy ? `Đang ghi ${done}/${good.length}…` : `Nhập ${good.length} tài sản`}</Button>}>
      <div className="space-y-3 text-sm">
        <p>Tải file mẫu, dán dữ liệu vào sheet "Tai san", rồi chọn file để kiểm tra trước khi ghi.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void template()} disabled={!cats.length}><FileDown className="mr-1 h-4 w-4" />Tải file mẫu</Button>
          <label className="inline-flex h-10 cursor-pointer items-center rounded-md border px-3 font-medium hover:bg-accent"><FileUp className="mr-1 h-4 w-4" />Chọn file Excel
            <input type="file" accept=".xlsx,.xls" className="sr-only" disabled={busy} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f) }} /></label>
        </div>
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        {saved > 0 && <Alert variant="success"><AlertDescription>Đã ghi {saved} tài sản. Sửa các dòng lỗi bên dưới trong một file riêng rồi nhập tiếp, đừng nhập lại dòng đã ghi.</AlertDescription></Alert>}
        {rows && <p><b>{good.length}</b> dòng hợp lệ, <b className={bad.length ? 'text-destructive' : ''}>{bad.length}</b> dòng lỗi (không được nhập).</p>}
        {bad.length > 0 && <ul className="max-h-72 divide-y overflow-auto rounded border">{bad.map(r => <li key={r.rowNumber} className="p-2"><b>Dòng {r.rowNumber}</b>{r.name && ` (${r.name})`}: {r.errors.join('; ')}</li>)}</ul>}
      </div>
    </Modal>
  )
}
