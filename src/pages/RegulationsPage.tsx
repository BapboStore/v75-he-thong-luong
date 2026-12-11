/**
 * /office/regulations — Văn phòng › Quy trình quy chế (v0.50.0, migration 063).
 *
 * Hồ sơ văn bản quy chế nội bộ của đơn vị:
 * - Cây thư mục bên trái (mở/thu gọn), nội dung bên phải. Mỗi thư mục có
 *   phiếu thông tin + đúng 3 ngăn: 01 hiện hành, 02 thời kỳ trước (thư mục
 *   con theo năm), 03 hồ sơ xây dựng (file đánh số 01_, 02_…).
 * - "Ban hành văn bản mới thay thế": RPC reg_supersede chuyển ngăn 01 → 02.
 * - Tìm kiếm số hiệu/tên/người phụ trách/năm; bảng tổng hợp lọc trạng thái,
 *   xuất Excel; văn bản dự thảo sắp tới hạn ban hành tô đỏ.
 * Mọi tài khoản xem được; chỉ admin lương/hệ thống + phòng TCHC_VP được sửa.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, ChevronDown, ChevronRight, Download, Eye, FileSpreadsheet,
  FileText, Folder, FolderOpen, FolderPlus, FolderTree, Loader2, Pencil, Plus, RotateCw, ScrollText,
  Network, Search, Stamp, Table2, Trash2, Upload, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { DocViewer, type ViewableFile } from '@/components/DocViewer'
import {
  ACCEPT_FILES, COMPARTMENTS, REG_STATUS_LABEL, STEP_KINDS, STEP_KIND_LABEL, daysToDeadline, fmtDate, fmtSize,
  folderDirName, folderPath, isDeadlineNear, matchesQuery, nextDraftNo, renumberSteps, sortFolders,
  sortVersions, stepFileName,
  type Compartment, type RegFile, type RegFolder, type RegInfo, type RegStatus, type RegVersion,
} from '@/lib/regulations'
import {
  createRegFolder, createRegVersion, deleteRegFile, deleteRegFolder, deleteRegVersion, exportRegSummary,
  getRegFileUrl, loadRegData, regCanEdit, supersedeRegFolder, updateRegFile, updateRegFolder,
  updateRegVersion, uploadRegFile, type RegData, type RegFolderInput,
} from '@/lib/regulationsApi'
import { cn, errorText } from '@/lib/utils'

// ─── Tiện ích ────────────────────────────────────────────────────────────────

function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const STATUS_CLASS: Record<RegStatus, string> = {
  du_thao: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200',
  hien_hanh: 'border-red-700 bg-white text-red-800 dark:border-red-500 dark:bg-transparent dark:text-red-300',
  da_thay_the: 'border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
}

function StatusBadge({ s }: { s: RegStatus }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide', STATUS_CLASS[s])}>
      {REG_STATUS_LABEL[s]}
    </span>
  )
}

function DeadlineTag({ f, today }: { f: RegFolder; today: string }) {
  const d = daysToDeadline(f, today)
  if (d === null || !isDeadlineNear(f, today)) return null
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded bg-red-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
      <AlertTriangle className="h-3 w-3" />
      {d < 0 ? `Quá hạn ${-d} ngày` : d === 0 ? 'Hạn hôm nay' : `Còn ${d} ngày`} · {fmtDate(f.han_ban_hanh)}
    </span>
  )
}

const EMPTY_INFO: RegInfo = {
  so_hieu: null, ten_van_ban: null, ngay_ban_hanh: null, ngay_hieu_luc: null, nguoi_ky: null,
  nguoi_phu_trach: null, can_cu: null, vb_bi_thay_the: null, ghi_chu: null,
}

const INFO_FIELDS: { key: keyof RegInfo; label: string; type?: 'date' | 'area' }[] = [
  { key: 'so_hieu', label: 'Số hiệu' },
  { key: 'ten_van_ban', label: 'Tên văn bản' },
  { key: 'ngay_ban_hanh', label: 'Ngày ban hành', type: 'date' },
  { key: 'ngay_hieu_luc', label: 'Ngày hiệu lực', type: 'date' },
  { key: 'nguoi_ky', label: 'Người ký' },
  { key: 'nguoi_phu_trach', label: 'Người phụ trách soạn thảo' },
  { key: 'can_cu', label: 'Văn bản cấp trên làm căn cứ', type: 'area' },
  { key: 'vb_bi_thay_the', label: 'Văn bản bị thay thế' },
  { key: 'ghi_chu', label: 'Ghi chú', type: 'area' },
]

const blank = (s: string | null | undefined) => (s && s.trim() ? s.trim() : null)

// ─── Trang ───────────────────────────────────────────────────────────────────

type View = 'diagram' | 'tree' | 'table'

export default function RegulationsPage() {
  const [data, setData] = useState<RegData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [canEdit, setCanEdit] = useState(false)
  const [view, setView] = useState<View>('diagram')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<Compartment>(1)
  const [viewer, setViewer] = useState<ViewableFile | null>(null)
  const [folderDlg, setFolderDlg] = useState<{ mode: 'create'; parentId: string | null } | { mode: 'edit'; folder: RegFolder } | null>(null)
  const [supersedeOf, setSupersedeOf] = useState<RegFolder | null>(null)
  const today = todayIso()

  const reload = useCallback(async (initial = false) => {
    if (initial) setLoading(true)
    try {
      const d = await loadRegData()
      setData(d)
      setError(null)
      if (initial) {
        // Mở sẵn 2 cấp đầu
        const roots = d.folders.filter(f => !f.parent_id).map(f => f.id)
        const second = d.folders.filter(f => f.parent_id && roots.includes(f.parent_id)).map(f => f.id)
        setExpanded(new Set([...roots, ...second]))
      }
    } catch (e) {
      setError(errorText(e, 'Không tải được hồ sơ quy chế.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload(true)
    void regCanEdit().then(setCanEdit)
  }, [reload])

  const byId = useMemo(() => new Map((data?.folders ?? []).map(f => [f.id, f])), [data])
  const children = useMemo(() => {
    const m = new Map<string | null, RegFolder[]>()
    for (const f of data?.folders ?? []) {
      const k = f.parent_id && byId.has(f.parent_id) ? f.parent_id : null
      m.set(k, [...(m.get(k) ?? []), f])
    }
    for (const [k, v] of m) m.set(k, sortFolders(v))
    return m
  }, [data, byId])
  const versionsOf = useMemo(() => {
    const m = new Map<string, RegVersion[]>()
    for (const v of data?.versions ?? []) m.set(v.folder_id, [...(m.get(v.folder_id) ?? []), v])
    return m
  }, [data])
  const filesOf = useMemo(() => {
    const m = new Map<string, RegFile[]>()
    for (const f of data?.files ?? []) m.set(f.folder_id, [...(m.get(f.folder_id) ?? []), f])
    return m
  }, [data])

  const selected = selectedId ? byId.get(selectedId) ?? null : null
  const urgent = useMemo(
    () => (data?.folders ?? []).filter(f => isDeadlineNear(f, today))
      .sort((a, b) => (a.han_ban_hanh ?? '').localeCompare(b.han_ban_hanh ?? '')),
    [data, today],
  )
  const searchHits = useMemo(
    () => (query.trim() ? (data?.folders ?? []).filter(f => matchesQuery(f, versionsOf.get(f.id) ?? [], query)) : []),
    [data, query, versionsOf],
  )

  const open = (id: string, compartment: Compartment = 1) => {
    setSelectedId(id)
    setView('tree')
    setTab(compartment)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    // Mở các cấp cha để thấy trong cây
    const path = folderPath(id, byId)
    setExpanded(prev => new Set([...prev, ...path.map(p => p.id)]))
  }

  /** Thư mục cha mặc định khi "Thêm văn bản mới": thư mục đang có nhiều văn bản con nhất. */
  const defaultParent = useMemo(() => {
    let best: string | null = null
    let n = -1
    for (const [k, v] of children) if (k && v.length > n) { best = k; n = v.length }
    return best
  }, [children])

  const toggle = (id: string) =>
    setExpanded(prev => {
      const n = new Set(prev)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const onDeleteFolder = async (f: RegFolder) => {
    if ((children.get(f.id) ?? []).length) {
      window.alert('Thư mục còn thư mục con — hãy xoá hoặc chuyển các thư mục con trước.')
      return
    }
    const files = filesOf.get(f.id) ?? []
    if (!window.confirm(`Xoá thư mục "${folderDirName(f)}" cùng ${files.length} file trong 3 ngăn?\nKhông khôi phục được.`)) return
    try {
      await deleteRegFolder(f.id, files.map(x => x.storage_path))
      setSelectedId(f.parent_id)
      await reload()
    } catch (e) {
      window.alert(errorText(e, 'Không xoá được thư mục.'))
    }
  }

  return (
    <div className="space-y-4 text-foreground">
      {/* Tiêu đề kiểu văn bản hành chính */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-red-700 pb-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-red-700 dark:text-red-400">
            Trung tâm Vận tải đối ngoại V75
          </div>
          <h1 className="flex items-center gap-2 text-xl font-bold sm:text-2xl">
            <ScrollText className="h-6 w-6 text-red-700 dark:text-red-400" /> Quy trình quy chế
          </h1>
          <p className="text-sm text-muted-foreground">Hồ sơ văn bản quy chế nội bộ — văn bản hiện hành, thời kỳ trước và hồ sơ xây dựng.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && (
            <Button size="sm" className="bg-red-700 text-white hover:bg-red-800"
              onClick={() => setFolderDlg({ mode: 'create', parentId: view === 'tree' && selectedId ? selectedId : defaultParent })}>
              <Plus className="mr-1.5 h-4 w-4" /> Thêm văn bản mới
            </Button>
          )}
          <div className="inline-flex overflow-hidden rounded-md border">
            <button type="button" onClick={() => setView('diagram')}
              className={cn('flex items-center gap-1.5 px-3 py-1.5 text-sm', view === 'diagram' ? 'bg-red-700 text-white' : 'hover:bg-muted')}>
              <Network className="h-4 w-4" /> Sơ đồ
            </button>
            <button type="button" onClick={() => setView('tree')}
              className={cn('flex items-center gap-1.5 border-l px-3 py-1.5 text-sm', view === 'tree' ? 'bg-red-700 text-white' : 'hover:bg-muted')}>
              <FolderTree className="h-4 w-4" /> Cây thư mục
            </button>
            <button type="button" onClick={() => setView('table')}
              className={cn('flex items-center gap-1.5 border-l px-3 py-1.5 text-sm', view === 'table' ? 'bg-red-700 text-white' : 'hover:bg-muted')}>
              <Table2 className="h-4 w-4" /> Bảng tổng hợp
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={() => void reload()} aria-label="Tải lại">
            <RotateCw className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      {urgent.length > 0 && (
        <div className="rounded-md border-l-4 border-red-700 bg-red-50 px-4 py-3 text-sm dark:bg-red-950/40">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-red-800 dark:text-red-300">
            <AlertTriangle className="h-4 w-4" /> Văn bản dự thảo sắp đến hạn ban hành
          </div>
          <ul className="space-y-0.5">
            {urgent.map(f => (
              <li key={f.id}>
                <button type="button" className="text-left font-medium text-red-800 underline-offset-2 hover:underline dark:text-red-300" onClick={() => open(f.id)}>
                  {f.ten_van_ban || f.short_name}
                </button>
                <span className="text-red-800/80 dark:text-red-300/80"> — hạn {fmtDate(f.han_ban_hanh)}
                  {(() => { const d = daysToDeadline(f, today) ?? 0; return d < 0 ? ` (quá hạn ${-d} ngày)` : ` (còn ${d} ngày)` })()}
                  {f.nguoi_phu_trach ? ` · ${f.nguoi_phu_trach}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Skeleton className="h-96" /><Skeleton className="h-96" />
        </div>
      ) : !data ? null : view === 'diagram' ? (
        <Diagram children={children} filesOf={filesOf} versionsOf={versionsOf} today={today} canEdit={canEdit}
          onOpen={open} onAdd={parentId => setFolderDlg({ mode: 'create', parentId })} />
      ) : view === 'table' ? (
        <SummaryTable data={data} byId={byId} today={today} onOpen={open} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[320px_1fr]">
          {/* ── Cột trái: tìm kiếm + cây ── */}
          <aside className={cn('rounded-md border bg-background lg:sticky lg:top-4', selected && 'hidden lg:block')}>
            <div className="border-b p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input value={query} onChange={e => setQuery(e.target.value)} className="pl-8 pr-8"
                  placeholder="Số hiệu, tên, người phụ trách, năm…" />
                {query && (
                  <button type="button" className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground" onClick={() => setQuery('')} aria-label="Xoá tìm kiếm">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-[70vh] overflow-y-auto p-1.5">
              {query.trim() ? (
                searchHits.length === 0 ? (
                  <div className="p-4 text-center text-sm text-muted-foreground">Không tìm thấy văn bản phù hợp.</div>
                ) : (
                  <ul className="space-y-0.5">
                    {searchHits.map(f => (
                      <li key={f.id}>
                        <button type="button" onClick={() => open(f.id)}
                          className={cn('w-full rounded px-2 py-1.5 text-left text-sm hover:bg-muted', f.id === selectedId && 'bg-red-50 dark:bg-red-950/40')}>
                          <div className={cn('font-medium', isDeadlineNear(f, today) && 'text-red-700 dark:text-red-400')}>{f.ten_van_ban || f.short_name}</div>
                          <div className="text-xs text-muted-foreground">
                            {[f.so_hieu, f.nguoi_phu_trach, f.ngay_ban_hanh?.slice(0, 4)].filter(Boolean).join(' · ') || folderDirName(f)}
                          </div>
                          <div className="truncate text-[11px] text-muted-foreground/80">
                            {folderPath(f.id, byId).slice(0, -1).map(p => p.short_name).join(' › ')}
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : (
                <Tree parent={null} depth={0} children={children} expanded={expanded} selectedId={selectedId}
                  selectedTab={tab} filesOf={filesOf} versionsOf={versionsOf}
                  today={today} onToggle={toggle} onSelect={open} />
              )}
            </div>
            {canEdit && (
              <div className="border-t p-2">
                <Button variant="outline" size="sm" className="w-full" onClick={() => setFolderDlg({ mode: 'create', parentId: null })}>
                  <FolderPlus className="mr-1.5 h-4 w-4" /> Thêm thư mục gốc
                </Button>
              </div>
            )}
          </aside>

          {/* ── Cột phải: nội dung thư mục ── */}
          <section className={cn('min-w-0', !selected && 'hidden lg:block')}>
            {!selected ? (
              <div className="rounded-md border border-dashed p-10 text-center text-sm text-muted-foreground">
                <FolderOpen className="mx-auto mb-2 h-10 w-10 text-red-700/60" />
                Chọn một thư mục văn bản ở cây bên trái để xem phiếu thông tin và 3 ngăn hồ sơ.
              </div>
            ) : (
              <FolderDetail
                key={selected.id}
                folder={selected}
                byId={byId}
                subfolders={children.get(selected.id) ?? []}
                versions={sortVersions(versionsOf.get(selected.id) ?? [])}
                files={filesOf.get(selected.id) ?? []}
                canEdit={canEdit}
                today={today}
                tab={tab}
                onTab={setTab}
                onBack={() => setSelectedId(null)}
                onOpenFolder={open}
                onView={setViewer}
                onEdit={() => setFolderDlg({ mode: 'edit', folder: selected })}
                onAddChild={() => setFolderDlg({ mode: 'create', parentId: selected.id })}
                onDelete={() => void onDeleteFolder(selected)}
                onSupersede={() => setSupersedeOf(selected)}
                reload={reload}
              />
            )}
          </section>
        </div>
      )}

      {folderDlg && (
        <FolderDialog
          state={folderDlg}
          folders={data?.folders ?? []}
          byId={byId}
          onClose={() => setFolderDlg(null)}
          onSaved={async id => {
            setFolderDlg(null)
            await reload()
            if (id) open(id)
          }}
        />
      )}

      {supersedeOf && (
        <SupersedeDialog
          folder={supersedeOf}
          fileCount={(filesOf.get(supersedeOf.id) ?? []).filter(f => f.compartment === 1).length}
          onClose={() => setSupersedeOf(null)}
          onDone={async () => {
            const f = supersedeOf
            setSupersedeOf(null)
            await reload()
            setTab(1)
            // Mở phiếu để nhập thông tin văn bản mới
            const fresh = (await loadRegData()).folders.find(x => x.id === f.id)
            if (fresh) setFolderDlg({ mode: 'edit', folder: fresh })
          }}
        />
      )}

      {viewer && <DocViewer file={viewer} onClose={() => setViewer(null)} getUrl={getRegFileUrl} />}
    </div>
  )
}

// ─── Cây thư mục ─────────────────────────────────────────────────────────────

/** Số mục trong ngăn: ngăn 02 đếm thư mục con thời kỳ trước, ngăn 01/03 đếm file. */
function compCount(c: Compartment, files: RegFile[], versions: RegVersion[]): number {
  return c === 2 ? versions.length : files.filter(x => x.compartment === c).length
}

const NGAN_SHORT: Record<Compartment, string> = { 1: '01. Hiện hành', 2: '02. Thời kỳ trước', 3: '03. Hồ sơ xây dựng' }

function Tree(props: {
  parent: string | null
  depth: number
  children: Map<string | null, RegFolder[]>
  expanded: Set<string>
  selectedId: string | null
  selectedTab: Compartment
  filesOf: Map<string, RegFile[]>
  versionsOf: Map<string, RegVersion[]>
  today: string
  onToggle: (id: string) => void
  onSelect: (id: string, c?: Compartment) => void
}) {
  const { parent, depth, children, expanded, selectedId, selectedTab, filesOf, versionsOf, today, onToggle, onSelect } = props
  const list = children.get(parent) ?? []
  if (!list.length) return depth === 0 ? <div className="p-4 text-center text-sm text-muted-foreground">Chưa có thư mục.</div> : null
  return (
    <ul className={cn(depth > 0 && 'ml-3 border-l border-slate-200 pl-1 dark:border-slate-700')}>
      {list.map(f => {
        const isOpen = expanded.has(f.id)
        const red = isDeadlineNear(f, today)
        const isRoot = !f.parent_id
        const iconCls = cn('h-4 w-4 shrink-0', isRoot ? 'text-blue-600' : 'text-green-700 dark:text-green-500')
        return (
          <li key={f.id}>
            <div className={cn('group flex items-center rounded', f.id === selectedId ? 'bg-red-50 ring-1 ring-red-200 dark:bg-red-950/40 dark:ring-red-900' : 'hover:bg-muted')}>
              <button type="button" onClick={() => onToggle(f.id)} aria-label={isOpen ? 'Thu gọn' : 'Mở rộng'}
                className="flex h-7 w-6 shrink-0 items-center justify-center text-muted-foreground">
                {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
              <button type="button" onClick={() => onSelect(f.id)} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 pr-2 text-left text-sm">
                {isOpen ? <FolderOpen className={iconCls} /> : <Folder className={iconCls} />}
                <span className={cn('min-w-0 flex-1 leading-snug', isRoot && 'font-semibold', red && 'font-semibold text-red-700 dark:text-red-400', f.trang_thai === 'da_thay_the' && 'text-muted-foreground line-through')}>
                  {f.short_name}
                </span>
                {red && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-700" />}
                {f.trang_thai === 'du_thao' && !red && <span className="shrink-0 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">DT</span>}
              </button>
            </div>
            {isOpen && (
              <>
                {/* 3 ngăn của văn bản */}
                <ul className="ml-3 border-l border-yellow-300 pl-1 dark:border-yellow-800">
                  {([1, 2, 3] as Compartment[]).map(c => {
                    const n = compCount(c, filesOf.get(f.id) ?? [], versionsOf.get(f.id) ?? [])
                    const active = f.id === selectedId && selectedTab === c
                    return (
                      <li key={c}>
                        <button type="button" onClick={() => onSelect(f.id, c)}
                          className={cn('flex w-full items-center gap-1.5 rounded py-1 pl-6 pr-2 text-left text-[13px]',
                            active ? 'bg-yellow-100 font-semibold dark:bg-yellow-900/40' : 'hover:bg-yellow-50 dark:hover:bg-yellow-950/30')}>
                          <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-yellow-500 bg-yellow-300" />
                          <span className="flex-1">{NGAN_SHORT[c]}</span>
                          <span className="text-xs text-muted-foreground">{n || ''}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
                <Tree {...props} parent={f.id} depth={depth + 1} />
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

// ─── Sơ đồ (giống sơ đồ cấu trúc hồ sơ) ─────────────────────────────────────

const NGAN_HINT: Record<Compartment, string> = {
  1: 'bản ký, bản scan, file Word',
  2: 'các QĐ cũ đã bị thay thế',
  3: 'tờ trình, dự thảo, góp ý, biên bản',
}

function DownArrow() {
  return (
    <div className="flex flex-col items-center py-1 text-slate-500" aria-hidden>
      <div className="h-5 w-px bg-slate-500" />
      <ChevronDown className="-mt-2 h-4 w-4" />
    </div>
  )
}

interface DiagramProps {
  children: Map<string | null, RegFolder[]>
  filesOf: Map<string, RegFile[]>
  versionsOf: Map<string, RegVersion[]>
  today: string
  canEdit: boolean
  onOpen: (id: string, c?: Compartment) => void
  onAdd: (parentId: string | null) => void
}

/** 3 ngăn vàng: dọc có nhánh nối (văn bản lá) hoặc hàng ngang gọn (cấp trên). */
function DiagramNgan({ f, inline, p }: { f: RegFolder; inline?: boolean; p: DiagramProps }) {
  return (
    <div className={cn(inline ? 'grid grid-cols-3 gap-1.5' : 'ml-3 space-y-2 border-l-2 border-slate-400 pl-3 dark:border-slate-600')}>
      {([1, 2, 3] as Compartment[]).map(c => {
        const n = compCount(c, p.filesOf.get(f.id) ?? [], p.versionsOf.get(f.id) ?? [])
        return (
          <button key={c} type="button" onClick={() => p.onOpen(f.id, c)}
            className={cn('relative w-full rounded-lg border border-yellow-500 bg-yellow-300 text-center text-slate-900 shadow-sm transition hover:-translate-y-0.5 hover:shadow dark:border-yellow-600 dark:bg-yellow-500',
              inline ? 'px-1.5 py-1.5 text-[11px] leading-tight' : 'px-2 py-2 text-xs')}>
            {!inline && <span className="absolute -left-3.5 top-1/2 h-0.5 w-3.5 bg-slate-400 dark:bg-slate-600" aria-hidden />}
            <span className="block font-bold">{inline ? NGAN_SHORT[c] : COMPARTMENTS[c - 1].title}</span>
            {!inline && <span className="block">{NGAN_HINT[c]}</span>}
            <span className="mt-0.5 block text-[10px] font-semibold text-slate-700">{n ? `${n} ${c === 2 ? 'thư mục' : 'file'}` : 'trống'}</span>
          </button>
        )
      })}
    </div>
  )
}

function DiagramCard({ f, depth, p }: { f: RegFolder; depth: number; p: DiagramProps }) {
  const red = isDeadlineNear(f, p.today)
  return (
    <button type="button" onClick={() => p.onOpen(f.id)}
      className={cn('w-full rounded-lg border px-3 py-3 text-center text-slate-900 shadow-sm transition hover:-translate-y-0.5 hover:shadow',
        depth === 0 ? 'border-blue-500 bg-blue-400' : 'border-green-600 bg-green-400',
        red && 'ring-2 ring-red-600 ring-offset-2 ring-offset-background')}>
      <span className="block font-bold leading-snug">{f.short_name}</span>
      {depth === 0 && <span className="block text-sm">văn bản gốc</span>}
      {red && (
        <span className="mt-1 inline-flex items-center gap-1 rounded bg-red-700 px-1.5 py-0.5 text-[11px] font-semibold text-white">
          <AlertTriangle className="h-3 w-3" /> Hạn ban hành {fmtDate(f.han_ban_hanh)}
        </span>
      )}
      {!red && f.trang_thai === 'du_thao' && <span className="mt-1 block text-[11px] font-semibold">Đang dự thảo</span>}
    </button>
  )
}

function DiagramAdd({ parentId, p }: { parentId: string | null; p: DiagramProps }) {
  return (
    <button type="button" onClick={() => p.onAdd(parentId)}
      className="flex min-h-[72px] w-full items-center justify-center gap-1.5 self-start rounded-lg border-2 border-dashed border-slate-300 p-3 text-sm text-muted-foreground hover:border-red-700 hover:text-red-700 dark:border-slate-700">
      <Plus className="h-4 w-4" /> Thêm văn bản mới
    </button>
  )
}

/** Một nhánh: thẻ + (có con) mũi tên + lưới con; văn bản lá thì 3 ngăn dọc. */
function DiagramBranch({ f, depth, p }: { f: RegFolder; depth: number; p: DiagramProps }) {
  const kids = p.children.get(f.id) ?? []
  if (!kids.length) {
    return (
      <div className="space-y-2">
        <DiagramCard f={f} depth={depth} p={p} />
        <DiagramNgan f={f} p={p} />
        {p.canEdit && (
          <button type="button" onClick={() => p.onAdd(f.id)} className="ml-3 text-[11px] text-muted-foreground hover:text-red-700">
            + thư mục con
          </button>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-col items-stretch">
      <div className="mx-auto w-full max-w-md space-y-1.5">
        <DiagramCard f={f} depth={depth} p={p} />
        <DiagramNgan f={f} inline p={p} />
      </div>
      <DownArrow />
      <div className="rounded-xl border border-dashed border-slate-300 p-3 dark:border-slate-700">
        <div className="grid gap-x-5 gap-y-6 sm:grid-cols-2 xl:grid-cols-3">
          {kids.map(k => <DiagramBranch key={k.id} f={k} depth={depth + 1} p={p} />)}
          {p.canEdit && <DiagramAdd parentId={f.id} p={p} />}
        </div>
      </div>
    </div>
  )
}

function Diagram(p: DiagramProps) {
  const roots = p.children.get(null) ?? []
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Mỗi văn bản một thư mục, bên trong 3 ngăn giống nhau. Bấm thẻ xanh để xem phiếu thông tin, bấm ngăn vàng để mở ngăn đó.
      </p>
      {roots.map(r => <DiagramBranch key={r.id} f={r} depth={0} p={p} />)}
      {p.canEdit && <div className="mx-auto max-w-md"><DiagramAdd parentId={null} p={p} /></div>}
      <p className="rounded-md bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
        <b className="text-foreground">Cách đặt tên:</b> thư mục chính ghi số hiệu rồi tên ngắn (ví dụ: 3575_Quy dinh chuc nang nhiem vu).
        Trong ngăn 02, mỗi văn bản cũ một thư mục con, đầu tên là năm ban hành để tự xếp theo thời kỳ.
        Ngăn 03 xếp theo thứ tự: căn cứ, tờ trình, dự thảo lần 1, 2…, ý kiến góp ý, biên bản họp, bản trình ký.
      </p>
    </div>
  )
}

// ─── Chi tiết thư mục ────────────────────────────────────────────────────────

function FolderDetail(props: {
  folder: RegFolder
  byId: Map<string, RegFolder>
  subfolders: RegFolder[]
  versions: RegVersion[]
  files: RegFile[]
  canEdit: boolean
  today: string
  tab: Compartment
  onTab: (c: Compartment) => void
  onBack: () => void
  onOpenFolder: (id: string) => void
  onView: (f: ViewableFile) => void
  onEdit: () => void
  onAddChild: () => void
  onDelete: () => void
  onSupersede: () => void
  reload: () => Promise<void>
}) {
  const { folder: f, byId, subfolders, versions, files, canEdit, today, tab } = props
  const path = folderPath(f.id, byId)
  const byComp = (c: Compartment) => files.filter(x => x.compartment === c)
  const red = isDeadlineNear(f, today)

  return (
    <div className="space-y-4">
      {/* Đường dẫn */}
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
        <button type="button" className="mr-1 inline-flex items-center gap-1 rounded border px-2 py-1 text-foreground hover:bg-muted lg:hidden" onClick={props.onBack}>
          <ArrowLeft className="h-3.5 w-3.5" /> Cây thư mục
        </button>
        {path.map((p, i) => (
          <span key={p.id} className="inline-flex items-center gap-1">
            {i > 0 && <ChevronRight className="h-3 w-3" />}
            <button type="button" className={cn('hover:underline', i === path.length - 1 && 'font-semibold text-foreground')} onClick={() => props.onOpenFolder(p.id)}>
              {p.short_name}
            </button>
          </span>
        ))}
      </div>

      {/* Phiếu thông tin */}
      <div className={cn('rounded-md border bg-background', red ? 'border-red-700 ring-1 ring-red-700/30' : 'border-border')}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
          <div className="min-w-0">
            <div className="font-mono text-xs text-red-700 dark:text-red-400">{folderDirName(f)}</div>
            <h2 className={cn('text-lg font-bold leading-snug', red && 'text-red-700 dark:text-red-400')}>{f.ten_van_ban || f.short_name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <StatusBadge s={f.trang_thai} />
              <DeadlineTag f={f} today={today} />
              {f.trang_thai === 'du_thao' && f.han_ban_hanh && !red && (
                <span className="text-xs text-muted-foreground">Hạn ban hành {fmtDate(f.han_ban_hanh)}</span>
              )}
            </div>
          </div>
          {canEdit && (
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" className="bg-red-700 text-white hover:bg-red-800" onClick={props.onSupersede}>
                <Stamp className="mr-1.5 h-4 w-4" /> Ban hành VB mới thay thế
              </Button>
              <Button size="sm" variant="outline" onClick={props.onEdit}><Pencil className="mr-1.5 h-4 w-4" /> Sửa phiếu / đổi tên</Button>
              <Button size="sm" variant="outline" onClick={props.onAddChild}><FolderPlus className="mr-1.5 h-4 w-4" /> Thư mục con</Button>
              <Button size="sm" variant="outline" className="text-red-700 hover:text-red-800" onClick={props.onDelete} aria-label="Xoá thư mục">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
        <InfoGrid info={f} />
      </div>

      {/* Thư mục con */}
      {subfolders.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Thư mục văn bản trực thuộc ({subfolders.length})</div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {subfolders.map(s => (
              <button key={s.id} type="button" onClick={() => props.onOpenFolder(s.id)}
                className={cn('flex items-start gap-2 rounded-md border bg-background p-2.5 text-left text-sm hover:border-red-700',
                  isDeadlineNear(s, today) && 'border-red-700 bg-red-50 dark:bg-red-950/40')}>
                <Folder className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
                <span className="min-w-0 flex-1">
                  <span className={cn('block font-medium leading-snug', isDeadlineNear(s, today) && 'text-red-700 dark:text-red-400')}>{s.short_name}</span>
                  <span className="mt-1 flex flex-wrap gap-1"><StatusBadge s={s.trang_thai} /><DeadlineTag f={s} today={today} /></span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3 ngăn */}
      <div className="rounded-md border bg-background">
        <div className="flex overflow-x-auto border-b">
          {COMPARTMENTS.map(c => {
            const n = byComp(c.n).length
            return (
              <button key={c.n} type="button" onClick={() => props.onTab(c.n)}
                className={cn('-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium sm:px-4',
                  tab === c.n ? 'border-red-700 text-red-800 dark:text-red-300' : 'border-transparent text-muted-foreground hover:text-foreground')}>
                {c.title} <span className="ml-1 rounded-full bg-muted px-1.5 text-xs">{c.n === 2 ? versions.length : n}</span>
              </button>
            )
          })}
        </div>
        <div className="p-3 sm:p-4">
          <p className="mb-3 text-xs text-muted-foreground">{COMPARTMENTS[tab - 1].hint}</p>
          {tab === 1 && <CurrentPanel folder={f} files={byComp(1)} canEdit={canEdit} onView={props.onView} reload={props.reload} />}
          {tab === 2 && <HistoryPanel folder={f} versions={versions} files={byComp(2)} canEdit={canEdit} onView={props.onView} reload={props.reload} />}
          {tab === 3 && <BuildPanel folder={f} files={byComp(3)} canEdit={canEdit} onView={props.onView} reload={props.reload} />}
        </div>
      </div>
    </div>
  )
}

function InfoGrid({ info, compact }: { info: Partial<RegInfo>; compact?: boolean }) {
  const rows = INFO_FIELDS.filter(x => x.key !== 'ten_van_ban')
  return (
    <dl className={cn('grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2', compact ? 'px-3 py-2' : 'px-4 py-3')}>
      {rows.map(r => {
        const v = info[r.key]
        const shown = r.type === 'date' ? fmtDate(v) : v
        return (
          <div key={r.key} className={cn('min-w-0', r.type === 'area' && 'sm:col-span-2')}>
            <dt className="text-xs text-muted-foreground">{r.label}</dt>
            <dd className={cn('whitespace-pre-wrap break-words', !shown && 'text-muted-foreground/60')}>{shown || '—'}</dd>
          </div>
        )
      })}
    </dl>
  )
}

// ─── Danh sách file ──────────────────────────────────────────────────────────

function FileList(props: {
  files: RegFile[]
  canEdit: boolean
  onView: (f: ViewableFile) => void
  reload: () => Promise<void>
  reorder?: boolean
  empty: string
}) {
  const { files, canEdit, reorder } = props
  const [busy, setBusy] = useState<string | null>(null)

  const download = async (f: RegFile) => {
    try {
      window.location.href = await getRegFileUrl(f.storage_path, f.file_name)
    } catch (e) {
      window.alert(errorText(e, 'Không tải được file.'))
    }
  }
  const rename = async (f: RegFile) => {
    const name = window.prompt('Tên file mới:', f.file_name)?.trim()
    if (!name || name === f.file_name) return
    setBusy(f.id)
    try { await updateRegFile(f.id, { file_name: name }); await props.reload() }
    catch (e) { window.alert(errorText(e, 'Không đổi được tên.')) }
    finally { setBusy(null) }
  }
  const remove = async (f: RegFile) => {
    if (!window.confirm(`Xoá file "${f.file_name}"? Không khôi phục được.`)) return
    setBusy(f.id)
    try {
      await deleteRegFile(f)
      if (reorder) {
        for (const ch of renumberSteps(files.filter(x => x.id !== f.id))) await updateRegFile(ch.id, ch)
      }
      await props.reload()
    } catch (e) { window.alert(errorText(e, 'Không xoá được file.')) }
    finally { setBusy(null) }
  }
  const move = async (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= files.length) return
    const next = [...files]
    ;[next[i], next[j]] = [next[j], next[i]]
    setBusy(files[i].id)
    try {
      for (const ch of renumberSteps(next)) await updateRegFile(ch.id, ch)
      await props.reload()
    } catch (e) { window.alert(errorText(e, 'Không sắp xếp được.')) }
    finally { setBusy(null) }
  }

  if (!files.length) return <div className="rounded border border-dashed p-5 text-center text-sm text-muted-foreground">{props.empty}</div>
  return (
    <ul className="divide-y rounded border">
      {files.map((f, i) => (
        <li key={f.id} className="flex items-center gap-2 px-2.5 py-2 text-sm">
          <FileText className={cn('h-4 w-4 shrink-0', /\.pdf$/i.test(f.file_name) ? 'text-red-700' : 'text-muted-foreground')} />
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => props.onView(f)}>
            <div className="truncate font-medium hover:underline" title={f.file_name}>{f.file_name}</div>
            <div className="text-xs text-muted-foreground">{[fmtSize(f.file_size), fmtDate(f.uploaded_at)].filter(Boolean).join(' · ')}</div>
          </button>
          {busy === f.id && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
          <div className="flex shrink-0 items-center">
            {canEdit && reorder && (
              <>
                <IconBtn label="Lên" disabled={i === 0 || !!busy} onClick={() => void move(i, -1)}><ArrowUp className="h-4 w-4" /></IconBtn>
                <IconBtn label="Xuống" disabled={i === files.length - 1 || !!busy} onClick={() => void move(i, 1)}><ArrowDown className="h-4 w-4" /></IconBtn>
              </>
            )}
            <IconBtn label="Xem" onClick={() => props.onView(f)}><Eye className="h-4 w-4" /></IconBtn>
            <IconBtn label="Tải về" onClick={() => void download(f)}><Download className="h-4 w-4" /></IconBtn>
            {canEdit && (
              <>
                <IconBtn label="Đổi tên" disabled={!!busy} onClick={() => void rename(f)}><Pencil className="h-4 w-4" /></IconBtn>
                <IconBtn label="Xoá" disabled={!!busy} onClick={() => void remove(f)} danger><Trash2 className="h-4 w-4" /></IconBtn>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

function IconBtn({ label, onClick, disabled, danger, children }: {
  label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode
}) {
  return (
    <button type="button" title={label} aria-label={label} disabled={disabled} onClick={onClick}
      className={cn('rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30',
        danger && 'hover:text-red-700')}>
      {children}
    </button>
  )
}

/** Nút chọn file + tải lên (nhiều file). */
function UploadButton({ label, onFiles, busy }: { label: string; onFiles: (files: File[]) => void; busy: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={ref} type="file" multiple accept={ACCEPT_FILES} className="hidden"
        onChange={e => { const l = Array.from(e.target.files ?? []); e.target.value = ''; if (l.length) onFiles(l) }} />
      <Button size="sm" variant="outline" disabled={busy} onClick={() => ref.current?.click()}>
        {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />} {label}
      </Button>
    </>
  )
}

function useUploader(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const run = async (jobs: (() => Promise<unknown>)[]) => {
    setBusy(true)
    setMsg(null)
    const errs: string[] = []
    for (let i = 0; i < jobs.length; i++) {
      setMsg(`Đang tải lên ${i + 1}/${jobs.length}…`)
      try { await jobs[i]() } catch (e) { errs.push(errorText(e, 'Lỗi tải file')) }
    }
    await reload()
    setBusy(false)
    setMsg(errs.length ? `Lỗi: ${errs.join('; ')}` : null)
  }
  return { busy, msg, run }
}

// ─── Ngăn 01 ─────────────────────────────────────────────────────────────────

function CurrentPanel({ folder, files, canEdit, onView, reload }: {
  folder: RegFolder; files: RegFile[]; canEdit: boolean; onView: (f: ViewableFile) => void; reload: () => Promise<void>
}) {
  const up = useUploader(reload)
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <UploadButton label="Tải file lên ngăn 01" busy={up.busy} onFiles={list => void up.run(list.map((file, i) => () =>
            uploadRegFile({ folder_id: folder.id, compartment: 1, file, file_name: file.name, sort_order: files.length + i + 1 })))} />
          {up.msg && <span className={cn('text-xs', up.msg.startsWith('Lỗi') ? 'text-red-700' : 'text-muted-foreground')}>{up.msg}</span>}
        </div>
      )}
      <FileList files={files} canEdit={canEdit} onView={onView} reload={reload}
        empty="Ngăn 01 đang trống — chưa có văn bản hiện hành." />
    </div>
  )
}

// ─── Ngăn 02 ─────────────────────────────────────────────────────────────────

function HistoryPanel({ folder, versions, files, canEdit, onView, reload }: {
  folder: RegFolder; versions: RegVersion[]; files: RegFile[]; canEdit: boolean
  onView: (f: ViewableFile) => void; reload: () => Promise<void>
}) {
  const [openIds, setOpenIds] = useState<Set<string>>(new Set(versions.slice(0, 1).map(v => v.id)))
  const [editV, setEditV] = useState<RegVersion | 'new' | null>(null)
  const up = useUploader(reload)

  const removeVersion = async (v: RegVersion) => {
    const fl = files.filter(x => x.version_id === v.id)
    if (!window.confirm(`Xoá thư mục "${v.name}" cùng ${fl.length} file? Không khôi phục được.`)) return
    try { await deleteRegVersion(v.id, fl.map(x => x.storage_path)); await reload() }
    catch (e) { window.alert(errorText(e, 'Không xoá được.')) }
  }

  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditV('new')}><Plus className="mr-1.5 h-4 w-4" /> Thêm thư mục văn bản cũ</Button>
          {up.msg && <span className={cn('text-xs', up.msg.startsWith('Lỗi') ? 'text-red-700' : 'text-muted-foreground')}>{up.msg}</span>}
        </div>
      )}
      {versions.length === 0 ? (
        <div className="rounded border border-dashed p-5 text-center text-sm text-muted-foreground">
          Chưa có văn bản thời kỳ trước. Khi bấm “Ban hành VB mới thay thế”, ngăn 01 hiện tại sẽ tự chuyển vào đây.
        </div>
      ) : (
        <ul className="space-y-2">
          {versions.map(v => {
            const fl = files.filter(x => x.version_id === v.id)
            const isOpen = openIds.has(v.id)
            return (
              <li key={v.id} className="rounded border">
                <div className="flex items-center gap-2 px-2.5 py-2">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm"
                    onClick={() => setOpenIds(p => { const n = new Set(p); if (n.has(v.id)) n.delete(v.id); else n.add(v.id); return n })}>
                    {isOpen ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                    {isOpen ? <FolderOpen className="h-4 w-4 shrink-0 text-red-700" /> : <Folder className="h-4 w-4 shrink-0 text-red-700" />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono font-medium">{v.name}</span>
                      {v.info.ten_van_ban && <span className="block truncate text-xs text-muted-foreground">{v.info.ten_van_ban}</span>}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">{fl.length} file</span>
                  </button>
                  {canEdit && (
                    <div className="flex shrink-0">
                      <IconBtn label="Sửa thông tin" onClick={() => setEditV(v)}><Pencil className="h-4 w-4" /></IconBtn>
                      <IconBtn label="Xoá" danger onClick={() => void removeVersion(v)}><Trash2 className="h-4 w-4" /></IconBtn>
                    </div>
                  )}
                </div>
                {isOpen && (
                  <div className="space-y-2 border-t bg-muted/30 p-2.5">
                    <div className="rounded border bg-background">
                      <div className="flex items-center gap-2 border-b px-3 py-1.5 text-xs">
                        <span className="font-semibold">Phiếu thông tin</span>
                        <StatusBadge s={v.info.trang_thai ?? 'da_thay_the'} />
                      </div>
                      <InfoGrid info={v.info} compact />
                    </div>
                    {canEdit && (
                      <UploadButton label="Tải file vào thư mục này" busy={up.busy} onFiles={list => void up.run(list.map((file, i) => () =>
                        uploadRegFile({ folder_id: folder.id, compartment: 2, version_id: v.id, file, file_name: file.name, sort_order: fl.length + i + 1 })))} />
                    )}
                    <FileList files={fl} canEdit={canEdit} onView={onView} reload={reload} empty="Thư mục chưa có file." />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {editV && (
        <VersionDialog folder={folder} version={editV === 'new' ? null : editV}
          onClose={() => setEditV(null)}
          onSaved={async id => { setEditV(null); await reload(); setOpenIds(p => new Set([...p, id])) }} />
      )}
    </div>
  )
}

function VersionDialog({ folder, version, onClose, onSaved }: {
  folder: RegFolder; version: RegVersion | null; onClose: () => void; onSaved: (id: string) => Promise<void>
}) {
  const [name, setName] = useState(version?.name ?? `${new Date().getFullYear() - 1}_`)
  const [info, setInfo] = useState<RegInfo>({ ...EMPTY_INFO, ...(version?.info ?? {}) })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const yearOk = /^\d{4}_/.test(name.trim())

  const save = async () => {
    if (!yearOk) { setErr('Tên thư mục phải bắt đầu bằng năm ban hành, ví dụ "2019_QĐ 32-QĐ-V75".'); return }
    setBusy(true)
    setErr(null)
    try {
      const clean = Object.fromEntries(Object.entries(info).map(([k, v]) => [k, blank(v as string | null)])) as unknown as RegInfo
      const payload = { ...clean, trang_thai: 'da_thay_the' as const }
      let id = version?.id
      if (!id) id = (await createRegVersion(folder.id, name.trim())).id
      await updateRegVersion(id, { name: name.trim(), info: payload })
      await onSaved(id)
    } catch (e) {
      setErr(errorText(e, 'Không lưu được.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{version ? 'Sửa thư mục văn bản cũ' : 'Thêm thư mục văn bản thời kỳ trước'}</DialogTitle>
          <DialogDescription>Ngăn 02 của “{folder.short_name}”. Tên bắt đầu bằng năm ban hành để tự xếp theo thời kỳ.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Tên thư mục *</Label>
            <Input value={name} onChange={e => setName(e.target.value)} placeholder="2019_QĐ 32-QĐ-V75" className="font-mono" />
          </div>
          <InfoFields info={info} onChange={setInfo} />
          {err && <p className="text-sm text-red-700">{err}</p>}
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Huỷ</Button>
          <Button className="bg-red-700 text-white hover:bg-red-800" disabled={busy} onClick={() => void save()}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Lưu
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Ngăn 03 ─────────────────────────────────────────────────────────────────

function BuildPanel({ folder, files, canEdit, onView, reload }: {
  folder: RegFolder; files: RegFile[]; canEdit: boolean; onView: (f: ViewableFile) => void; reload: () => Promise<void>
}) {
  const [kind, setKind] = useState<string>(STEP_KINDS[0])
  const [draftNo, setDraftNo] = useState(() => nextDraftNo(files))
  const [note, setNote] = useState('')
  const up = useUploader(reload)
  useEffect(() => { setDraftNo(nextDraftNo(files)) }, [files])

  const preview = stepFileName(files.length + 1, kind, draftNo, note, 'x.pdf').replace(/\.pdf$/, '.…')

  const onFiles = (list: File[]) => void up.run(list.map((file, i) => () =>
    uploadRegFile({
      folder_id: folder.id, compartment: 3, file, sort_order: files.length + i + 1,
      file_name: stepFileName(files.length + i + 1, kind, draftNo + (kind.includes('{n}') ? i : 0), note, file.name),
    }))).then(() => setNote(''))

  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="rounded border bg-muted/30 p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_90px_1fr]">
            <div>
              <Label className="text-xs">Loại hồ sơ</Label>
              <Select value={kind} onChange={e => setKind(e.target.value)}>
                {STEP_KINDS.map(k => <option key={k} value={k}>{STEP_KIND_LABEL[k]}</option>)}
              </Select>
            </div>
            <div>
              <Label className="text-xs">Lần</Label>
              <Input type="number" min={1} value={draftNo} disabled={!kind.includes('{n}')}
                onChange={e => setDraftNo(Math.max(1, Number(e.target.value) || 1))} />
            </div>
            <div>
              <Label className="text-xs">Mô tả thêm (tuỳ chọn)</Label>
              <Input value={note} onChange={e => setNote(e.target.value)} placeholder="VD: Phong Tai chinh" />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <UploadButton label="Tải lên ngăn 03" busy={up.busy} onFiles={onFiles} />
            <span className="text-xs text-muted-foreground">Tên file sẽ là: <span className="font-mono text-foreground">{preview}</span></span>
            {up.msg && <span className={cn('text-xs', up.msg.startsWith('Lỗi') ? 'text-red-700' : 'text-muted-foreground')}>{up.msg}</span>}
          </div>
        </div>
      )}
      <FileList files={files} canEdit={canEdit} onView={onView} reload={reload} reorder
        empty="Chưa có hồ sơ xây dựng. Xếp theo thứ tự: căn cứ pháp lý, tờ trình, dự thảo lần 1, 2, 3…, ý kiến góp ý, biên bản họp, bản trình ký." />
      {canEdit && files.length > 1 && (
        <p className="text-xs text-muted-foreground">Dùng mũi tên ↑↓ để sắp lại thứ tự — số đầu tên file (01_, 02_…) tự đánh lại.</p>
      )}
    </div>
  )
}

// ─── Hộp thoại thư mục / phiếu thông tin ─────────────────────────────────────

function InfoFields({ info, onChange }: { info: RegInfo; onChange: (i: RegInfo) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {INFO_FIELDS.map(fd => (
        <div key={fd.key} className={cn(fd.type === 'area' || fd.key === 'ten_van_ban' ? 'sm:col-span-2' : '')}>
          <Label>{fd.label}</Label>
          {fd.type === 'area' ? (
            <Textarea rows={2} value={info[fd.key] ?? ''} onChange={e => onChange({ ...info, [fd.key]: e.target.value })} />
          ) : (
            <Input type={fd.type === 'date' ? 'date' : 'text'} value={info[fd.key] ?? ''}
              onChange={e => onChange({ ...info, [fd.key]: e.target.value || null })} />
          )}
        </div>
      ))}
    </div>
  )
}

function FolderDialog({ state, folders, byId, onClose, onSaved }: {
  state: { mode: 'create'; parentId: string | null } | { mode: 'edit'; folder: RegFolder }
  folders: RegFolder[]
  byId: Map<string, RegFolder>
  onClose: () => void
  onSaved: (id: string | null) => Promise<void>
}) {
  const init = state.mode === 'edit' ? state.folder : null
  const [code, setCode] = useState(init?.code ?? '')
  const [shortName, setShortName] = useState(init?.short_name ?? '')
  const [parentId, setParentId] = useState<string | null>(state.mode === 'edit' ? state.folder.parent_id : state.parentId)
  const [status, setStatus] = useState<RegStatus>(init?.trang_thai ?? 'du_thao')
  const [deadline, setDeadline] = useState(init?.han_ban_hanh ?? '')
  const [info, setInfo] = useState<RegInfo>(() => {
    const i = { ...EMPTY_INFO }
    if (init) for (const k of Object.keys(EMPTY_INFO) as (keyof RegInfo)[]) i[k] = init[k]
    return i
  })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // Không cho chọn chính nó hoặc con cháu làm thư mục cha
  const parentOptions = useMemo(() => {
    const banned = new Set<string>()
    if (init) {
      banned.add(init.id)
      let grew = true
      while (grew) {
        grew = false
        for (const f of folders) if (f.parent_id && banned.has(f.parent_id) && !banned.has(f.id)) { banned.add(f.id); grew = true }
      }
    }
    return folders.filter(f => !banned.has(f.id))
      .map(f => ({ id: f.id, label: folderPath(f.id, byId).map(p => p.short_name).join(' › ') }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi'))
  }, [folders, byId, init])

  const save = async () => {
    if (!shortName.trim()) { setErr('Nhập tên ngắn của thư mục.'); return }
    setBusy(true)
    setErr(null)
    const payload: RegFolderInput = {
      code: code.trim(),
      short_name: shortName.trim(),
      parent_id: parentId,
      trang_thai: status,
      han_ban_hanh: deadline || null,
      ...Object.fromEntries(Object.entries(info).map(([k, v]) => [k, blank(v as string | null)])),
    }
    if (!payload.ten_van_ban) payload.ten_van_ban = shortName.trim()
    try {
      if (init) {
        await updateRegFolder(init.id, payload)
        await onSaved(init.id)
      } else {
        const siblings = folders.filter(f => f.parent_id === parentId)
        const created = await createRegFolder({ ...payload, sort_order: siblings.reduce((m, f) => Math.max(m, f.sort_order), 0) + 1 })
        await onSaved(created.id)
      }
    } catch (e) {
      setErr(errorText(e, 'Không lưu được thư mục.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{init ? 'Sửa phiếu thông tin / đổi tên thư mục' : 'Tạo thư mục quy chế mới'}</DialogTitle>
          <DialogDescription>
            {init ? 'Đổi số hiệu ngắn, tên ngắn hoặc thông tin văn bản.' : 'Thư mục mới tự có sẵn 3 ngăn: 01 Văn bản hiện hành, 02 Văn bản thời kỳ trước, 03 Hồ sơ xây dựng.'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
            <div>
              <Label>Số hiệu ngắn</Label>
              <Input value={code} onChange={e => setCode(e.target.value)} placeholder="3575" />
            </div>
            <div>
              <Label>Tên ngắn *</Label>
              <Input value={shortName} onChange={e => setShortName(e.target.value)} placeholder="Quy chế làm việc" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Tên thư mục: <span className="font-mono text-red-700 dark:text-red-400">{folderDirName({ code, short_name: shortName || '…' })}</span>
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-3">
              <Label>Thuộc thư mục</Label>
              <Select value={parentId ?? ''} onChange={e => setParentId(e.target.value || null)}>
                <option value="">— Thư mục gốc —</option>
                {parentOptions.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Label>Trạng thái</Label>
              <Select value={status} onChange={e => setStatus(e.target.value as RegStatus)}>
                {(Object.keys(REG_STATUS_LABEL) as RegStatus[]).map(s => <option key={s} value={s}>{REG_STATUS_LABEL[s]}</option>)}
              </Select>
            </div>
            <div>
              <Label>Hạn ban hành</Label>
              <Input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} />
            </div>
          </div>
          <div className="border-t pt-3">
            <div className="mb-2 text-sm font-semibold">Phiếu thông tin văn bản</div>
            <InfoFields info={info} onChange={setInfo} />
          </div>
          {err && <p className="text-sm text-red-700">{err}</p>}
        </div>
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Huỷ</Button>
          <Button className="bg-red-700 text-white hover:bg-red-800" disabled={busy} onClick={() => void save()}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} {init ? 'Lưu' : 'Tạo thư mục'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SupersedeDialog({ folder, fileCount, onClose, onDone }: {
  folder: RegFolder; fileCount: number; onClose: () => void; onDone: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const year = folder.ngay_ban_hanh?.slice(0, 4) ?? String(new Date().getFullYear())
  const target = `${year}_${(folder.so_hieu ?? '').replace(/\//g, '-').trim() || folder.code || folder.short_name}`

  const go = async () => {
    setBusy(true)
    setErr(null)
    try {
      await supersedeRegFolder(folder.id)
      await onDone()
    } catch (e) {
      setErr(errorText(e, 'Không ban hành thay thế được.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent onClose={onClose}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Stamp className="h-5 w-5 text-red-700" /> Ban hành văn bản mới thay thế</DialogTitle>
          <DialogDescription>{folder.ten_van_ban || folder.short_name}</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-1.5 pl-5 text-sm">
          <li>Chuyển toàn bộ <b>{fileCount} file</b> ở ngăn 01 sang ngăn 02, vào thư mục con <span className="font-mono text-red-700">{target}</span>.</li>
          <li>Lưu phiếu thông tin hiện tại vào thư mục con đó (trạng thái “Đã bị thay thế”).</li>
          <li>Để trống ngăn 01; phiếu chuyển sang “Đang dự thảo”, ghi “Văn bản bị thay thế: {folder.so_hieu || target}”.</li>
        </ol>
        <p className="mt-2 text-xs text-muted-foreground">Ngăn 03 (hồ sơ xây dựng) giữ nguyên. Sau đó nhập thông tin văn bản mới và tải bản ký vào ngăn 01.</p>
        {!folder.ngay_ban_hanh && <p className="mt-2 text-xs text-amber-700">Phiếu chưa có ngày ban hành — thư mục con sẽ lấy năm hiện tại.</p>}
        {err && <p className="mt-2 text-sm text-red-700">{err}</p>}
        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={onClose}>Huỷ</Button>
          <Button className="bg-red-700 text-white hover:bg-red-800" disabled={busy} onClick={() => void go()}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Xác nhận ban hành thay thế
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Bảng tổng hợp ───────────────────────────────────────────────────────────

interface SummaryRow {
  key: string
  folderId: string
  name: string
  so_hieu: string
  trang_thai: RegStatus
  nguoi_phu_trach: string
  ngay_hieu_luc: string | null
  han: string | null
  path: string
  red: boolean
}

function SummaryTable({ data, byId, today, onOpen }: {
  data: RegData; byId: Map<string, RegFolder>; today: string; onOpen: (id: string) => void
}) {
  const [status, setStatus] = useState<RegStatus | 'all'>('all')
  const [withOld, setWithOld] = useState(true)
  const [q, setQ] = useState('')

  const rows = useMemo<SummaryRow[]>(() => {
    const out: SummaryRow[] = []
    const ordered = [...data.folders].sort((a, b) =>
      folderPath(a.id, byId).map(p => String(p.sort_order).padStart(4, '0') + p.short_name).join('/')
        .localeCompare(folderPath(b.id, byId).map(p => String(p.sort_order).padStart(4, '0') + p.short_name).join('/'), 'vi'))
    for (const f of ordered) {
      const path = folderPath(f.id, byId).slice(0, -1).map(p => p.short_name).join(' › ')
      if (matchesQuery(f, [], q)) {
        out.push({
          key: f.id, folderId: f.id, name: f.ten_van_ban || f.short_name, so_hieu: f.so_hieu ?? '', trang_thai: f.trang_thai,
          nguoi_phu_trach: f.nguoi_phu_trach ?? '', ngay_hieu_luc: f.ngay_hieu_luc, han: f.trang_thai === 'du_thao' ? f.han_ban_hanh : null,
          path, red: isDeadlineNear(f, today),
        })
      }
      if (withOld) {
        for (const v of sortVersions(data.versions.filter(x => x.folder_id === f.id))) {
          const name = v.info.ten_van_ban || v.name
          if (q.trim() && !matchesQuery({ ...f, ...EMPTY_INFO, ...v.info, short_name: v.name, code: '' } as RegFolder, [v], q)) continue
          out.push({
            key: v.id, folderId: f.id, name, so_hieu: v.info.so_hieu ?? v.name, trang_thai: 'da_thay_the',
            nguoi_phu_trach: v.info.nguoi_phu_trach ?? '', ngay_hieu_luc: v.info.ngay_hieu_luc ?? null, han: null,
            path: [path, f.short_name, '02'].filter(Boolean).join(' › '), red: false,
          })
        }
      }
    }
    return status === 'all' ? out : out.filter(r => r.trang_thai === status)
  }, [data, byId, today, status, withOld, q])

  const counts = useMemo(() => {
    const c: Record<RegStatus, number> = { du_thao: 0, hien_hanh: 0, da_thay_the: data.versions.length }
    for (const f of data.folders) c[f.trang_thai]++
    return c
  }, [data])

  const doExport = () => void exportRegSummary(rows.map((r, i) => ({
    'STT': String(i + 1),
    'Tên văn bản': r.name,
    'Số hiệu': r.so_hieu,
    'Trạng thái': REG_STATUS_LABEL[r.trang_thai],
    'Người phụ trách': r.nguoi_phu_trach,
    'Ngày hiệu lực': fmtDate(r.ngay_hieu_luc),
    'Hạn ban hành': fmtDate(r.han),
    'Thư mục': r.path,
  })), `Tong_hop_van_ban_quy_che_${today}.xlsx`)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={q} onChange={e => setQ(e.target.value)} className="pl-8" placeholder="Tìm số hiệu, tên, người phụ trách, năm…" />
        </div>
        <Select value={status} onChange={e => setStatus(e.target.value as RegStatus | 'all')} className="w-auto">
          <option value="all">Tất cả trạng thái</option>
          {(Object.keys(REG_STATUS_LABEL) as RegStatus[]).map(s => <option key={s} value={s}>{REG_STATUS_LABEL[s]} ({counts[s]})</option>)}
        </Select>
        <label className="flex h-10 items-center gap-1.5 text-sm">
          <input type="checkbox" checked={withOld} onChange={e => setWithOld(e.target.checked)} className="accent-red-700" />
          Gồm văn bản thời kỳ trước
        </label>
        <Button size="sm" className="h-10 bg-red-700 text-white hover:bg-red-800" onClick={doExport} disabled={!rows.length}>
          <FileSpreadsheet className="mr-1.5 h-4 w-4" /> Xuất Excel
        </Button>
      </div>

      {/* Máy tính: bảng; điện thoại: thẻ */}
      <div className="hidden overflow-x-auto rounded-md border md:block">
        <table className="w-full text-sm">
          <thead className="border-b-2 border-red-700 bg-muted/40 text-left text-xs uppercase tracking-wide">
            <tr>
              <th className="px-3 py-2 w-10">STT</th>
              <th className="px-3 py-2">Tên văn bản</th>
              <th className="px-3 py-2">Số hiệu</th>
              <th className="px-3 py-2">Trạng thái</th>
              <th className="px-3 py-2">Người phụ trách</th>
              <th className="px-3 py-2">Ngày hiệu lực</th>
              <th className="px-3 py-2">Hạn ban hành</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r, i) => (
              <tr key={r.key} className={cn('cursor-pointer hover:bg-muted/50', r.red && 'bg-red-50 dark:bg-red-950/40', r.trang_thai === 'da_thay_the' && 'text-muted-foreground')}
                onClick={() => onOpen(r.folderId)}>
                <td className="px-3 py-2 text-muted-foreground">{i + 1}</td>
                <td className="px-3 py-2">
                  <div className={cn('font-medium', r.red && 'text-red-700 dark:text-red-400')}>{r.name}</div>
                  {r.path && <div className="text-xs text-muted-foreground">{r.path}</div>}
                </td>
                <td className="px-3 py-2 font-mono text-xs">{r.so_hieu}</td>
                <td className="px-3 py-2"><StatusBadge s={r.trang_thai} /></td>
                <td className="px-3 py-2">{r.nguoi_phu_trach}</td>
                <td className="px-3 py-2 whitespace-nowrap">{fmtDate(r.ngay_hieu_luc)}</td>
                <td className={cn('px-3 py-2 whitespace-nowrap', r.red && 'font-semibold text-red-700 dark:text-red-400')}>{fmtDate(r.han)}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Không có văn bản phù hợp.</td></tr>}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 md:hidden">
        {rows.map(r => (
          <li key={r.key}>
            <button type="button" onClick={() => onOpen(r.folderId)}
              className={cn('w-full rounded-md border bg-background p-3 text-left text-sm', r.red && 'border-red-700 bg-red-50 dark:bg-red-950/40')}>
              <div className={cn('font-medium', r.red && 'text-red-700 dark:text-red-400')}>{r.name}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <StatusBadge s={r.trang_thai} />
                {r.so_hieu && <span className="font-mono">{r.so_hieu}</span>}
                {r.nguoi_phu_trach && <span>· {r.nguoi_phu_trach}</span>}
                {r.ngay_hieu_luc && <span>· HL {fmtDate(r.ngay_hieu_luc)}</span>}
                {r.han && <span className={cn(r.red && 'font-semibold text-red-700')}>· Hạn {fmtDate(r.han)}</span>}
              </div>
            </button>
          </li>
        ))}
        {!rows.length && <li className="p-6 text-center text-sm text-muted-foreground">Không có văn bản phù hợp.</li>}
      </ul>
      <p className="text-xs text-muted-foreground">{rows.length} văn bản · bấm vào dòng để mở thư mục.</p>
    </div>
  )
}
