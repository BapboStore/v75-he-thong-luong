/**
 * Diễn biến lương của 1 NV (v0.47, migration 049) — hiện trong hộp sửa NV.
 * - Mỗi mốc = lương từ ngày hưởng (ngạch, bậc, hệ số, TNVK, PCCV, số/ngày QĐ).
 * - Mốc mới nhất đã tới ngày = LƯƠNG HIỆN TẠI: DB tự cập nhật ngạch/bậc/ngày
 *   hưởng bậc/TNVK/PCCV trên hồ sơ ⇒ hạn nâng lương kế tiếp + cảnh báo trang
 *   Nâng bậc TNVK / Dashboard / email tháng tính theo đó.
 * - Mốc hẹn ngày sau (QĐ ký trước): tự áp khi tới ngày.
 * - In quyết định nâng lương (mẫu tạm, chờ mẫu chính thức của đơn vị).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BellRing, Loader2, Pencil, Plus, Printer, Trash2, TrendingUp, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { deleteSalaryHistory, getActiveSalaryConfig, listSalaryHistory, saveSalaryHistory, type SalaryHistoryInput } from '@/lib/api'
import { mucLuongTinhLcb } from '@/lib/payroll'
import { printSalaryDecision } from '@/lib/salaryDecision'
import {
  LOAI_LABEL, PRINTABLE_LOAI, currentEntry, fmtDate, gradeSince, nextPromotion, previousEntry, sortHistory,
} from '@/lib/salaryHistory'
import type { EmployeeFull, EmployeeSalaryHistory, SalaryConfig, SalaryGrade, SalaryHistoryLoai } from '@/lib/types'
import { cn, errorText } from '@/lib/utils'

const todayVN = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
const vnd = (n: number) => n.toLocaleString('vi-VN')

interface Draft {
  id?: string
  ngay_huong: string
  loai: SalaryHistoryLoai
  ngach_code: string
  bac: string
  tnvk_percent: string
  he_so_pccv: string
  so_qd: string
  ngay_qd: string
  ghi_chu: string
}

export function SalaryHistoryPanel({ employee, deptName, grades, canEdit, onChanged }: {
  employee: EmployeeFull
  deptName: string
  grades: SalaryGrade[]
  canEdit: boolean
  /** Gọi sau khi thêm/sửa/xoá mốc — lương hiện tại trên hồ sơ có thể đã đổi */
  onChanged?: () => void
}) {
  const [rows, setRows] = useState<EmployeeSalaryHistory[]>([])
  const [config, setConfig] = useState<SalaryConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const today = todayVN()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [h, c] = await Promise.all([listSalaryHistory(employee.id), getActiveSalaryConfig(today.slice(0, 7))])
      setRows(h); setConfig(c); setError(null)
    } catch (e) { setError(errorText(e, 'Không tải được diễn biến lương.')) }
    finally { setLoading(false) }
  }, [employee.id, today])

  useEffect(() => { void load() }, [load])

  const sorted = useMemo(() => sortHistory(rows), [rows])
  const cur = currentEntry(rows, today)
  const since = gradeSince(rows, today)
  const next = cur ? nextPromotion(since, cur.ngach_code, cur.bac, grades, today) : null
  const ngachName = (code: string | null) => grades.find(g => g.ngach_code === code)?.ngach_name ?? code ?? '—'
  const heSo = (r: Pick<EmployeeSalaryHistory, 'he_so' | 'ngach_code' | 'bac'>) =>
    r.he_so ?? grades.find(g => g.ngach_code === r.ngach_code && g.bac === r.bac)?.he_so ?? null
  const mucLuong = cur && config ? Math.round((heSo(cur) ?? 0) * mucLuongTinhLcb(cur.ngach_code, config)) : null

  const ngachOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const g of grades) seen.set(g.ngach_code, g.ngach_name)
    return Array.from(seen, ([code, name]) => ({ code, name }))
  }, [grades])
  const bacOptions = draft ? grades.filter(g => g.ngach_code === draft.ngach_code).sort((a, b) => a.bac - b.bac) : []

  const startNew = () => {
    const base = cur
    const nextBac = next?.kind === 'bac' ? next.nextBac : base?.bac ?? null
    setDraft({
      ngay_huong: next?.kind === 'bac' && next.date ? next.date : today,
      loai: next?.kind === 'tnvk' ? 'tnvk' : 'nang_bac',
      ngach_code: base?.ngach_code ?? employee.ngach_code ?? '',
      bac: nextBac != null ? String(nextBac) : '',
      tnvk_percent: String(base?.tnvk_percent ?? 0),
      he_so_pccv: String(base?.he_so_pccv ?? 0),
      so_qd: '', ngay_qd: '', ghi_chu: '',
    })
  }
  const startEdit = (r: EmployeeSalaryHistory) => setDraft({
    id: r.id, ngay_huong: r.ngay_huong ?? '', loai: r.loai, ngach_code: r.ngach_code ?? '', bac: r.bac != null ? String(r.bac) : '',
    tnvk_percent: String(r.tnvk_percent ?? 0), he_so_pccv: String(r.he_so_pccv ?? 0),
    so_qd: r.so_qd ?? '', ngay_qd: r.ngay_qd ?? '', ghi_chu: r.ghi_chu ?? '',
  })

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setError(null)
    try { await fn(); await load(); onChanged?.() }
    catch (e) { setError(errorText(e, 'Thao tác thất bại.')) }
    finally { setBusy(null) }
  }

  const save = () => {
    if (!draft) return
    if (!draft.ngay_huong && draft.loai !== 'khoi_tao') { setError('Nhập ngày hưởng.'); return }
    if (!draft.ngach_code || !draft.bac) { setError('Chọn ngạch và bậc.'); return }
    const row: SalaryHistoryInput & { id?: string } = {
      id: draft.id, employee_id: employee.id, ngay_huong: draft.ngay_huong || null, loai: draft.loai,
      ngach_code: draft.ngach_code, bac: Number(draft.bac),
      he_so: grades.find(g => g.ngach_code === draft.ngach_code && g.bac === Number(draft.bac))?.he_so ?? null,
      tnvk_percent: Number(draft.tnvk_percent) || 0, he_so_pccv: Number(draft.he_so_pccv) || 0,
      so_qd: draft.so_qd || null, ngay_qd: draft.ngay_qd || null, ghi_chu: draft.ghi_chu || null,
    }
    void run('save', async () => { await saveSalaryHistory(row); setDraft(null) })
  }

  const print = (r: EmployeeSalaryHistory) => {
    const s = gradeSince(rows, r.ngay_huong ?? today)
    const n = nextPromotion(s, r.ngach_code, r.bac, grades, today)
    printSalaryDecision({
      emp: employee, deptName, row: { ...r, he_so: heSo(r) }, ngachName, nextDate: n.date,
      prev: (() => { const p = previousEntry(rows, r); return p ? { ...p, he_so: heSo(p) } : null })(),
    })
  }

  return (
    <div className="space-y-2 rounded-md border p-3 md:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <TrendingUp className="h-4 w-4 text-primary" /> Diễn biến lương
        </div>
        {canEdit && !draft && (
          <Button type="button" size="sm" variant="outline" onClick={startNew} disabled={!!busy}>
            <Plus className="mr-1 h-4 w-4" /> Thêm mốc
          </Button>
        )}
      </div>

      {cur && (
        <div className="grid gap-2 rounded bg-muted/50 p-2 text-sm sm:grid-cols-2">
          <div>
            <div className="text-xs text-muted-foreground">Lương hiện tại</div>
            <div className="font-medium">
              {ngachName(cur.ngach_code)} · bậc {cur.bac} · HS {heSo(cur)?.toFixed(2) ?? '—'}
              {cur.tnvk_percent > 0 && ` · TNVK ${cur.tnvk_percent}%`}
              {cur.he_so_pccv > 0 && ` · PCCV ${cur.he_so_pccv}`}
            </div>
            {mucLuong != null && mucLuong > 0 && <div className="text-xs text-muted-foreground">Mức lương theo hệ số: {vnd(mucLuong)} đ/tháng</div>}
            <div className="text-xs text-muted-foreground">Hưởng bậc từ {fmtDate(since)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{next?.kind === 'tnvk' ? 'Bậc cuối — xét TNVK' : 'Hạn nâng lương kế tiếp'}</div>
            {next?.date ? (
              <div className={cn('flex items-center gap-1 font-medium',
                next.daysLeft != null && next.daysLeft <= 30 && 'text-amber-600 dark:text-amber-400',
                next.daysLeft != null && next.daysLeft < 0 && 'text-destructive')}>
                {next.daysLeft != null && next.daysLeft <= 30 && <BellRing className="h-4 w-4" />}
                {fmtDate(next.date)}{next.kind === 'bac' && ` → bậc ${next.nextBac}`}
                <span className="text-xs font-normal text-muted-foreground">
                  ({next.daysLeft! < 0 ? `quá ${-next.daysLeft!} ngày` : `còn ${next.daysLeft} ngày`})
                </span>
              </div>
            ) : <div className="text-muted-foreground">Chưa rõ — nhập ngày hưởng bậc</div>}
            <div className="text-xs text-muted-foreground">Trong 30 ngày trước hạn: hiện ở trang Nâng bậc TNVK, Dashboard và email cảnh báo.</div>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Đang tải…</p>
      ) : sorted.length === 0 ? (
        <p className="text-sm text-muted-foreground">Chưa có diễn biến lương — chọn ngạch/bậc ở hồ sơ hoặc bấm Thêm mốc.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b text-left">
                <th className="py-1 pr-2">Ngày hưởng</th><th className="pr-2">Diễn biến</th><th className="pr-2">Ngạch / bậc</th>
                <th className="pr-2 text-right">HS</th><th className="pr-2 text-right">TNVK</th><th className="pr-2 text-right">PCCV</th>
                <th className="pr-2">Quyết định</th><th />
              </tr>
            </thead>
            <tbody className="divide-y">
              {sorted.map(r => {
                const future = (r.ngay_huong ?? '') > today
                return (
                  <tr key={r.id} className={cn(r.id === cur?.id && 'bg-primary/5 font-medium', future && 'text-muted-foreground')}>
                    <td className="py-1 pr-2 font-mono text-xs">{fmtDate(r.ngay_huong)}{future && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">chưa tới</span>}</td>
                    <td className="pr-2">{LOAI_LABEL[r.loai]}{r.ghi_chu && <div className="text-xs font-normal text-muted-foreground">{r.ghi_chu}</div>}</td>
                    <td className="pr-2">{r.ngach_code} · {r.bac}</td>
                    <td className="pr-2 text-right">{heSo(r)?.toFixed(2) ?? '—'}</td>
                    <td className="pr-2 text-right">{r.tnvk_percent ? `${r.tnvk_percent}%` : ''}</td>
                    <td className="pr-2 text-right">{r.he_so_pccv || ''}</td>
                    <td className="pr-2 text-xs">{r.so_qd ?? ''}{r.ngay_qd && ` (${fmtDate(r.ngay_qd)})`}</td>
                    <td className="whitespace-nowrap text-right">
                      {PRINTABLE_LOAI.includes(r.loai) && (
                        <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="In quyết định nâng lương" onClick={() => print(r)}>
                          <Printer className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {canEdit && (
                        <>
                          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Sửa mốc" disabled={!!busy} onClick={() => startEdit(r)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          {sorted.length > 1 && (
                            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Xoá mốc" disabled={!!busy}
                              onClick={() => { if (confirm(`Xoá mốc ${fmtDate(r.ngay_huong)} – ${LOAI_LABEL[r.loai]}?`)) void run(r.id, () => deleteSalaryHistory(r.id)) }}>
                              {busy === r.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 text-destructive" />}
                            </Button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {draft && (
        <div className="space-y-2 rounded-md border border-primary/40 p-2">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="space-y-1 text-xs">Ngày hưởng
              <Input type="date" value={draft.ngay_huong} onChange={e => setDraft({ ...draft, ngay_huong: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">Diễn biến
              <Select value={draft.loai} onChange={e => setDraft({ ...draft, loai: e.target.value as SalaryHistoryLoai })}>
                {(Object.keys(LOAI_LABEL) as SalaryHistoryLoai[]).map(k => <option key={k} value={k}>{LOAI_LABEL[k]}</option>)}
              </Select>
            </label>
            <label className="space-y-1 text-xs">Ngạch
              <Select value={draft.ngach_code} onChange={e => setDraft({ ...draft, ngach_code: e.target.value, bac: '' })}>
                <option value="">—</option>
                {ngachOptions.map(n => <option key={n.code} value={n.code}>{n.code} – {n.name}</option>)}
              </Select>
            </label>
            <label className="space-y-1 text-xs">Bậc
              <Select value={draft.bac} onChange={e => setDraft({ ...draft, bac: e.target.value })}>
                <option value="">—</option>
                {bacOptions.map(g => <option key={g.id} value={g.bac}>Bậc {g.bac} (HS {g.he_so})</option>)}
              </Select>
            </label>
            <label className="space-y-1 text-xs">% TNVK
              <Input type="number" step="0.01" min={0} value={draft.tnvk_percent} onChange={e => setDraft({ ...draft, tnvk_percent: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">Hệ số PCCV
              <Input type="number" step="0.01" min={0} value={draft.he_so_pccv} onChange={e => setDraft({ ...draft, he_so_pccv: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">Số quyết định
              <Input value={draft.so_qd} placeholder="VD 125/QĐ-V75" onChange={e => setDraft({ ...draft, so_qd: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">Ngày quyết định
              <Input type="date" value={draft.ngay_qd} onChange={e => setDraft({ ...draft, ngay_qd: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">Ghi chú
              <Input value={draft.ghi_chu} onChange={e => setDraft({ ...draft, ghi_chu: e.target.value })} />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}><X className="mr-1 h-4 w-4" /> Huỷ</Button>
            <Button type="button" size="sm" onClick={save} disabled={!!busy}>
              {busy === 'save' && <Loader2 className="mr-1 h-4 w-4 animate-spin" />} Lưu mốc
            </Button>
          </div>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
