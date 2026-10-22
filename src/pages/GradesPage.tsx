import { useEffect, useMemo, useState } from 'react'
import { Layers, Pencil, Plus, Trash2, Wand2 } from 'lucide-react'
import { TableRowSkeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { deleteSalaryGrades, listSalaryGrades, upsertSalaryGrades } from '@/lib/api'
import type { SalaryGrade } from '@/lib/types'

/**
 * v0.32.0 — Quản lý hệ thống ngạch – bậc – hệ số (RULE-02).
 * Chỉ admin_he_thong (RLS grades_admin_write). Mọi thay đổi được trigger audit ghi.
 */

interface NgachGroup {
  ngach_code: string
  ngach_name: string
  grades: SalaryGrade[]
}

interface FormState {
  ngach_code: string
  ngach_name: string
  chu_ky_nang_bac_nam: number
  thoi_gian_cho_thang: number
  he_so: number[]
}

const EMPTY_FORM: FormState = {
  ngach_code: '', ngach_name: '', chu_ky_nang_bac_nam: 3, thoi_gian_cho_thang: 36, he_so: [0],
}

/** Mẫu có sẵn — Bảng 2 NĐ 204/2004/NĐ-CP, chuyên gia cao cấp/ngạch A3.1. */
const PRESETS: { label: string; form: FormState }[] = [
  {
    label: 'Chuyên viên cao cấp (01.001)',
    form: {
      ngach_code: '01.001',
      ngach_name: 'Chuyên viên cao cấp',
      chu_ky_nang_bac_nam: 3,
      thoi_gian_cho_thang: 36,
      he_so: [6.20, 6.56, 6.92, 7.28, 7.64, 8.00],
    },
  },
]

const MAX_BAC = 12

export default function GradesPage() {
  const [grades, setGrades] = useState<SalaryGrade[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openForm, setOpenForm] = useState(false)
  /** ngach_code đang sửa; null = thêm ngạch mới. */
  const [editCode, setEditCode] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [submitting, setSubmitting] = useState(false)
  // Công cụ sinh nhanh dãy hệ số
  const [gen, setGen] = useState({ start: 0, step: 0, count: 1 })

  const reload = async () => {
    setLoading(true); setError(null)
    try {
      setGrades(await listSalaryGrades())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được bảng ngạch bậc.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { reload() }, [])

  const groups = useMemo<NgachGroup[]>(() => {
    const map = new Map<string, NgachGroup>()
    for (const g of grades) {
      const cur = map.get(g.ngach_code) ?? { ngach_code: g.ngach_code, ngach_name: g.ngach_name, grades: [] }
      cur.grades.push(g)
      map.set(g.ngach_code, cur)
    }
    for (const grp of map.values()) grp.grades.sort((a, b) => a.bac - b.bac)
    return [...map.values()].sort((a, b) => a.ngach_code.localeCompare(b.ngach_code))
  }, [grades])

  const existingCodes = useMemo(() => new Set(groups.map(g => g.ngach_code)), [groups])

  const onAdd = (preset?: FormState) => {
    setEditCode(null)
    setForm(preset ? { ...preset, he_so: [...preset.he_so] } : EMPTY_FORM)
    setError(null)
    setOpenForm(true)
  }

  const onEdit = (grp: NgachGroup) => {
    const last = grp.grades[grp.grades.length - 1]
    setEditCode(grp.ngach_code)
    setForm({
      ngach_code: grp.ngach_code,
      ngach_name: grp.ngach_name,
      chu_ky_nang_bac_nam: last?.chu_ky_nang_bac_nam ?? 3,
      thoi_gian_cho_thang: grp.grades.find(g => g.is_bac_cuoi)?.thoi_gian_cho_thang ?? 0,
      he_so: grp.grades.map(g => Number(g.he_so)),
    })
    setError(null)
    setOpenForm(true)
  }

  const onDelete = async (grp: NgachGroup) => {
    if (!confirm(`Xoá toàn bộ ngạch ${grp.ngach_code} – ${grp.ngach_name} (${grp.grades.length} bậc)?`)) return
    setError(null)
    try {
      await deleteSalaryGrades(grp.grades.map(g => g.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Xoá ngạch thất bại.')
    }
    await reload()
  }

  const setHeSo = (idx: number, v: number) =>
    setForm(f => ({ ...f, he_so: f.he_so.map((x, i) => (i === idx ? v : x)) }))

  const addBac = () =>
    setForm(f => (f.he_so.length >= MAX_BAC ? f : { ...f, he_so: [...f.he_so, 0] }))

  const removeLastBac = () =>
    setForm(f => (f.he_so.length <= 1 ? f : { ...f, he_so: f.he_so.slice(0, -1) }))

  const applyGen = () => {
    const count = Math.min(MAX_BAC, Math.max(1, Math.floor(gen.count)))
    setForm(f => ({
      ...f,
      he_so: Array.from({ length: count }, (_, i) => Math.round((gen.start + gen.step * i) * 100) / 100),
    }))
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true); setError(null)
    try {
      const code = form.ngach_code.trim()
      const name = form.ngach_name.trim()
      if (!code) throw new Error('Mã ngạch là bắt buộc.')
      if (code.length > 20) throw new Error('Mã ngạch tối đa 20 ký tự.')
      if (!name) throw new Error('Tên ngạch là bắt buộc.')
      if (!editCode && existingCodes.has(code)) {
        throw new Error(`Mã ngạch ${code} đã tồn tại — hãy dùng nút Sửa.`)
      }
      if (form.he_so.length < 1 || form.he_so.length > MAX_BAC) {
        throw new Error(`Số bậc phải từ 1 đến ${MAX_BAC}.`)
      }
      form.he_so.forEach((h, i) => {
        if (!(h > 0) || h >= 1000) throw new Error(`Hệ số bậc ${i + 1} không hợp lệ.`)
      })
      for (let i = 1; i < form.he_so.length; i++) {
        if (form.he_so[i] <= form.he_so[i - 1]) {
          if (!confirm(`Hệ số bậc ${i + 1} không lớn hơn bậc ${i}. Vẫn lưu?`)) {
            setSubmitting(false); return
          }
          break
        }
      }

      const last = form.he_so.length
      await upsertSalaryGrades(form.he_so.map((h, i) => ({
        ngach_code: code,
        ngach_name: name,
        bac: i + 1,
        he_so: h,
        is_bac_cuoi: i + 1 === last,
        thoi_gian_cho_thang: i + 1 === last ? form.thoi_gian_cho_thang : 0,
        chu_ky_nang_bac_nam: form.chu_ky_nang_bac_nam,
      })))

      // Sửa ngạch mà giảm số bậc → xoá các bậc thừa (FK chặn nếu đang có NV dùng)
      if (editCode) {
        const extra = grades.filter(g => g.ngach_code === editCode && g.bac > last).map(g => g.id)
        await deleteSalaryGrades(extra)
      }

      setOpenForm(false)
      setEditCode(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lưu ngạch thất bại.')
    } finally {
      setSubmitting(false)
      await reload()
    }
  }

  const fmtHs = (n: number) => Number(n).toFixed(2)

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Layers className="h-6 w-6 text-primary" /> Ngạch – bậc lương
          </h1>
          <p className="text-sm text-muted-foreground">
            RULE-02: bảng hệ số dùng khi gán ngạch/bậc cho nhân viên, tính lương và nâng bậc.
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {PRESETS.filter(p => !existingCodes.has(p.form.ngach_code)).map(p => (
            <Button key={p.form.ngach_code} variant="outline" onClick={() => onAdd(p.form)}>
              <Wand2 className="h-4 w-4 mr-1" /> Thêm {p.label}
            </Button>
          ))}
          <Button onClick={() => onAdd()}>
            <Plus className="h-4 w-4 mr-1" /> Thêm ngạch
          </Button>
        </div>
      </div>

      {error && !openForm && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Mã ngạch</TableHead>
            <TableHead>Tên ngạch</TableHead>
            <TableHead className="text-right">Số bậc</TableHead>
            <TableHead>Hệ số (bậc 1 → bậc cuối)</TableHead>
            <TableHead className="text-right">Chu kỳ nâng bậc</TableHead>
            <TableHead className="text-right">Chờ bậc cuối</TableHead>
            <TableHead className="w-24"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <TableRowSkeleton cols={7} rows={5} />
          ) : groups.length === 0 ? (
            <TableEmpty colSpan={7} />
          ) : groups.map(grp => {
            const last = grp.grades[grp.grades.length - 1]
            return (
              <TableRow key={grp.ngach_code}>
                <TableCell className="font-mono text-xs whitespace-nowrap">{grp.ngach_code}</TableCell>
                <TableCell className="font-medium">{grp.ngach_name}</TableCell>
                <TableCell className="text-right">{grp.grades.length}</TableCell>
                <TableCell className="font-mono text-xs">
                  <div className="flex flex-wrap gap-1">
                    {grp.grades.map(g => (
                      <Badge key={g.id} variant={g.is_bac_cuoi ? 'success' : 'secondary'} title={`Bậc ${g.bac}`}>
                        {g.bac}: {fmtHs(g.he_so)}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">{last?.chu_ky_nang_bac_nam ?? '—'} năm</TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {grp.grades.find(g => g.is_bac_cuoi)?.thoi_gian_cho_thang ?? 0} tháng
                </TableCell>
                <TableCell>
                  <div className="flex gap-1 justify-end">
                    <Button variant="outline" size="sm" onClick={() => onEdit(grp)} title="Sửa ngạch">
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => onDelete(grp)} title="Xoá ngạch">
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>

      <Dialog open={openForm} onOpenChange={setOpenForm}>
        <DialogContent onClose={() => setOpenForm(false)} className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-primary" />
              {editCode ? `Sửa ngạch ${editCode}` : 'Thêm ngạch lương'}
            </DialogTitle>
            <DialogDescription>
              {editCode
                ? 'Đổi hệ số chỉ ảnh hưởng bảng lương tính từ nay; bảng lương đã tính giữ nguyên snapshot. Không xoá được bậc đang có nhân viên dùng.'
                : 'Bậc cuối được đánh dấu tự động; thời gian chờ chỉ áp cho bậc cuối (tính thâm niên vượt khung).'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={onSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="space-y-2">
                <Label htmlFor="ngach_code">Mã ngạch *</Label>
                <Input id="ngach_code" value={form.ngach_code} maxLength={20} disabled={!!editCode}
                  placeholder="vd 01.001"
                  onChange={e => setForm({ ...form, ngach_code: e.target.value })} required />
              </div>
              <div className="space-y-2 md:col-span-3">
                <Label htmlFor="ngach_name">Tên ngạch *</Label>
                <Input id="ngach_name" value={form.ngach_name} maxLength={100}
                  placeholder="vd Chuyên viên cao cấp"
                  onChange={e => setForm({ ...form, ngach_name: e.target.value })} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="chu_ky">Chu kỳ nâng bậc (năm)</Label>
                <Input id="chu_ky" type="number" min={1} max={10} value={form.chu_ky_nang_bac_nam}
                  onChange={e => setForm({ ...form, chu_ky_nang_bac_nam: Number(e.target.value) })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cho">Chờ bậc cuối (tháng)</Label>
                <Input id="cho" type="number" min={0} max={120} value={form.thoi_gian_cho_thang}
                  onChange={e => setForm({ ...form, thoi_gian_cho_thang: Number(e.target.value) })} />
              </div>
            </div>

            <div className="rounded-md border p-3 space-y-2">
              <div className="text-sm font-medium flex items-center gap-1">
                <Wand2 className="h-4 w-4" /> Sinh nhanh dãy hệ số (cách đều)
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 items-end">
                <div className="space-y-1">
                  <Label className="text-xs">Hệ số bậc 1</Label>
                  <Input type="number" step="0.01" min={0} value={gen.start}
                    onChange={e => setGen({ ...gen, start: Number(e.target.value) })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Bước tăng</Label>
                  <Input type="number" step="0.01" min={0} value={gen.step}
                    onChange={e => setGen({ ...gen, step: Number(e.target.value) })} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Số bậc</Label>
                  <Input type="number" min={1} max={MAX_BAC} value={gen.count}
                    onChange={e => setGen({ ...gen, count: Number(e.target.value) })} />
                </div>
                <Button type="button" variant="outline" onClick={applyGen}>Áp dụng</Button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Hệ số từng bậc ({form.he_so.length} bậc)</Label>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={removeLastBac}
                    disabled={form.he_so.length <= 1}>− Bớt bậc</Button>
                  <Button type="button" variant="outline" size="sm" onClick={addBac}
                    disabled={form.he_so.length >= MAX_BAC}>+ Thêm bậc</Button>
                </div>
              </div>
              <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
                {form.he_so.map((h, i) => (
                  <div key={i} className="space-y-1">
                    <Label className="text-xs text-muted-foreground">
                      Bậc {i + 1}{i === form.he_so.length - 1 ? ' (cuối)' : ''}
                    </Label>
                    <Input type="number" step="0.01" min={0} value={h}
                      onChange={e => setHeSo(i, Number(e.target.value))} />
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpenForm(false)}>Huỷ</Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Đang lưu...' : (editCode ? 'Lưu thay đổi' : 'Tạo ngạch')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
