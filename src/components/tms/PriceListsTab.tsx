/**
 * TMS — Tab Bảng giá (v0.43). KHKD soạn bảng + đơn giá khi "Đang soạn";
 * BGĐ kích hoạt / lưu trữ qua RPC; bảng đã kích hoạt chỉ sao chép thành
 * phiên bản mới (DB chặn sửa — BR-G1-19..23).
 */
import { useEffect, useMemo, useState } from 'react'
import { Archive, CheckCircle2, Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  PERCENT_ITEM_TYPES, PRICE_ITEM_LABEL, PRICE_LIST_STATUS_LABEL,
  activatePriceList, archivePriceList, clonePriceList, deletePriceItem, listPriceItems, listPriceLists,
  nextCode, savePriceItem, savePriceList, softDeletePriceList, tmsErrorText,
  type PriceItemType, type PriceList, type PriceListItem, type Row, type VehicleType,
} from '@/lib/tms'
import { cn, fmtVND } from '@/lib/utils'

interface Props {
  canEdit: boolean
  canApprove: boolean
  contracts: Row[]
  customers: Row[]
  routes: Row[]
  vehicleTypes: VehicleType[]
}

const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : '—')

const statusBadge = (s: PriceList['status']) => (
  <Badge variant={s === 'active' ? 'success' : s === 'draft' ? 'warning' : 'secondary'}>{PRICE_LIST_STATUS_LABEL[s]}</Badge>
)

interface ListForm { id?: string; code: string; name: string; contract_id: string; effective_from: string; effective_to: string; note: string }
interface ItemForm { id?: string; vehicle_type_id: string; route_id: string; item_type: PriceItemType; amount: string; percent: string; included_km: string; included_hours: string; note: string }

const EMPTY_ITEM: ItemForm = { vehicle_type_id: '', route_id: '', item_type: 'day', amount: '', percent: '', included_km: '', included_hours: '', note: '' }

