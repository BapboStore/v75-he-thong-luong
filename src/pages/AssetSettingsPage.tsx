/** Module 10 — Tài sản › Phân quyền & loại tài sản. Cấp vai trò: admin hệ thống. Danh mục loại: Quản trị tài sản. */
import { useCallback, useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AssetGate, Field, Modal, Tabs } from '@/components/assets/common'
import { useAuth } from '@/contexts/AuthContext'
import {
  KIND_LABEL, ROLE_LABEL, UNITS, UNIT_FULL, UNIT_LABEL, addRole, assetError, hasRole, invalidateAssetAccess, listCategories, listPeople, listRoles, num, numText, removeRole, saveCategory, useAssetAccess,
  type AssetRole, type Category, type Person, type RoleRow, type UnitCode,
} from '@/lib/assets'

const ROLE_DESC: Record<AssetRole, string> = {
  bgd: 'Xem toàn bộ, duyệt ghi giảm và đổi nguyên giá, khoá kỳ kiểm kê.', quan_tri: 'Lập hồ sơ, ghi tăng, tính hao mòn, mở đợt kiểm kê, xử lý chênh lệch.',
  truong_phong: 'Theo dõi tài sản phòng mình, đề xuất điều chuyển và ghi giảm, ký chốt kiểm kê.', can_bo: 'Theo dõi tài sản phòng mình, bàn giao, cập nhật tình trạng. Không ký.',
}
const needsUnit = (r: AssetRole) => r === 'truong_phong' || r === 'can_bo'

