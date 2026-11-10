/**
 * TMS GĐ2B — Vận tải › Phụ tùng & kho (v0.48, migration 052) — Trạm BDSC.
 * Danh mục phụ tùng/vật tư + tồn kho · sổ kho (nhập / trả lại / điều chỉnh) · lịch sử giá · nhà cung cấp gara & phụ tùng.
 * Xuất kho KHÔNG nhập tay: tự sinh khi Đội xe nghiệm thu phiếu sửa chữa.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Lock, Package, Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuth } from '@/contexts/AuthContext'
import { hasTmsRole, isTmsStaff, listRows, nextCode, saveRow, tmsErrorText, useTmsAccess, type Row, type TmsRole } from '@/lib/tms'
import {
  PART_CATEGORY_LABEL, STOCK_MOVE_LABEL, VENDOR_KIND_LABEL,
  fetchPartStock, fetchPriceHistory, insertStockMove, listParts, listStockMoves, savePart,
  type Part, type PartStock, type PriceHistoryRow, type StockMove,
} from '@/lib/tmsRepair'
import { cn, fmtVND } from '@/lib/utils'

type Tab = 'parts' | 'moves' | 'prices' | 'vendors'
const TABS: [Tab, string][] = [['parts', 'Danh mục & tồn kho'], ['moves', 'Sổ kho'], ['prices', 'Lịch sử giá'], ['vendors', 'Nhà cung cấp']]
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(/\./g, '').replace(',', '.')))
const numDec = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')))
const fmtDT = (s: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—')
const isoToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' })

interface PartForm {
  id?: string; code: string; name: string; item_type: 'phu_tung' | 'vat_tu'; category: string; unit: string
  life_km: string; life_months: string; max_per_year: string; return_old_required: boolean; track_position: boolean; note: string
}
interface MoveForm {
  move_type: 'nhap' | 'tra_lai' | 'dieu_chinh'; part_id: string; qty: string; unit_price: string; vendor_id: string
  invoice_no: string; invoice_seller_tax: string; invoice_date: string; note: string
}
interface VendorForm { id?: string; code: string; name: string; tax_code: string; phone: string; address: string; gara: boolean; phu_tung: boolean }

export default function TmsPartsPage() {
  const { profile } = useAuth()
  const isAdmin = profile?.user.role === 'admin_he_thong'
  const access = useTmsAccess(profile?.user.id, isAdmin)
  const has = useCallback((r: TmsRole) => hasTmsRole(access, r), [access])
  const staff = isTmsStaff(access)
  const isBdsc = has('bdsc')
  const isHead = isAdmin || (isBdsc && profile?.user.role === 'truong_phong')

  const [tab, setTab] = useState<Tab>('parts')
  const [parts, setParts] = useState<Part[]>([])
  const [stock, setStock] = useState<PartStock[]>([])
  const [moves, setMoves] = useState<StockMove[]>([])
  const [vendors, setVendors] = useState<Row[]>([])
  const [prices, setPrices] = useState<PriceHistoryRow[]>([])
  const [pricePart, setPricePart] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState<string | null>(null)
  const [partForm, setPartForm] = useState<PartForm | null>(null)
  const [moveForm, setMoveForm] = useState<MoveForm | null>(null)
  const [vendorForm, setVendorForm] = useState<VendorForm | null>(null)

  const reload = useCallback(async () => {
    setError(null)
    try {
      const [p, s, m, v] = await Promise.all([listParts(), fetchPartStock(), listStockMoves(), listRows('vendors')])
      setParts(p); setStock(s); setMoves(m); setVendors(v)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được dữ liệu kho.')) }
  }, [])
  useEffect(() => { if (staff) reload() }, [staff, reload])
  useEffect(() => {
    if (!pricePart) { setPrices([]); return }
    fetchPriceHistory(pricePart).then(setPrices).catch(e => setError(tmsErrorText(e, 'Không tải được lịch sử giá.')))
  }, [pricePart])

  const stockMap = useMemo(() => new Map(stock.map(s => [s.part_id, s])), [stock])
  const partMap = useMemo(() => new Map(parts.map(p => [p.id, p])), [parts])
  const vendorName = useMemo(() => new Map(vendors.map(v => [v.id, String(v.name)])), [vendors])
  const suppliers = useMemo(() => vendors.filter(v => !v.deleted_at && Array.isArray(v.kinds) && (v.kinds as string[]).some(k => k === 'gara' || k === 'phu_tung')), [vendors])
  const visibleParts = parts.filter(p => !q.trim() || `${p.code} ${p.name}`.toLowerCase().includes(q.trim().toLowerCase()))
  const totalValue = stock.reduce((s, x) => s + Number(x.stock_value ?? 0), 0)
  const priceStats = useMemo(() => {
    const v = prices.map(p => Number(p.unit_price)).filter(n => n > 0).sort((a, b) => a - b)
    if (!v.length) return null
    const mid = Math.floor(v.length / 2)
    return { min: v[0], max: v[v.length - 1], median: v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2) }
  }, [prices])

  const act = async (fn: () => Promise<unknown>, close: () => void) => {
    setBusy(true); setFormErr(null)
    try { await fn(); close(); await reload() }
    catch (e) { setFormErr(tmsErrorText(e, 'Không lưu được.')) }
    finally { setBusy(false) }
  }

  if (!profile || access === null) return <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Đang tải quyền…</div>
  if (!staff) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Lock className="h-8 w-8" /><div className="font-medium text-foreground">Bạn chưa được cấp vai trò Vận tải</div>
      </div>
    )
  }

  const openMove = (type: MoveForm['move_type'], partId = '') => {
    setFormErr(null)
    setMoveForm({ move_type: type, part_id: partId, qty: '', unit_price: '', vendor_id: '', invoice_no: '', invoice_seller_tax: '', invoice_date: isoToday(), note: '' })
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Package className="h-6 w-6" />Phụ tùng & kho</h1>
        <p className="text-sm text-muted-foreground">Kho phụ tùng của Trạm. Xuất kho tự sinh khi Đội xe nhận xe; tồn không được âm.</p>
      </div>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
              tab === k ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{l}</button>
        ))}
      </div>

      {tab === 'parts' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Input className="w-64" value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm mã, tên phụ tùng" />
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">Giá trị tồn: <b className="text-foreground">{fmtVND(totalValue)}</b></span>
              {isBdsc && <>
                <Button variant="outline" onClick={() => openMove('nhap')}><Plus className="mr-1 h-4 w-4" />Nhập kho</Button>
                <Button onClick={() => { setFormErr(null); setPartForm({ code: '', name: '', item_type: 'phu_tung', category: 'khac', unit: 'chiếc', life_km: '', life_months: '', max_per_year: '', return_old_required: false, track_position: false, note: '' }) }}>
                  <Plus className="mr-1 h-4 w-4" />Thêm phụ tùng</Button>
              </>}
            </div>
          </div>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Nhóm</TableHead><TableHead>Tuổi thọ</TableHead>
                <TableHead>Kiểm soát</TableHead><TableHead className="text-right">Tồn</TableHead><TableHead className="text-right">Giá BQ</TableHead>
                <TableHead className="text-right">Giá trị</TableHead><TableHead />
              </TableRow></TableHeader>
              <TableBody>
                {visibleParts.length === 0 ? <TableEmpty colSpan={9} /> : visibleParts.map(p => {
                  const s = stockMap.get(p.id)
                  return (
                    <TableRow key={p.id}>
                      <TableCell className="whitespace-nowrap font-medium">{p.code}</TableCell>
                      <TableCell>{p.name}<div className="text-xs text-muted-foreground">{p.item_type === 'phu_tung' ? 'Phụ tùng' : 'Vật tư'} · {p.unit}</div></TableCell>
                      <TableCell>{PART_CATEGORY_LABEL[p.category]}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{p.life_km ? `${p.life_km.toLocaleString('vi-VN')} km` : '—'} / {p.life_months ? `${p.life_months} tháng` : '—'}</TableCell>
                      <TableCell><div className="flex flex-wrap gap-1">
                        {p.return_old_required && <Badge variant="warning">Thu hồi cũ</Badge>}
                        {p.track_position && <Badge variant="info">Theo vị trí</Badge>}
                        {p.max_per_year && <Badge variant="secondary">≤ {p.max_per_year}/năm</Badge>}
                      </div></TableCell>
                      <TableCell className="text-right tabular-nums">{s ? Number(s.on_hand) : 0}</TableCell>
                      <TableCell className="text-right tabular-nums">{s?.avg_cost ? fmtVND(Number(s.avg_cost)) : '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{s?.stock_value ? fmtVND(Number(s.stock_value)) : '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <Button size="sm" variant="ghost" onClick={() => { setPricePart(p.id); setTab('prices') }}>Giá</Button>
                        {isBdsc && <Button size="sm" variant="ghost" onClick={() => { setFormErr(null); setPartForm({
                          id: p.id, code: p.code, name: p.name, item_type: p.item_type, category: p.category, unit: p.unit,
                          life_km: p.life_km?.toString() ?? '', life_months: p.life_months?.toString() ?? '', max_per_year: p.max_per_year?.toString() ?? '',
                          return_old_required: p.return_old_required, track_position: p.track_position, note: p.note ?? '' }) }}><Pencil className="h-3 w-3" /></Button>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">Tuổi thọ, "thu hồi cũ", "theo vị trí" là căn cứ để hệ thống gắn cờ thay sớm / bắt ảnh phụ tùng cũ. Bảng ban đầu là giả định — Trạm sửa theo thực tế.</p>
        </div>
      )}

      {tab === 'moves' && (
        <div className="space-y-3">
          {isBdsc && <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => openMove('tra_lai')}>Trả lại kho</Button>
            {isHead && <Button variant="outline" onClick={() => openMove('dieu_chinh')}>Điều chỉnh (kiểm kê)</Button>}
            <Button onClick={() => openMove('nhap')}><Plus className="mr-1 h-4 w-4" />Nhập kho</Button>
          </div>}
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Ngày</TableHead><TableHead>Mã</TableHead><TableHead>Loại</TableHead><TableHead>Phụ tùng</TableHead>
                <TableHead className="text-right">SL</TableHead><TableHead className="text-right">Đơn giá</TableHead><TableHead>Nhà cung cấp / hoá đơn</TableHead><TableHead>Ghi chú</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {moves.length === 0 ? <TableEmpty colSpan={8} /> : moves.map(m => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap">{fmtDT(m.moved_at)}</TableCell>
                    <TableCell className="whitespace-nowrap font-medium">{m.code}</TableCell>
                    <TableCell><Badge variant={m.move_type === 'nhap' ? 'success' : m.move_type === 'xuat' ? 'info' : m.move_type === 'dieu_chinh' ? 'warning' : 'secondary'}>{STOCK_MOVE_LABEL[m.move_type]}</Badge></TableCell>
                    <TableCell>{partMap.get(m.part_id)?.name ?? '—'}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', Number(m.qty) < 0 && 'text-red-600')}>{Number(m.qty) > 0 ? '+' : ''}{Number(m.qty)}</TableCell>
                    <TableCell className="text-right tabular-nums">{m.unit_price === null ? '—' : fmtVND(Number(m.unit_price))}</TableCell>
                    <TableCell className="text-sm">{m.vendor_id ? vendorName.get(m.vendor_id) : ''}{m.invoice_no ? <div className="text-xs text-muted-foreground">HĐ {m.invoice_no} · MST {m.invoice_seller_tax}</div> : null}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{m.note ?? ''}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">Sổ kho chỉ thêm, không sửa/xoá. Ghi sai thì Trưởng trạm lập phiếu điều chỉnh.</p>
        </div>
      )}

      {tab === 'prices' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-80"><Label className="text-xs">Phụ tùng / vật tư</Label>
              <Select value={pricePart} onChange={e => setPricePart(e.target.value)}>
                <option value="">— chọn —</option>{parts.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select></div>
            {priceStats && <div className="text-sm">Thấp nhất <b>{fmtVND(priceStats.min)}</b> · Trung vị <b>{fmtVND(priceStats.median)}</b> · Cao nhất <b>{fmtVND(priceStats.max)}</b></div>}
          </div>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Ngày</TableHead><TableHead>Nhà cung cấp</TableHead><TableHead className="text-right">Đơn giá</TableHead><TableHead>Nguồn</TableHead><TableHead>Chứng từ</TableHead></TableRow></TableHeader>
              <TableBody>
                {prices.length === 0 ? <TableEmpty colSpan={5}>{pricePart ? 'Chưa có lịch sử giá.' : 'Chọn phụ tùng để xem.'}</TableEmpty> : prices.map((p, i) => (
                  <TableRow key={i}>
                    <TableCell>{fmtDT(p.ts)}</TableCell><TableCell>{p.vendor_name ?? '—'}</TableCell>
                    <TableCell className={cn('text-right tabular-nums', priceStats && Number(p.unit_price) > priceStats.median * 1.2 && 'font-semibold text-red-600')}>{fmtVND(Number(p.unit_price))}</TableCell>
                    <TableCell>{p.source === 'bao_gia' ? 'Báo giá đã duyệt' : 'Nhập kho'}</TableCell><TableCell>{p.ref_code}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {tab === 'vendors' && (
        <div className="space-y-3">
          {isBdsc && <div className="flex justify-end">
            <Button onClick={() => { setFormErr(null); setVendorForm({ code: nextCode(vendors.map(v => String(v.code)), 'NCC-'), name: '', tax_code: '', phone: '', address: '', gara: true, phu_tung: false }) }}>
              <Plus className="mr-1 h-4 w-4" />Thêm gara / nhà cung cấp</Button>
          </div>}
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Tên</TableHead><TableHead>Loại</TableHead><TableHead>MST</TableHead><TableHead>Điện thoại</TableHead><TableHead /></TableRow></TableHeader>
              <TableBody>
                {suppliers.length === 0 ? <TableEmpty colSpan={6}>Chưa có gara / nhà cung cấp phụ tùng.</TableEmpty> : suppliers.map(v => {
                  const kinds = v.kinds as string[]
                  const onlyRepair = kinds.every(k => k === 'gara' || k === 'phu_tung')
                  return (
                    <TableRow key={v.id}>
                      <TableCell className="font-medium">{String(v.code)}</TableCell><TableCell>{String(v.name)}</TableCell>
                      <TableCell><div className="flex flex-wrap gap-1">{kinds.map(k => <Badge key={k} variant="secondary">{VENDOR_KIND_LABEL[k as keyof typeof VENDOR_KIND_LABEL] ?? k}</Badge>)}</div></TableCell>
                      <TableCell>{String(v.tax_code ?? '—')}</TableCell><TableCell>{String(v.phone ?? '—')}</TableCell>
                      <TableCell className="text-right">{isBdsc && onlyRepair && <Button size="sm" variant="ghost" onClick={() => { setFormErr(null); setVendorForm({
                        id: v.id, code: String(v.code), name: String(v.name), tax_code: String(v.tax_code ?? ''), phone: String(v.phone ?? ''), address: String(v.address ?? ''),
                        gara: kinds.includes('gara'), phu_tung: kinds.includes('phu_tung') }) }}><Pencil className="h-3 w-3" /></Button>}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">Nhà xe cho thuê do KHKD quản lý ở Danh mục vận tải › Nhà xe.</p>
        </div>
      )}

      {/* Phụ tùng */}
      <Dialog open={!!partForm} onOpenChange={o => !o && setPartForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{partForm?.id ? 'Sửa phụ tùng / vật tư' : 'Thêm phụ tùng / vật tư'}</DialogTitle></DialogHeader>
          {partForm && <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Mã *</Label><Input value={partForm.code} disabled={!!partForm.id} onChange={e => setPartForm({ ...partForm, code: e.target.value.toUpperCase() })} placeholder="PT-…" /></div>
              <div><Label>Đơn vị tính *</Label><Input value={partForm.unit} onChange={e => setPartForm({ ...partForm, unit: e.target.value })} /></div>
            </div>
            <div><Label>Tên *</Label><Input value={partForm.name} onChange={e => setPartForm({ ...partForm, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Loại</Label><Select value={partForm.item_type} onChange={e => setPartForm({ ...partForm, item_type: e.target.value as 'phu_tung' | 'vat_tu' })}>
                <option value="phu_tung">Phụ tùng</option><option value="vat_tu">Vật tư</option></Select></div>
              <div><Label>Nhóm</Label><Select value={partForm.category} onChange={e => setPartForm({ ...partForm, category: e.target.value })}>
                {Object.entries(PART_CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div><Label>Tuổi thọ (km)</Label><Input inputMode="numeric" value={partForm.life_km} onChange={e => setPartForm({ ...partForm, life_km: e.target.value })} /></div>
              <div><Label>Tuổi thọ (tháng)</Label><Input inputMode="numeric" value={partForm.life_months} onChange={e => setPartForm({ ...partForm, life_months: e.target.value })} /></div>
              <div><Label>Tối đa lần/năm</Label><Input inputMode="numeric" value={partForm.max_per_year} onChange={e => setPartForm({ ...partForm, max_per_year: e.target.value })} /></div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={partForm.return_old_required} onChange={e => setPartForm({ ...partForm, return_old_required: e.target.checked })} />Phải thu hồi + chụp ảnh phụ tùng cũ</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={partForm.track_position} onChange={e => setPartForm({ ...partForm, track_position: e.target.checked })} />Theo dõi theo vị trí (lốp, giảm xóc…)</label>
            {formErr && <Alert variant="destructive"><AlertDescription>{formErr}</AlertDescription></Alert>}
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPartForm(null)}>Đóng</Button>
            <Button disabled={busy || !partForm?.code.trim() || !partForm.name.trim() || !partForm.unit.trim()} onClick={() => partForm && act(() => savePart(partForm.id, {
              ...(partForm.id ? {} : { code: partForm.code.trim() }), name: partForm.name.trim(), item_type: partForm.item_type,
              category: partForm.category as Part['category'], unit: partForm.unit.trim(), life_km: num(partForm.life_km), life_months: num(partForm.life_months),
              max_per_year: num(partForm.max_per_year), return_old_required: partForm.return_old_required, track_position: partForm.track_position, note: partForm.note || null,
            }), () => setPartForm(null))}>Lưu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sổ kho */}
      <Dialog open={!!moveForm} onOpenChange={o => !o && setMoveForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{moveForm && (moveForm.move_type === 'nhap' ? 'Nhập kho' : moveForm.move_type === 'tra_lai' ? 'Trả lại kho' : 'Điều chỉnh tồn kho')}</DialogTitle>
            <DialogDescription>{moveForm?.move_type === 'dieu_chinh' ? 'Số dương = tăng, số âm = giảm. Bắt buộc ghi lý do.' : moveForm?.move_type === 'nhap' ? 'Một hoá đơn nhiều phụ tùng: nhập từng dòng, cùng số hoá đơn và nhà cung cấp.' : 'Phụ tùng đã xuất nhưng không dùng, trả về kho.'}</DialogDescription></DialogHeader>
          {moveForm && <div className="space-y-3">
            <div><Label>Phụ tùng *</Label><Select value={moveForm.part_id} onChange={e => setMoveForm({ ...moveForm, part_id: e.target.value })}>
              <option value="">— chọn —</option>{parts.map(p => <option key={p.id} value={p.id}>{p.name} (tồn {Number(stockMap.get(p.id)?.on_hand ?? 0)} {p.unit})</option>)}</Select></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Số lượng *</Label><Input inputMode="decimal" value={moveForm.qty} onChange={e => setMoveForm({ ...moveForm, qty: e.target.value })} /></div>
              {moveForm.move_type === 'nhap' && <div><Label>Đơn giá (gồm VAT) *</Label><Input inputMode="numeric" value={moveForm.unit_price} onChange={e => setMoveForm({ ...moveForm, unit_price: e.target.value })} /></div>}
            </div>
            {moveForm.move_type === 'nhap' && <>
              <div><Label>Nhà cung cấp</Label><Select value={moveForm.vendor_id} onChange={e => setMoveForm({ ...moveForm, vendor_id: e.target.value })}>
                <option value="">— chọn —</option>{suppliers.map(v => <option key={v.id} value={v.id}>{String(v.name)}</option>)}</Select></div>
              <div className="grid grid-cols-3 gap-3">
                <div><Label>Số hoá đơn</Label><Input value={moveForm.invoice_no} onChange={e => setMoveForm({ ...moveForm, invoice_no: e.target.value })} /></div>
                <div><Label>MST người bán</Label><Input inputMode="numeric" value={moveForm.invoice_seller_tax} onChange={e => setMoveForm({ ...moveForm, invoice_seller_tax: e.target.value })} /></div>
                <div><Label>Ngày HĐ</Label><Input type="date" value={moveForm.invoice_date} onChange={e => setMoveForm({ ...moveForm, invoice_date: e.target.value })} /></div>
              </div>
            </>}
            <div><Label>Ghi chú{moveForm.move_type === 'dieu_chinh' ? ' *' : ''}</Label><Input value={moveForm.note} onChange={e => setMoveForm({ ...moveForm, note: e.target.value })} /></div>
            {formErr && <Alert variant="destructive"><AlertDescription>{formErr}</AlertDescription></Alert>}
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveForm(null)}>Đóng</Button>
            <Button disabled={busy || !moveForm?.part_id || !(numDec(moveForm.qty) ?? 0) || (moveForm.move_type === 'nhap' && num(moveForm.unit_price) === null) || (moveForm.move_type === 'dieu_chinh' && !moveForm.note.trim())}
              onClick={() => moveForm && act(() => insertStockMove({
                part_id: moveForm.part_id, move_type: moveForm.move_type, qty: numDec(moveForm.qty) ?? 0,
                unit_price: moveForm.move_type === 'nhap' ? num(moveForm.unit_price) : null,
                vendor_id: moveForm.move_type === 'nhap' ? moveForm.vendor_id || null : null,
                invoice_no: moveForm.move_type === 'nhap' ? moveForm.invoice_no.trim() || null : null,
                invoice_seller_tax: moveForm.move_type === 'nhap' && moveForm.invoice_no.trim() ? moveForm.invoice_seller_tax.trim() || null : null,
                invoice_date: moveForm.move_type === 'nhap' && moveForm.invoice_no.trim() ? moveForm.invoice_date || null : null,
                note: moveForm.note.trim() || null,
              }), () => setMoveForm(null))}>Ghi sổ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Nhà cung cấp */}
      <Dialog open={!!vendorForm} onOpenChange={o => !o && setVendorForm(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{vendorForm?.id ? 'Sửa nhà cung cấp' : 'Thêm gara / nhà cung cấp phụ tùng'}</DialogTitle></DialogHeader>
          {vendorForm && <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Mã *</Label><Input value={vendorForm.code} disabled={!!vendorForm.id} onChange={e => setVendorForm({ ...vendorForm, code: e.target.value.toUpperCase() })} /></div>
              <div><Label>Mã số thuế</Label><Input inputMode="numeric" value={vendorForm.tax_code} onChange={e => setVendorForm({ ...vendorForm, tax_code: e.target.value })} placeholder="10 số" /></div>
            </div>
            <div><Label>Tên *</Label><Input value={vendorForm.name} onChange={e => setVendorForm({ ...vendorForm, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Điện thoại</Label><Input value={vendorForm.phone} onChange={e => setVendorForm({ ...vendorForm, phone: e.target.value })} /></div>
              <div><Label>Địa chỉ</Label><Input value={vendorForm.address} onChange={e => setVendorForm({ ...vendorForm, address: e.target.value })} /></div>
            </div>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={vendorForm.gara} onChange={e => setVendorForm({ ...vendorForm, gara: e.target.checked })} />Gara sửa chữa</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={vendorForm.phu_tung} onChange={e => setVendorForm({ ...vendorForm, phu_tung: e.target.checked })} />Bán phụ tùng</label>
            </div>
            {formErr && <Alert variant="destructive"><AlertDescription>{formErr}</AlertDescription></Alert>}
          </div>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setVendorForm(null)}>Đóng</Button>
            <Button disabled={busy || !vendorForm?.code.trim() || !vendorForm.name.trim() || !(vendorForm.gara || vendorForm.phu_tung)}
              onClick={() => vendorForm && act(() => saveRow('vendors', vendorForm.id, {
                ...(vendorForm.id ? {} : { code: vendorForm.code.trim() }), name: vendorForm.name.trim(), tax_code: vendorForm.tax_code.trim() || null,
                phone: vendorForm.phone.trim() || null, address: vendorForm.address.trim() || null,
                kinds: [...(vendorForm.gara ? ['gara'] : []), ...(vendorForm.phu_tung ? ['phu_tung'] : [])],
              }), () => setVendorForm(null))}>Lưu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
