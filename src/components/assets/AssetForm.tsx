/** Module 10 — hồ sơ tài sản: ghi tăng mới hoặc sửa (chỉ Quản trị tài sản). */
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Field, Modal } from '@/components/assets/common'
import {
  DEP_LABEL, FUNDING_LABEL, KIND_LABEL, ORIGIN_LABEL, STATUS_LABEL, UNITS, UNIT_LABEL, assetError, isoToday, num, numText, saveAsset,
  type Asset, type AssetKind, type Category, type Origin, type Person,
} from '@/lib/assets'

type F = Record<string, string>
const s = numText

const NUMBERS = ['quantity', 'made_year', 'original_cost', 'life_years', 'rate_percent', 'business_percent', 'opening_accum', 'opening_year']
const V_NUMBERS = ['seat_count', 'fuel_norm', 'odometer_km']
const TEXTS = ['code', 'name', 'category_id', 'kind', 'unit_code', 'location', 'uom', 'brand', 'model', 'serial_no', 'country', 'origin', 'funding',
  'acquired_date', 'in_use_date', 'dep_mode', 'status', 'status_note', 'note']
const V_TEXTS = ['plate_number', 'vin', 'engine_no', 'dk_expiry', 'tnds_expiry', 'vc_expiry']

export function AssetForm({ asset, cats, people, defaultOrigin = 'so_cu', onClose, onSaved }: {
  asset: Asset | null; cats: Category[]; people: Person[]; defaultOrigin?: Origin; onClose: () => void; onSaved: (id: string) => void
}) {
  const [f, setF] = useState<F>(() => {
    const init: F = {}
    const src = (asset ?? { origin: defaultOrigin, funding: 'nsnn', dep_mode: 'hao_mon', status: 'dang_dung', quantity: 1, business_percent: 0,
      in_use_date: defaultOrigin === 'so_cu' ? '' : isoToday() }) as Record<string, unknown>
    for (const k of [...TEXTS, ...NUMBERS, ...V_TEXTS, ...V_NUMBERS]) init[k] = s(src[k])
    init.is_transition = asset?.is_transition ? '1' : ''
    init.holder_employee_id = ''
    init.decision_no = ''
    return init
  })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const cat = cats.find(c => c.id === f.category_id)
  const set = (k: string, v: string) => setF(p => ({ ...p, [k]: v }))
  const inp = (k: string, type = 'text', extra: Record<string, unknown> = {}) =>
    <Input type={type} value={f[k]} onChange={e => set(k, e.target.value)} {...(NUMBERS.includes(k) || V_NUMBERS.includes(k) ? { inputMode: 'decimal' as const } : {})} {...extra} />
  const sel = (k: string, opts: [string, string][], empty?: string) => (
    <Select value={f[k]} onChange={e => set(k, e.target.value)}>
      {empty !== undefined && <option value="">{empty}</option>}
      {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </Select>
  )

  const chooseCat = (id: string) => {
    const c = cats.find(x => x.id === id)
    if (!c) { set('category_id', ''); return }
    setF(p => ({ ...p, category_id: id, kind: c.kind, uom: c.uom, unit_code: c.default_unit ?? p.unit_code, life_years: s(c.life_years), rate_percent: s(c.rate_percent),
      dep_mode: c.kind === 'ccdc' || c.code === 'QSDD' ? 'khong_tinh' : p.dep_mode === 'khong_tinh' ? 'hao_mon' : p.dep_mode }))
  }
  const chooseMode = (m: string) => setF(p => ({ ...p, dep_mode: m,
    life_years: m === 'khau_hao' ? '' : p.dep_mode === 'khau_hao' ? s(cat?.life_years) : p.life_years, rate_percent: m === 'khau_hao' ? '' : p.rate_percent || s(cat?.rate_percent) }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    if (!cat) { setErr('Chọn loại tài sản.'); return }
    const p: Record<string, unknown> = { id: asset?.id ?? null, is_transition: f.is_transition === '1', decision_no: f.decision_no || null }
    for (const k of TEXTS) p[k] = f[k].trim() || null
    for (const k of NUMBERS) {
      const v = num(f[k])
      if (Number.isNaN(v)) { setErr('Có ô số nhập chưa đúng.'); return }
      p[k] = v
    }
    if (!asset) p.holder_employee_id = f.holder_employee_id || null
    if (cat.is_vehicle) {
      const v: Record<string, unknown> = {}
      for (const k of V_TEXTS) v[k] = f[k].trim() || null
      for (const k of V_NUMBERS) {
        const x = num(f[k])
        if (Number.isNaN(x)) { setErr('Có ô số nhập chưa đúng.'); return }
        v[k] = x
      }
      p.vehicle = v
    }
    setBusy(true)
    try { onSaved(await saveAsset(p)) }
    catch (x) { setErr(assetError(x)) }
    finally { setBusy(false) }
  }

  const groups = [...new Set(cats.map(c => c.group_name))]
  const ccdc = f.kind === 'ccdc'
  const cost = num(f.original_cost)
  return (
    <Modal title={asset ? `Sửa ${asset.code}` : f.origin === 'so_cu' ? 'Thêm tài sản đã có trên sổ' : 'Ghi tăng tài sản'} onClose={onClose}
      footer={<><Button variant="outline" onClick={onClose}>Đóng</Button><Button type="submit" form="asset-form" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu hồ sơ'}</Button></>}>
      <form id="asset-form" onSubmit={submit} className="space-y-5">
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Loại tài sản" required full>
            <Select value={f.category_id} onChange={e => chooseCat(e.target.value)}>
              <option value="">Chọn loại</option>
              {groups.map(g => <optgroup key={g} label={g}>{cats.filter(c => c.group_name === g && (c.is_active || c.id === f.category_id)).map(c => <option key={c.id} value={c.id}>{c.code} – {c.name}</option>)}</optgroup>)}
            </Select>
          </Field>
          <Field label="Tên tài sản" required full>{inp('name', 'text', { required: true, maxLength: 250 })}</Field>
          <Field label="Mã tài sản" hint={asset ? undefined : 'Để trống: tự sinh theo loại'}>{inp('code')}</Field>
          <Field label="Phân loại sổ sách">{sel('kind', Object.entries(KIND_LABEL) as [AssetKind, string][])}</Field>
          <Field label="Phòng quản lý" required>{sel('unit_code', UNITS.map(u => [u, UNIT_LABEL[u]]), 'Theo loại tài sản')}</Field>
          <Field label="Vị trí">{inp('location', 'text', { placeholder: 'VD Phòng họp tầng 2' })}</Field>
          {!asset && (
            <Field label="Người giữ, lái xe phụ trách">
              <Select value={f.holder_employee_id} onChange={e => set('holder_employee_id', e.target.value)}>
                <option value="">Chưa giao</option>
                {people.map(p => <option key={p.employee_id} value={p.employee_id}>{p.ho_ten}{p.dept_name ? ` – ${p.dept_name}` : ''}</option>)}
              </Select>
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Số lượng">{inp('quantity')}</Field>
            <Field label="Đơn vị tính">{inp('uom')}</Field>
          </div>
        </div>

        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">Nguồn gốc và nguyên giá</legend>
          <Field label="Hình thức">{sel('origin', Object.entries(ORIGIN_LABEL))}</Field>
          <Field label="Nguồn hình thành">{sel('funding', Object.entries(FUNDING_LABEL))}</Field>
          <Field label="Nguyên giá (đồng)" required hint={cost ? `${cost.toLocaleString('vi-VN')} đồng, tổng cả số lượng` : 'Tổng nguyên giá cả số lượng'}>{inp('original_cost', 'text', { required: true })}</Field>
          {!asset && f.origin !== 'so_cu' && <Field label="Số quyết định, hoá đơn">{inp('decision_no')}</Field>}
          <Field label="Ngày mua, nhận">{inp('acquired_date', 'date')}</Field>
          <Field label="Ngày đưa vào sử dụng">{inp('in_use_date', 'date')}</Field>
          <Field label="Hãng">{inp('brand')}</Field>
          <Field label="Model, dòng xe">{inp('model')}</Field>
          <Field label="Số seri">{inp('serial_no')}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nước sản xuất">{inp('country')}</Field>
            <Field label="Năm sản xuất">{inp('made_year')}</Field>
          </div>
        </fieldset>

        {cat?.is_vehicle && (
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Thông tin xe</legend>
            <Field label="Biển kiểm soát" required hint={asset?.vehicle_id ? 'Đã nối với danh mục xe bên Vận tải' : 'Trùng biển số với xe bên Vận tải thì tự nối'}>{inp('plate_number', 'text', { placeholder: '29A-123.45' })}</Field>
            <Field label="Số chỗ">{inp('seat_count')}</Field>
            <Field label="Số khung">{inp('vin')}</Field>
            <Field label="Số máy">{inp('engine_no')}</Field>
            <Field label="Hạn đăng kiểm">{inp('dk_expiry', 'date')}</Field>
            <Field label="Hạn bảo hiểm TNDS">{inp('tnds_expiry', 'date')}</Field>
            <Field label="Hạn bảo hiểm vật chất">{inp('vc_expiry', 'date')}</Field>
            <Field label="Định mức (lít/100 km)">{inp('fuel_norm')}</Field>
            <Field label="Số km hiện tại">{inp('odometer_km')}</Field>
          </fieldset>
        )}

        {!ccdc && (
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">Hao mòn, khấu hao</legend>
            <Field label="Chế độ tính" full hint="Đơn vị tự bảo đảm chi thường xuyên và chi đầu tư: điểm a khoản 2 Điều 11 TT 141/2025 yêu cầu trích khấu hao, trừ khi giá dịch vụ không gồm khấu hao. Kế toán quyết định.">
              <Select value={f.dep_mode} onChange={e => chooseMode(e.target.value)}>{Object.entries(DEP_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
            </Field>
            {f.dep_mode !== 'khong_tinh' && <>
              <Field label={f.dep_mode === 'khau_hao' ? 'Số năm trích khấu hao' : 'Thời gian sử dụng (năm)'} required
                hint={f.dep_mode === 'khau_hao' ? 'Kế toán nhập theo khung áp dụng cho doanh nghiệp' : cat?.legal_ref ?? undefined}>{inp('life_years')}</Field>
              {f.dep_mode !== 'khau_hao' && <Field label="Tỷ lệ hao mòn (%/năm)" required>{inp('rate_percent')}</Field>}
              {f.dep_mode === 'hon_hop' && <Field label="Phần dùng cho kinh doanh (%)" hint="Khoản 2 Điều 15: theo thời gian, tần suất hoặc khối lượng sử dụng">{inp('business_percent')}</Field>}
              <Field label="Hao mòn luỹ kế trên sổ (đồng)" hint="Bắt buộc với tài sản dùng từ năm trước">{inp('opening_accum')}</Field>
              <Field label="Tính đến 31/12 năm">{inp('opening_year', 'text', { placeholder: '2025' })}</Field>
              {f.dep_mode !== 'khau_hao' && (
                <label className="flex items-start gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" className="mt-1" checked={f.is_transition === '1'} onChange={e => set('is_transition', e.target.checked ? '1' : '')} />
                  <span>Thời gian sử dụng thay đổi so với Thông tư 23/2023: chia đều giá trị còn lại cho số năm còn lại (khoản 1 Điều 18)</span>
                </label>
              )}
            </>}
          </fieldset>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {asset && <Field label="Tình trạng">{sel('status', Object.entries(STATUS_LABEL).filter(([k]) => k !== 'da_giam'))}</Field>}
          {asset && <Field label="Ghi chú tình trạng">{inp('status_note')}</Field>}
          <Field label="Ghi chú" full><Textarea rows={2} value={f.note} onChange={e => set('note', e.target.value)} /></Field>
        </div>
      </form>
    </Modal>
  )
}
