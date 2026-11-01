/**
 * /bonus — Danh sách chi thưởng lễ, Tết (v0.47, migration 050).
 *
 * - Mỗi đợt chi (Tết Dương lịch, Tết Nguyên đán, 30/4–1/5, 2/9…) có mức mặc
 *   định — mức chi chưa thống nhất nên nhập tay, sửa được từng người.
 * - "Lấy danh sách NV": NV đang làm việc (bỏ phòng Luân chuyển / Nghỉ chờ việc),
 *   không ghi đè dòng đã có. Thêm tay / bỏ từng người.
 * - Chốt danh sách ⇒ DB khoá sửa; NV xem được khoản của mình. Mở chốt = admin.
 * - In (A4 dọc, gom theo phòng, cột ký nhận, số tiền bằng chữ) / Tải Excel.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileSpreadsheet, Gift, Loader2, Lock, LockOpen, Plus, Printer, Save, Trash2, UserPlus, Users, X } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import {
  deleteBonusBatch, deleteBonusItems, listBonusBatches, listBonusItems, listDepartments, listEmployees,
  saveBonusBatch, upsertBonusItems,
} from '@/lib/api'
import { DIP_OPTIONS, EXCLUDED_DEPT_CODES, dipLabel, exportBonusExcel, groupByDept, printBonus, type BonusLine } from '@/lib/bonus'
import { fmtDate } from '@/lib/salaryHistory'
import type { BonusBatch, Department, EmployeeFull } from '@/lib/types'
import { cn, errorText } from '@/lib/utils'

interface Line { id?: string; employee_id: string; department_id: string | null; muc_chi: number; ghi_chu: string }
interface BatchForm { id?: string; ten_dot: string; dip: string; ngay_chi: string; muc_mac_dinh: string; ghi_chu: string }

const vnd = (n: number) => n.toLocaleString('vi-VN')
const EMPTY_FORM: BatchForm = { ten_dot: '', dip: 'tet_duong_lich', ngay_chi: '', muc_mac_dinh: '0', ghi_chu: '' }

export default function BonusPage() {
  const [batches, setBatches] = useState<BonusBatch[]>([])
  const [employees, setEmployees] = useState<EmployeeFull[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [selId, setSelId] = useState<string | null>(null)
  const [lines, setLines] = useState<Line[]>([])
  const [removed, setRemoved] = useState<string[]>([])
  const [dirty, setDirty] = useState(false)
  const [form, setForm] = useState<BatchForm | null>(null)
  const [addEmp, setAddEmp] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  const loadBatches = useCallback(async () => {
    const b = await listBonusBatches()
    setBatches(b)
    setSelId(cur => cur && b.some(x => x.id === cur) ? cur : b[0]?.id ?? null)
  }, [])

  useEffect(() => {
    (async () => {
      try {
        const [e, d] = await Promise.all([listEmployees({}), listDepartments(), loadBatches()])
        setEmployees(e); setDepartments(d)
      } catch (err) { setError(errorText(err, 'Không tải được dữ liệu.')) }
      finally { setLoading(false) }
    })()
  }, [loadBatches])

  const batch = batches.find(b => b.id === selId) ?? null
  const locked = batch?.status === 'approved'

  const loadLines = useCallback(async (id: string) => {
    try {
      const items = await listBonusItems(id)
      setLines(items.map(i => ({ id: i.id, employee_id: i.employee_id, department_id: i.department_id, muc_chi: Number(i.muc_chi) || 0, ghi_chu: i.ghi_chu ?? '' })))
      setRemoved([]); setDirty(false)
    } catch (e) { setError(errorText(e, 'Không tải được danh sách.')) }
  }, [])

  useEffect(() => { if (selId) void loadLines(selId); else setLines([]) }, [selId, loadLines])

  const empMap = useMemo(() => new Map(employees.map(e => [e.id, e])), [employees])
  const deptMap = useMemo(() => new Map(departments.map(d => [d.id, d])), [departments])
  const deptOrder = useMemo(() => new Map(departments.map((d, i) => [d.id, i])), [departments])

  const sortedLines = useMemo(() => [...lines].sort((a, b) =>
    (deptOrder.get(a.department_id ?? '') ?? 999) - (deptOrder.get(b.department_id ?? '') ?? 999)
    || (empMap.get(a.employee_id)?.ho_ten ?? '').localeCompare(empMap.get(b.employee_id)?.ho_ten ?? '', 'vi')), [lines, deptOrder, empMap])

  const printable: BonusLine[] = sortedLines.map(l => {
    const e = empMap.get(l.employee_id)
    return { hoTen: e?.ho_ten ?? '—', chucVu: e?.chuc_vu ?? '', deptName: deptMap.get(l.department_id ?? '')?.name ?? 'Chưa rõ phòng', mucChi: l.muc_chi, ghiChu: l.ghi_chu }
  })
  const summary = groupByDept(printable)

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setError(null); setInfo(null)
    try { await fn() } catch (e) { setError(errorText(e, 'Thao tác thất bại.')) } finally { setBusy(null) }
  }

  const saveForm = () => {
    if (!form || !form.ten_dot.trim()) { setError('Nhập tên đợt chi.'); return }
    void run('form', async () => {
      const b = await saveBonusBatch({
        id: form.id, ten_dot: form.ten_dot.trim(), dip: form.dip, ngay_chi: form.ngay_chi || null,
        muc_mac_dinh: Number(form.muc_mac_dinh) || 0, ghi_chu: form.ghi_chu || null,
      })
      setForm(null); await loadBatches(); setSelId(b.id)
    })
  }

  const patchLine = (empId: string, p: Partial<Line>) => {
    setLines(prev => prev.map(l => (l.employee_id === empId ? { ...l, ...p } : l))); setDirty(true)
  }
  const removeLine = (l: Line) => {
    setLines(prev => prev.filter(x => x.employee_id !== l.employee_id))
    if (l.id) setRemoved(r => [...r, l.id!])
    setDirty(true)
  }
  const addLine = (e: EmployeeFull) => {
    if (lines.some(l => l.employee_id === e.id)) return
    setLines(prev => [...prev, { employee_id: e.id, department_id: e.department_id, muc_chi: Number(batch?.muc_mac_dinh) || 0, ghi_chu: '' }])
    setDirty(true)
  }

  const pullEmployees = () => {
    const excluded = new Set(departments.filter(d => EXCLUDED_DEPT_CODES.includes(d.code)).map(d => d.id))
    const have = new Set(lines.map(l => l.employee_id))
    const add = employees.filter(e => e.status === 'dang_lam_viec' && !excluded.has(e.department_id ?? '') && !have.has(e.id))
    add.forEach(addLine)
    setInfo(add.length ? `Đã thêm ${add.length} nhân viên đang làm việc (bỏ qua phòng Luân chuyển / Nghỉ chờ việc) — bấm Lưu.` : 'Danh sách đã đủ nhân viên đang làm việc.')
  }

  const applyDefault = () => {
    const m = Number(batch?.muc_mac_dinh) || 0
    setLines(prev => prev.map(l => ({ ...l, muc_chi: m }))); setDirty(true)
  }

  const saveLines = () => batch && run('save', async () => {
    await deleteBonusItems(removed)
    await upsertBonusItems(lines.map(l => ({ batch_id: batch.id, employee_id: l.employee_id, department_id: l.department_id, muc_chi: l.muc_chi, ghi_chu: l.ghi_chu || null })))
    await loadLines(batch.id)
    setInfo(`Đã lưu ${lines.length} người.`)
  })

  const setStatus = (status: 'draft' | 'approved') => batch && run('status', async () => {
    if (status === 'approved' && dirty) throw new Error('Còn thay đổi chưa lưu — bấm Lưu trước khi chốt.')
    await saveBonusBatch({ id: batch.id, ten_dot: batch.ten_dot, status })
    await loadBatches()
  })

  const candidates = employees.filter(e => !lines.some(l => l.employee_id === e.id)).sort((a, b) => a.ho_ten.localeCompare(b.ho_ten, 'vi'))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><Gift className="h-6 w-6 text-primary" /> Danh sách chi thưởng</h1>
          <p className="text-sm text-muted-foreground">Lập danh sách chi thưởng các ngày lễ, Tết. Mức chi chưa thống nhất — đặt mức mặc định cho đợt rồi sửa từng người nếu cần.</p>
        </div>
        <Button size="sm" onClick={() => setForm({ ...EMPTY_FORM })}><Plus className="mr-1.5 h-4 w-4" /> Tạo đợt chi</Button>
      </div>

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {info && <Alert><AlertDescription>{info}</AlertDescription></Alert>}

      {loading ? (
        <p className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Đang tải…</p>
      ) : batches.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">Chưa có đợt chi thưởng nào — bấm "Tạo đợt chi".</CardContent></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <div className="space-y-2">
            {batches.map(b => (
              <button key={b.id} type="button" onClick={() => { if (!dirty || confirm('Bỏ thay đổi chưa lưu?')) setSelId(b.id) }}
                className={cn('w-full rounded-md border p-3 text-left text-sm transition hover:bg-muted', b.id === selId && 'border-primary bg-primary/5')}>
                <div className="font-medium">{b.ten_dot}</div>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  {dipLabel(b.dip)}{b.ngay_chi && ` · ${fmtDate(b.ngay_chi)}`}
                  <Badge variant={b.status === 'approved' ? 'success' : 'secondary'}>{b.status === 'approved' ? 'Đã chốt' : 'Đang soạn'}</Badge>
                </div>
              </button>
            ))}
          </div>

          {batch && (
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-semibold">{batch.ten_dot}</div>
                    <div className="text-xs text-muted-foreground">
                      {dipLabel(batch.dip)} · ngày chi {fmtDate(batch.ngay_chi)} · mức mặc định {vnd(Number(batch.muc_mac_dinh))} đ
                      {batch.ghi_chu && ` · ${batch.ghi_chu}`}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!locked && <Button size="sm" variant="ghost" onClick={() => setForm({ id: batch.id, ten_dot: batch.ten_dot, dip: batch.dip, ngay_chi: batch.ngay_chi ?? '', muc_mac_dinh: String(batch.muc_mac_dinh), ghi_chu: batch.ghi_chu ?? '' })}>Sửa đợt</Button>}
                    <Button size="sm" variant="outline" onClick={() => printBonus(batch, printable)} disabled={lines.length === 0}><Printer className="mr-1.5 h-4 w-4" /> In</Button>
                    <Button size="sm" variant="outline" onClick={() => run('xlsx', () => exportBonusExcel(batch, printable))} disabled={lines.length === 0 || !!busy}>
                      {busy === 'xlsx' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileSpreadsheet className="mr-1.5 h-4 w-4" />} Excel
                    </Button>
                    {locked ? (
                      <Button size="sm" variant="outline" onClick={() => setStatus('draft')} disabled={!!busy}><LockOpen className="mr-1.5 h-4 w-4" /> Mở chốt</Button>
                    ) : (
                      <Button size="sm" onClick={() => { if (confirm('Chốt danh sách? Sau khi chốt không sửa được (trừ khi mở chốt).')) setStatus('approved') }} disabled={!!busy || lines.length === 0}>
                        <Lock className="mr-1.5 h-4 w-4" /> Chốt danh sách
                      </Button>
                    )}
                    <Button size="icon" variant="ghost" title="Xoá đợt" disabled={!!busy}
                      onClick={() => { if (confirm(`Xoá đợt "${batch.ten_dot}" và toàn bộ danh sách?`)) void run('del', async () => { await deleteBonusBatch(batch.id); await loadBatches() }) }}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>

                {!locked && (
                  <div className="flex flex-wrap items-center gap-2 border-y py-2">
                    <Button size="sm" variant="outline" onClick={pullEmployees}><Users className="mr-1.5 h-4 w-4" /> Lấy danh sách NV đang làm việc</Button>
                    <Button size="sm" variant="outline" onClick={applyDefault} disabled={lines.length === 0}>Áp mức mặc định cho tất cả</Button>
                    <Select value={addEmp} onChange={e => setAddEmp(e.target.value)} className="min-w-[200px] flex-1" aria-label="Thêm nhân viên">
                      <option value="">— Thêm nhân viên —</option>
                      {candidates.map(e => <option key={e.id} value={e.id}>{e.ho_ten} · {deptMap.get(e.department_id ?? '')?.code ?? ''}</option>)}
                    </Select>
                    <Button size="sm" variant="outline" disabled={!addEmp} onClick={() => { const e = empMap.get(addEmp); if (e) addLine(e); setAddEmp('') }}>
                      <UserPlus className="mr-1.5 h-4 w-4" /> Thêm
                    </Button>
                    <Button size="sm" onClick={saveLines} disabled={!!busy || !dirty}>
                      {busy === 'save' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />} Lưu
                    </Button>
                  </div>
                )}

                <div className="text-sm">
                  <b>{summary.count}</b> người · tổng <b>{vnd(summary.total)} đ</b>
                  {summary.groups.length > 1 && <span className="text-muted-foreground"> — {summary.groups.map(g => `${g.deptName}: ${vnd(g.total)}`).join(' · ')}</span>}
                </div>

                {lines.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Danh sách trống — bấm "Lấy danh sách NV đang làm việc" hoặc thêm từng người.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-xs text-muted-foreground">
                        <tr className="border-b text-left"><th className="py-1 pr-2">TT</th><th className="pr-2">Họ và tên</th><th className="pr-2">Phòng</th><th className="pr-2 text-right">Số tiền (đ)</th><th className="pr-2">Ghi chú</th><th /></tr>
                      </thead>
                      <tbody className="divide-y">
                        {sortedLines.map((l, i) => {
                          const e = empMap.get(l.employee_id)
                          return (
                            <tr key={l.employee_id}>
                              <td className="py-1 pr-2 text-xs text-muted-foreground">{i + 1}</td>
                              <td className="pr-2">{e?.ho_ten ?? '—'}{e?.chuc_vu && <span className="ml-1 text-xs text-muted-foreground">{e.chuc_vu}</span>}</td>
                              <td className="pr-2 text-xs">{deptMap.get(l.department_id ?? '')?.name ?? '—'}</td>
                              <td className="pr-2 text-right">
                                {locked ? vnd(l.muc_chi) : (
                                  <Input type="number" min={0} step={50000} value={l.muc_chi} className="ml-auto h-8 w-32 text-right"
                                    onChange={ev => patchLine(l.employee_id, { muc_chi: Math.max(0, Number(ev.target.value) || 0) })} />
                                )}
                              </td>
                              <td className="pr-2">
                                {locked ? l.ghi_chu : (
                                  <Input value={l.ghi_chu} className="h-8" onChange={ev => patchLine(l.employee_id, { ghi_chu: ev.target.value })} />
                                )}
                              </td>
                              <td className="text-right">
                                {!locked && (
                                  <Button size="icon" variant="ghost" className="h-7 w-7" title="Bỏ khỏi danh sách" onClick={() => removeLine(l)}>
                                    <X className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={o => { if (!o) setForm(null) }}>
        <DialogContent onClose={() => setForm(null)}>
          <DialogHeader><DialogTitle>{form?.id ? 'Sửa đợt chi thưởng' : 'Tạo đợt chi thưởng'}</DialogTitle></DialogHeader>
          {form && (
            <div className="grid gap-3">
              <div className="space-y-1">
                <Label htmlFor="bn_dip">Dịp</Label>
                <Select id="bn_dip" value={form.dip} onChange={e => {
                  const dip = e.target.value
                  const label = dipLabel(dip)
                  setForm({ ...form, dip, ten_dot: form.ten_dot || (dip === 'khac' ? '' : `Thưởng ${label} ${new Date().getFullYear() + (dip === 'tet_duong_lich' ? 1 : 0)}`) })
                }}>
                  {DIP_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="bn_ten">Tên đợt</Label>
                <Input id="bn_ten" value={form.ten_dot} placeholder="VD Thưởng Tết Dương lịch 2027" onChange={e => setForm({ ...form, ten_dot: e.target.value })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="bn_ngay">Ngày chi</Label>
                  <Input id="bn_ngay" type="date" value={form.ngay_chi} onChange={e => setForm({ ...form, ngay_chi: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="bn_muc">Mức mặc định / người (đ)</Label>
                  <Input id="bn_muc" type="number" min={0} step={50000} value={form.muc_mac_dinh} onChange={e => setForm({ ...form, muc_mac_dinh: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="bn_note">Ghi chú</Label>
                <Input id="bn_note" value={form.ghi_chu} onChange={e => setForm({ ...form, ghi_chu: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>Huỷ</Button>
            <Button onClick={saveForm} disabled={busy === 'form'}>{busy === 'form' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Lưu</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