export function PriceListsTab(p: Props) {
  const [lists, setLists] = useState<PriceList[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [items, setItems] = useState<PriceListItem[]>([])
  const [error, setError] = useState<string | null>(null)
  const [listForm, setListForm] = useState<ListForm | null>(null)
  const [itemForm, setItemForm] = useState<ItemForm | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const contractLabel = useMemo(() => {
    const cust = new Map(p.customers.map(c => [c.id, String(c.short_name || c.name)]))
    return new Map(p.contracts.map(c => [c.id, `HĐ ${String(c.contract_no)} – ${cust.get(String(c.customer_id)) ?? ''}`]))
  }, [p.contracts, p.customers])
  const typeName = useMemo(() => new Map(p.vehicleTypes.map(t => [t.id, t.name])), [p.vehicleTypes])
  const routeName = useMemo(() => new Map(p.routes.map(r => [r.id, String(r.name)])), [p.routes])

  const current = lists.find(l => l.id === selected) ?? null
  const editableItems = p.canEdit && current?.status === 'draft'

  const reload = async (keep?: string) => {
    setError(null)
    try {
      const data = await listPriceLists()
      setLists(data)
      const sel = keep ?? selected ?? data[0]?.id ?? null
      setSelected(data.some(l => l.id === sel) ? sel : data[0]?.id ?? null)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được bảng giá.')) }
  }

  useEffect(() => { reload() // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!selected) { setItems([]); return }
    listPriceItems(selected).then(setItems).catch(e => setError(tmsErrorText(e, 'Không tải được đơn giá.')))
  }, [selected])

  const run = async (fn: () => Promise<void>, fallback: string) => {
    setBusy(true); setError(null)
    try { await fn() } catch (e) { setError(tmsErrorText(e, fallback)) } finally { setBusy(false) }
  }

  const onSaveList = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!listForm) return
    setFormError(null)
    if (!listForm.code.trim() || !listForm.name.trim() || !listForm.effective_from) { setFormError('Nhập mã, tên và ngày hiệu lực.'); return }
    if (listForm.effective_to && listForm.effective_to < listForm.effective_from) { setFormError('Ngày kết thúc phải sau ngày bắt đầu.'); return }
    setBusy(true)
    try {
      const saved = await savePriceList(listForm.id, {
        code: listForm.code.trim().toUpperCase(), name: listForm.name.trim(),
        contract_id: listForm.contract_id || null, effective_from: listForm.effective_from,
        effective_to: listForm.effective_to || null, note: listForm.note.trim() || null,
      })
      setListForm(null)
      await reload(saved.id)
    } catch (err) { setFormError(tmsErrorText(err, 'Lưu bảng giá thất bại.')) } finally { setBusy(false) }
  }

  const onSaveItem = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!itemForm || !current) return
    setFormError(null)
    const usePercent = PERCENT_ITEM_TYPES.includes(itemForm.item_type) && itemForm.percent.trim() !== ''
    const n = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[.\s]/g, '').replace(',', '.')))
    const amount = usePercent ? null : n(itemForm.amount)
    const percent = usePercent ? Number(itemForm.percent.replace(',', '.')) : null
    if (amount === null && percent === null) { setFormError('Nhập đơn giá (đồng) hoặc phụ phí (%).'); return }
    if ((amount !== null && !Number.isFinite(amount)) || (percent !== null && !Number.isFinite(percent))) { setFormError('Giá trị không phải số.'); return }
    setBusy(true)
    try {
      await savePriceItem(itemForm.id, {
        price_list_id: current.id, vehicle_type_id: itemForm.vehicle_type_id || null, route_id: itemForm.route_id || null,
        item_type: itemForm.item_type, amount, percent,
        included_km: n(itemForm.included_km), included_hours: n(itemForm.included_hours), note: itemForm.note.trim() || null,
      })
      setItemForm(null)
      setItems(await listPriceItems(current.id))
    } catch (err) { setFormError(tmsErrorText(err, 'Lưu đơn giá thất bại.')) } finally { setBusy(false) }
  }

  const onClone = (src: PriceList) => run(async () => {
    const from = prompt('Ngày hiệu lực của phiên bản mới (dd/mm/yyyy):')
    if (!from) return
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(from.trim())
    if (!m) throw new Error('Ngày phải theo dạng dd/mm/yyyy.')
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
    const created = await clonePriceList(src, nextCode(lists.map(l => l.code), `${src.code.replace(/-V\d+$/, '')}-V`, 1), iso)
    await reload(created.id)
  }, 'Sao chép thất bại.')

  const onActivate = (l: PriceList) => run(async () => {
    if (!confirm(`Kích hoạt bảng giá ${l.code} từ ${fmtDate(l.effective_from)}?\nBảng giá cũ cùng phạm vi đang mở sẽ tự kết thúc vào ngày trước đó.`)) return
    await activatePriceList(l.id)
    await reload(l.id)
  }, 'Kích hoạt thất bại.')

  const onArchive = (l: PriceList) => run(async () => {
    if (!confirm(`Lưu trữ bảng giá ${l.code}? Bảng sẽ không còn dùng để tính giá.`)) return
    await archivePriceList(l.id)
    await reload(l.id)
  }, 'Lưu trữ thất bại.')

  return (
    <div className="space-y-4">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="flex flex-wrap gap-2">
        {p.canEdit && (
          <Button onClick={() => { setFormError(null); setListForm({ code: nextCode(lists.map(l => l.code), 'BG-', 3), name: '', contract_id: '', effective_from: '', effective_to: '', note: '' }) }}>
            <Plus className="mr-1 h-4 w-4" /> Bảng giá mới
          </Button>
        )}
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Phạm vi</TableHead>
              <TableHead>Từ ngày</TableHead><TableHead>Đến ngày</TableHead><TableHead>Trạng thái</TableHead>
              <TableHead className="text-right">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lists.length === 0 ? <TableEmpty colSpan={7} /> : lists.map(l => (
              <TableRow key={l.id} onClick={() => setSelected(l.id)}
                className={cn('cursor-pointer', l.id === selected && 'bg-primary/5')}>
                <TableCell className="font-mono text-xs">{l.code}</TableCell>
                <TableCell className="font-medium">{l.name}</TableCell>
                <TableCell className="text-sm">{l.contract_id ? contractLabel.get(l.contract_id) ?? 'Hợp đồng' : 'Bảng giá chung'}</TableCell>
                <TableCell>{fmtDate(l.effective_from)}</TableCell>
                <TableCell>{fmtDate(l.effective_to)}</TableCell>
                <TableCell>{statusBadge(l.status)}</TableCell>
                <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    {p.canEdit && l.status === 'draft' && (
                      <Button size="sm" variant="outline" title="Sửa" onClick={() => {
                        setFormError(null)
                        setListForm({ id: l.id, code: l.code, name: l.name, contract_id: l.contract_id ?? '', effective_from: l.effective_from, effective_to: l.effective_to ?? '', note: l.note ?? '' })
                      }}><Pencil className="h-3 w-3" /></Button>
                    )}
                    {p.canEdit && (
                      <Button size="sm" variant="outline" title="Sao chép thành phiên bản mới" disabled={busy} onClick={() => onClone(l)}>
                        <Copy className="h-3 w-3" />
                      </Button>
                    )}
                    {p.canApprove && l.status === 'draft' && (
                      <Button size="sm" title="Kích hoạt (BGĐ)" disabled={busy} onClick={() => onActivate(l)}>
                        <CheckCircle2 className="mr-1 h-3 w-3" /> Kích hoạt
                      </Button>
                    )}
                    {p.canApprove && l.status === 'active' && (
                      <Button size="sm" variant="outline" title="Lưu trữ (BGĐ)" disabled={busy} onClick={() => onArchive(l)}>
                        <Archive className="h-3 w-3" />
                      </Button>
                    )}
                    {p.canEdit && l.status === 'draft' && (
                      <Button size="sm" variant="outline" title="Xoá bản nháp" disabled={busy}
                        onClick={() => run(async () => { if (confirm(`Xoá bản nháp ${l.code}?`)) { await softDeletePriceList(l.id); await reload() } }, 'Xoá thất bại.')}>
                        <Trash2 className="h-3 w-3 text-destructive" />
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {current && (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="font-semibold">Đơn giá — {current.code}</div>
            {statusBadge(current.status)}
            {!editableItems && current.status !== 'draft' && (
              <span className="text-xs text-muted-foreground">Bảng đã kích hoạt/lưu trữ không sửa được — dùng "Sao chép" để tạo phiên bản mới.</span>
            )}
            {editableItems && (
              <Button size="sm" className="ml-auto" onClick={() => { setFormError(null); setItemForm({ ...EMPTY_ITEM }) }}>
                <Plus className="mr-1 h-3 w-3" /> Dòng giá
              </Button>
            )}
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Loại xe</TableHead><TableHead>Tuyến</TableHead><TableHead>Loại giá</TableHead>
                  <TableHead className="text-right">Đơn giá</TableHead><TableHead>Đã gồm</TableHead><TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? <TableEmpty colSpan={6} /> : items.map(i => (
                  <TableRow key={i.id}>
                    <TableCell>{i.vehicle_type_id ? typeName.get(i.vehicle_type_id) : '(mọi loại xe)'}</TableCell>
                    <TableCell>{i.route_id ? routeName.get(i.route_id) : '—'}</TableCell>
                    <TableCell>{PRICE_ITEM_LABEL[i.item_type]}</TableCell>
                    <TableCell className="text-right font-medium">{i.percent !== null ? `+${i.percent} %` : fmtVND(Number(i.amount))}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {[i.included_km ? `${i.included_km} km` : '', i.included_hours ? `${i.included_hours} giờ` : ''].filter(Boolean).join(', ') || '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {editableItems && (
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="outline" onClick={() => {
                            setFormError(null)
                            setItemForm({ id: i.id, vehicle_type_id: i.vehicle_type_id ?? '', route_id: i.route_id ?? '', item_type: i.item_type,
                              amount: i.amount?.toString() ?? '', percent: i.percent?.toString() ?? '',
                              included_km: i.included_km?.toString() ?? '', included_hours: i.included_hours?.toString() ?? '', note: i.note ?? '' })
                          }}><Pencil className="h-3 w-3" /></Button>
                          <Button size="sm" variant="outline" disabled={busy}
                            onClick={() => run(async () => { await deletePriceItem(i.id); setItems(await listPriceItems(current.id)) }, 'Xoá thất bại.')}>
                            <Trash2 className="h-3 w-3 text-destructive" />
                          </Button>
                        </div>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      <Dialog open={!!listForm} onOpenChange={o => { if (!o) setListForm(null) }}>
        <DialogContent onClose={() => setListForm(null)}>
          <DialogHeader>
            <DialogTitle>{listForm?.id ? 'Sửa bảng giá' : 'Bảng giá mới'}</DialogTitle>
            <DialogDescription>Bảng giá ở trạng thái "Đang soạn" cho tới khi Ban Giám đốc kích hoạt.</DialogDescription>
          </DialogHeader>
          {listForm && (
            <form onSubmit={onSaveList} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label>Mã *</Label>
                  <Input value={listForm.code} onChange={e => setListForm({ ...listForm, code: e.target.value })} /></div>
                <div className="space-y-1"><Label>Phạm vi</Label>
                  <Select value={listForm.contract_id} onChange={e => setListForm({ ...listForm, contract_id: e.target.value })}>
                    <option value="">Bảng giá chung</option>
                    {p.contracts.map(c => <option key={c.id} value={c.id}>{contractLabel.get(c.id)}</option>)}
                  </Select></div>
                <div className="space-y-1 sm:col-span-2"><Label>Tên *</Label>
                  <Input value={listForm.name} onChange={e => setListForm({ ...listForm, name: e.target.value })} /></div>
                <div className="space-y-1"><Label>Hiệu lực từ *</Label>
                  <Input type="date" value={listForm.effective_from} onChange={e => setListForm({ ...listForm, effective_from: e.target.value })} /></div>
                <div className="space-y-1"><Label>Đến ngày</Label>
                  <Input type="date" value={listForm.effective_to} onChange={e => setListForm({ ...listForm, effective_to: e.target.value })} /></div>
                <div className="space-y-1 sm:col-span-2"><Label>Ghi chú</Label>
                  <Input value={listForm.note} onChange={e => setListForm({ ...listForm, note: e.target.value })} /></div>
              </div>
              {formError && <Alert variant="destructive"><AlertDescription>{formError}</AlertDescription></Alert>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setListForm(null)}>Huỷ</Button>
                <Button type="submit" disabled={busy}>Lưu</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!itemForm} onOpenChange={o => { if (!o) setItemForm(null) }}>
        <DialogContent onClose={() => setItemForm(null)}>
          <DialogHeader>
            <DialogTitle>{itemForm?.id ? 'Sửa dòng giá' : 'Thêm dòng giá'}</DialogTitle>
            <DialogDescription>Nhập đơn giá (đồng) hoặc phụ phí % (chỉ cho ngày lễ, cuối tuần, giờ đêm, ngoài giờ).</DialogDescription>
          </DialogHeader>
          {itemForm && (
            <form onSubmit={onSaveItem} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1"><Label>Loại giá *</Label>
                  <Select value={itemForm.item_type} onChange={e => setItemForm({ ...itemForm, item_type: e.target.value as PriceItemType })}>
                    {Object.entries(PRICE_ITEM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select></div>
                <div className="space-y-1"><Label>Loại xe</Label>
                  <Select value={itemForm.vehicle_type_id} onChange={e => setItemForm({ ...itemForm, vehicle_type_id: e.target.value })}>
                    <option value="">(mọi loại xe)</option>
                    {p.vehicleTypes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </Select></div>
                <div className="space-y-1 sm:col-span-2"><Label>Tuyến (giá trọn gói)</Label>
                  <Select value={itemForm.route_id} onChange={e => setItemForm({ ...itemForm, route_id: e.target.value })}>
                    <option value="">—</option>
                    {p.routes.map(r => <option key={r.id} value={r.id}>{String(r.code)} – {String(r.name)}</option>)}
                  </Select></div>
                <div className="space-y-1"><Label>Đơn giá (đồng)</Label>
                  <Input inputMode="numeric" value={itemForm.amount} onChange={e => setItemForm({ ...itemForm, amount: e.target.value })} /></div>
                {PERCENT_ITEM_TYPES.includes(itemForm.item_type) && (
                  <div className="space-y-1"><Label>hoặc Phụ phí (%)</Label>
                    <Input inputMode="decimal" value={itemForm.percent} onChange={e => setItemForm({ ...itemForm, percent: e.target.value })} /></div>
                )}
                <div className="space-y-1"><Label>Km đã gồm</Label>
                  <Input inputMode="decimal" value={itemForm.included_km} onChange={e => setItemForm({ ...itemForm, included_km: e.target.value })} /></div>
                <div className="space-y-1"><Label>Giờ đã gồm</Label>
                  <Input inputMode="decimal" value={itemForm.included_hours} onChange={e => setItemForm({ ...itemForm, included_hours: e.target.value })} /></div>
                <div className="space-y-1 sm:col-span-2"><Label>Ghi chú</Label>
                  <Input value={itemForm.note} onChange={e => setItemForm({ ...itemForm, note: e.target.value })} /></div>
              </div>
              {formError && <Alert variant="destructive"><AlertDescription>{formError}</AlertDescription></Alert>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setItemForm(null)}>Huỷ</Button>
                <Button type="submit" disabled={busy}>Lưu</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
