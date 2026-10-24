/**
 * TMS — bảng + form dùng chung cho các tab danh mục (v0.43).
 * Mỗi tab khai báo trường (FieldDef) và cột (ColumnDef); thành phần này lo
 * tải danh sách, tìm kiếm, lọc, thêm/sửa, xoá mềm. Quyền thật do RLS chặn —
 * cờ canCreate/canEdit chỉ để ẩn nút.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { TableRowSkeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { listRows, saveRow, softDeleteRow, tmsErrorText, type CatalogTable, type Option, type Row } from '@/lib/tms'
import { cn } from '@/lib/utils'

export type Form = Record<string, string>

export interface FieldDef {
  key: string
  label: string
  type?: 'text' | 'number' | 'date' | 'select' | 'textarea'
  options?: Option[] | ((f: Form) => Option[])
  required?: boolean | ((f: Form) => boolean)
  show?: (f: Form) => boolean
  readOnly?: (f: Form, isEdit: boolean) => boolean
  placeholder?: string
  /** Chiếm cả 2 cột trong form. */
  full?: boolean
  /** Viết HOA khi lưu (mã). */
  upper?: boolean
  hint?: string
}

export interface ColumnDef {
  key: string
  label: string
  render?: (row: Row) => ReactNode
  className?: string
}

export interface FilterDef { key: string; label: string; options: Option[] }

interface Props {
  table: CatalogTable
  fields: FieldDef[]
  columns: ColumnDef[]
  /** Giá trị mặc định khi thêm mới (nhận danh sách hiện có để sinh mã). */
  defaults: (rows: Row[]) => Form
  canCreate: boolean
  canEdit: (row: Row) => boolean
  canDelete?: (row: Row) => boolean
  searchKeys: string[]
  filters?: FilterDef[]
  /** Kiểm tra/biến đổi payload trước khi lưu; trả chuỗi = lỗi. */
  beforeSave?: (payload: Record<string, unknown>, form: Form, isEdit: boolean) => Record<string, unknown> | string
  rowActions?: (row: Row, reload: () => Promise<void>) => ReactNode
  toolbar?: (reload: () => Promise<void>, rows: Row[]) => ReactNode
  /** Gọi sau mỗi lần tải (tab cha dùng làm danh sách chọn cho tab khác). */
  onLoaded?: (rows: Row[]) => void
  rowClassName?: (row: Row) => string
  entityLabel: string
  formDescription?: string
  /** Đổi giá trị để buộc tải lại từ bên ngoài. */
  reloadKey?: number
}

const toForm = (row: Row, fields: FieldDef[]): Form => {
  const f: Form = { id: row.id }
  for (const fd of fields) {
    const v = row[fd.key]
    f[fd.key] = v === null || v === undefined ? '' : String(v)
  }
  return f
}

const isRequired = (fd: FieldDef, f: Form) => (typeof fd.required === 'function' ? fd.required(f) : !!fd.required)
const optionsOf = (fd: FieldDef, f: Form) => (typeof fd.options === 'function' ? fd.options(f) : fd.options ?? [])