export default function AssetSettingsPage() {
  const { profile } = useAuth()
  const access = useAssetAccess(profile?.user.id)
  const staff = !!access && (access.is_admin || access.roles.length > 0)
  const admin = !!access?.is_admin, kt = hasRole(access, 'quan_tri')
  const [tab, setTab] = useState<'roles' | 'cats'>('roles')
  const [roles, setRoles] = useState<RoleRow[]>([])
  const [cats, setCats] = useState<Category[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState<{ user: string; role: AssetRole; unit: string }>({ user: '', role: 'truong_phong', unit: '' })
  const [edit, setEdit] = useState<{ id: string | null; v: Record<string, string> } | null>(null)

  const load = useCallback(async () => {
    try { const [r, c, p] = await Promise.all([listRoles(), listCategories(), listPeople()]); setRoles(r); setCats(c); setPeople(p) } catch (e) { setErr(assetError(e)) }
  }, [])
  useEffect(() => { if (staff) void load() }, [staff, load])
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null)
    try { await fn(); invalidateAssetAccess(); await load(); return true } catch (e) { setErr(assetError(e)); return false } finally { setBusy(false) }
  }
  const openCat = (c: Category | null) => { setErr(null); setEdit({ id: c?.id ?? null, v: {
    code: c?.code ?? '', name: c?.name ?? '', group_name: c?.group_name ?? '', kind: c?.kind ?? 'tscd_hh', default_unit: c?.default_unit ?? '', uom: c?.uom ?? 'Cái', life_years: numText(c?.life_years),
    rate_percent: numText(c?.rate_percent), legal_ref: c?.legal_ref ?? '', is_vehicle: c?.is_vehicle ? '1' : '', needs_tech: c?.needs_tech ? '1' : '', is_active: c && !c.is_active ? '' : '1' } }) }
  const saveCat = async () => {
    if (!edit) return
    const v = edit.v, life = num(v.life_years), rate = num(v.rate_percent)
    if (!v.code.trim() || !v.name.trim() || !v.group_name.trim() || Number.isNaN(life) || Number.isNaN(rate)) { setErr('Điền đủ mã, tên, nhóm; số năm và tỷ lệ phải là số.'); return }
    if (await run(() => saveCategory(edit.id, { code: v.code.trim().toUpperCase(), name: v.name.trim(), group_name: v.group_name.trim(), kind: v.kind as Category['kind'], default_unit: (v.default_unit || null) as UnitCode | null,
      uom: v.uom.trim() || 'Cái', life_years: life, rate_percent: rate, legal_ref: v.legal_ref.trim() || null, is_vehicle: !!v.is_vehicle, needs_tech: !!v.needs_tech, is_active: !!v.is_active }))) setEdit(null)
  }
  const set = (k: string, x: string) => setEdit(e => e && { ...e, v: { ...e.v, [k]: x } })
  const missing = [!roles.some(r => r.role === 'bgd') && 'Ban Giám đốc', ...UNITS.filter(u => !roles.some(r => r.role === 'truong_phong' && r.unit_code === u)).map(u => `Trưởng ${UNIT_LABEL[u]}`)].filter(Boolean)

  return (
    <AssetGate access={access}>
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Phân quyền & loại tài sản</h1>
        <Tabs items={[['roles', 'Phân quyền'], ['cats', `Loại tài sản (${cats.length})`]]} value={tab} onChange={setTab} />
        {err && !edit && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        {tab === 'roles' && <>
          {missing.length > 0 && <Alert variant="warning"><AlertDescription>Chưa cấp vai trò: {missing.join(', ')}. Thiếu các vai trò này thì không ký chốt, khoá kỳ kiểm kê được.</AlertDescription></Alert>}
          {admin ? (
            <form className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-4" onSubmit={e => { e.preventDefault(); void run(() => addRole(f.user, f.role, needsUnit(f.role) ? f.unit as UnitCode : null)).then(ok => { if (ok) setF(p => ({ ...p, user: '' })) }) }}>
              <Field label="Tài khoản"><Select required value={f.user} onChange={e => setF({ ...f, user: e.target.value })}><option value="">Chọn người</option>{people.filter(p => p.user_id).map(p => <option key={p.employee_id} value={p.user_id!}>{p.ho_ten}{p.dept_name ? ` – ${p.dept_name}` : ''}</option>)}</Select></Field>
              <Field label="Vai trò"><Select value={f.role} onChange={e => setF({ ...f, role: e.target.value as AssetRole })}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              {needsUnit(f.role) ? <Field label="Phòng"><Select required value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })}><option value="">Chọn phòng</option>{UNITS.map(u => <option key={u} value={u}>{UNIT_FULL[u]}</option>)}</Select></Field> : <span />}
              <Button type="submit" disabled={busy}>Cấp vai trò</Button>
              <p className="text-xs text-muted-foreground sm:col-span-4">{ROLE_DESC[f.role]} Một người có thể giữ nhiều vai trò. Menu của người đó cập nhật ở lần mở trang tiếp theo.</p>
            </form>) : <p className="text-sm text-muted-foreground">Chỉ quản trị hệ thống cấp hoặc thu hồi vai trò.</p>}
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Họ tên</TableHead><TableHead>Phòng ban nhân sự</TableHead><TableHead>Vai trò tài sản</TableHead><TableHead>Phạm vi</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {!roles.length && <TableEmpty colSpan={5}>Chưa cấp vai trò cho ai. Quản trị hệ thống mặc định làm được phần Quản trị tài sản, không ký thay.</TableEmpty>}
              {roles.map(r => <TableRow key={r.id}><TableCell className="font-medium">{r.ho_ten}</TableCell><TableCell>{r.dept_name}</TableCell><TableCell>{ROLE_LABEL[r.role]}</TableCell><TableCell>{r.unit_code ? UNIT_LABEL[r.unit_code] : 'Toàn Trung tâm'}</TableCell>
                <TableCell className="text-right">{admin && <Button size="icon" variant="ghost" aria-label={`Thu hồi vai trò của ${r.ho_ten}`} disabled={busy} onClick={() => { if (window.confirm(`Thu hồi vai trò ${ROLE_LABEL[r.role]} của ${r.ho_ten}?`)) void run(() => removeRole(r.id)) }}><Trash2 className="h-4 w-4" /></Button>}</TableCell></TableRow>)}
            </TableBody></Table></div>
        </>}
        {tab === 'cats' && <>
          <div className="flex flex-wrap items-center gap-2"><p className="mr-auto text-sm text-muted-foreground">Số năm và tỷ lệ mặc định theo Phụ lục I Thông tư 141/2025/TT-BTC. Sửa ở đây không đổi tài sản đã nhập.</p>{kt && <Button onClick={() => openCat(null)}>Thêm loại</Button>}</div>
          <div className="overflow-x-auto rounded-lg border"><Table>
            <TableHeader><TableRow><TableHead>Mã</TableHead><TableHead>Tên loại</TableHead><TableHead>Phân loại</TableHead><TableHead>Phòng</TableHead><TableHead className="text-right">Năm</TableHead><TableHead className="text-right">Tỷ lệ %</TableHead><TableHead>Căn cứ</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>{cats.map(c => <TableRow key={c.id} className={c.is_active ? '' : 'opacity-50'}><TableCell className="font-medium">{c.code}</TableCell><TableCell>{c.name}<div className="text-xs text-muted-foreground">{c.group_name}{!c.is_active && ', ngừng dùng'}</div></TableCell><TableCell>{KIND_LABEL[c.kind]}</TableCell><TableCell>{c.default_unit ? UNIT_LABEL[c.default_unit] : '–'}</TableCell>
              <TableCell className="text-right tabular-nums">{c.life_years}</TableCell><TableCell className="text-right tabular-nums">{c.rate_percent}</TableCell><TableCell className="text-xs text-muted-foreground">{c.legal_ref}</TableCell><TableCell>{kt && <Button size="sm" variant="ghost" onClick={() => openCat(c)}>Sửa</Button>}</TableCell></TableRow>)}</TableBody></Table></div>
        </>}
      </div>
      {edit && (
        <Modal width="max-w-xl" title={edit.id ? 'Sửa loại tài sản' : 'Thêm loại tài sản'} onClose={() => setEdit(null)} footer={<><Button variant="outline" onClick={() => setEdit(null)}>Đóng</Button><Button disabled={busy} onClick={() => void saveCat()}>Lưu</Button></>}>
          {err && <Alert variant="destructive" className="mb-3"><AlertDescription>{err}</AlertDescription></Alert>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Mã loại" required hint="Chữ in hoa và số, dùng để sinh mã tài sản"><Input value={edit.v.code} onChange={e => set('code', e.target.value)} /></Field>
            <Field label="Nhóm" required><Input list="asset-groups" value={edit.v.group_name} onChange={e => set('group_name', e.target.value)} /><datalist id="asset-groups">{[...new Set(cats.map(c => c.group_name))].map(g => <option key={g} value={g} />)}</datalist></Field>
            <Field label="Tên loại" required full><Input value={edit.v.name} onChange={e => set('name', e.target.value)} /></Field>
            <Field label="Phân loại"><Select value={edit.v.kind} onChange={e => set('kind', e.target.value)}>{Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="Phòng mặc định"><Select value={edit.v.default_unit} onChange={e => set('default_unit', e.target.value)}><option value="">Không đặt</option>{UNITS.map(u => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}</Select></Field>
            <Field label="Số năm sử dụng"><Input inputMode="decimal" value={edit.v.life_years} onChange={e => set('life_years', e.target.value)} /></Field>
            <Field label="Tỷ lệ hao mòn (%/năm)"><Input inputMode="decimal" value={edit.v.rate_percent} onChange={e => set('rate_percent', e.target.value)} /></Field>
            <Field label="Đơn vị tính"><Input value={edit.v.uom} onChange={e => set('uom', e.target.value)} /></Field>
            <Field label="Căn cứ"><Input value={edit.v.legal_ref} onChange={e => set('legal_ref', e.target.value)} /></Field>
            {([['is_vehicle', 'Là xe ô tô (bắt buộc biển số, số km)'], ['needs_tech', 'Cần KT-DV kết luận khi hỏng'], ['is_active', 'Đang dùng']] as const).map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!edit.v[k]} onChange={e => set(k, e.target.checked ? '1' : '')} />{l}</label>)}
          </div>
        </Modal>)}
    </AssetGate>
  )
}