export function CatalogCrud(p: Props) {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [filterVals, setFilterVals] = useState<Record<string, string>>({})
  const [form, setForm] = useState<Form | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const reload = async () => {
    setLoading(true); setError(null)
    try {
      const data = await listRows(p.table)
      setRows(data)
      p.onLoaded?.(data)
    } catch (e) {
      setError(tmsErrorText(e, `Không tải được ${p.entityLabel}.`))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.table, p.reloadKey])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows.filter(r => {
      for (const [k, v] of Object.entries(filterVals)) if (v && String(r[k] ?? '') !== v) return false
      if (!needle) return true
      return p.searchKeys.some(k => String(r[k] ?? '').toLowerCase().includes(needle))
    })
  }, [rows, q, filterVals, p.searchKeys])

  const isEdit = !!form?.id

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form) return
    setFormError(null)
    const payload: Record<string, unknown> = {}
    for (const fd of p.fields) {
      if (fd.show && !fd.show(form)) { payload[fd.key] = null; continue }
      if (fd.readOnly?.(form, isEdit)) continue
      const raw = (form[fd.key] ?? '').trim()
      if (!raw) {
        if (isRequired(fd, form)) { setFormError(`Chưa nhập "${fd.label}".`); return }
        payload[fd.key] = null
        continue
      }
      if (fd.type === 'number') {
        const n = Number(raw.replace(',', '.'))
        if (!Number.isFinite(n)) { setFormError(`"${fd.label}" phải là số.`); return }
        payload[fd.key] = n
      } else {
        payload[fd.key] = fd.upper ? raw.toUpperCase() : raw
      }
    }
    const final = p.beforeSave ? p.beforeSave(payload, form, isEdit) : payload
    if (typeof final === 'string') { setFormError(final); return }
    setSaving(true)
    try {
      await saveRow(p.table, form.id || undefined, final)
      setForm(null)
      await reload()
    } catch (err) {
      setFormError(tmsErrorText(err, 'Lưu thất bại.'))
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (row: Row) => {
    if (!confirm(`Xoá ${p.entityLabel} "${String(row.code ?? '')} ${String(row.name ?? row.full_name ?? '')}"?\nCó thể khôi phục từ nhật ký nếu xoá nhầm.`)) return
    try {
      await softDeleteRow(p.table, row.id)
      await reload()
    } catch (e) {
      setError(tmsErrorText(e, 'Xoá thất bại.'))
    }
  }

  const colCount = p.columns.length + 1

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
          <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm…" className="pl-8" />
        </div>
        {p.filters?.map(f => (
          <Select key={f.key} className="w-auto" value={filterVals[f.key] ?? ''}
            onChange={e => setFilterVals(v => ({ ...v, [f.key]: e.target.value }))}>
            <option value="">{f.label}: tất cả</option>
            {f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        ))}
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {p.toolbar?.(reload, rows)}
          {p.canCreate && (
            <Button onClick={() => { setFormError(null); setForm(p.defaults(rows)) }}>
              <Plus className="mr-1 h-4 w-4" /> Thêm
            </Button>
          )}
        </div>
      </div>

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {p.columns.map(c => <TableHead key={c.key} className={c.className}>{c.label}</TableHead>)}
              <TableHead className="text-right">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <TableRowSkeleton cols={colCount} rows={4} />
              : visible.length === 0 ? <TableEmpty colSpan={colCount} />
              : visible.map(r => (
                <TableRow key={r.id} className={p.rowClassName?.(r)}>
                  {p.columns.map(c => (
                    <TableCell key={c.key} className={c.className}>
                      {c.render ? c.render(r) : String(r[c.key] ?? '—')}
                    </TableCell>
                  ))}
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      {p.rowActions?.(r, reload)}
                      {p.canEdit(r) && (
                        <Button size="sm" variant="outline" title="Sửa"
                          onClick={() => { setFormError(null); setForm(toForm(r, p.fields)) }}>
                          <Pencil className="h-3 w-3" />
                        </Button>
                      )}
                      {p.canDelete?.(r) && (
                        <Button size="sm" variant="outline" title="Xoá" onClick={() => onDelete(r)}>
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
      <div className="text-xs text-muted-foreground">{visible.length} / {rows.length} dòng</div>

      <Dialog open={!!form} onOpenChange={o => { if (!o) setForm(null) }}>
        <DialogContent onClose={() => setForm(null)}>
          <DialogHeader>
            <DialogTitle>{isEdit ? 'Sửa' : 'Thêm'} {p.entityLabel}</DialogTitle>
            {p.formDescription && <DialogDescription>{p.formDescription}</DialogDescription>}
          </DialogHeader>
          {form && (
            <form onSubmit={onSubmit} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {p.fields.filter(fd => !fd.show || fd.show(form)).map(fd => {
                  const ro = fd.readOnly?.(form, isEdit) ?? false
                  const id = `f_${fd.key}`
                  const set = (v: string) => setForm(f => (f ? { ...f, [fd.key]: v } : f))
                  return (
                    <div key={fd.key} className={cn('space-y-1', (fd.full || fd.type === 'textarea') && 'sm:col-span-2')}>
                      <Label htmlFor={id}>{fd.label}{isRequired(fd, form) && ' *'}</Label>
                      {fd.type === 'select' ? (
                        <Select id={id} value={form[fd.key] ?? ''} disabled={ro} onChange={e => set(e.target.value)}>
                          <option value="">—</option>
                          {optionsOf(fd, form).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </Select>
                      ) : fd.type === 'textarea' ? (
                        <Textarea id={id} value={form[fd.key] ?? ''} disabled={ro} rows={2} onChange={e => set(e.target.value)} />
                      ) : (
                        <Input id={id} value={form[fd.key] ?? ''} disabled={ro} placeholder={fd.placeholder}
                          type={fd.type === 'date' ? 'date' : 'text'}
                          inputMode={fd.type === 'number' ? 'decimal' : undefined}
                          onChange={e => set(e.target.value)} />
                      )}
                      {fd.hint && <div className="text-xs text-muted-foreground">{fd.hint}</div>}
                    </div>
                  )
                })}
              </div>
              {formError && <Alert variant="destructive"><AlertDescription>{formError}</AlertDescription></Alert>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForm(null)}>Huỷ</Button>
                <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu'}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
