/**
 * /office/incoming — Văn phòng cá nhân › Văn bản đến (v0.33, migration 027).
 *
 * - Upload nhiều file (PDF/DOCX...) → client tự đọc text, bóc tách nơi ban
 *   hành / số ký hiệu / ngày VB / trích yếu / hạn xử lý (src/lib/docExtract.ts),
 *   tự phân loại vào đầu mục công việc theo từ khoá và đặt lại tên file theo
 *   văn bản. Người dùng xem lại & sửa trong dialog.
 * - Đầu mục công việc do người dùng tự tạo (kèm từ khoá phân loại).
 * - Ô check hoàn thành → văn bản chuyển sang "Đã hoàn thành".
 * - Dữ liệu RIÊNG từng tài khoản (RLS owner_id = auth.uid()).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, CheckCircle2, Download, Eye, FileInput, FolderCog, Inbox, Loader2, Paperclip, Pencil,
  Plus, RotateCw, ScanText, Search, Sparkles, StickyNote, Trash2, Upload, Wand2, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { DocViewer, type ViewableFile } from '@/components/DocViewer'
import { useAuth } from '@/contexts/AuthContext'
import {
  createOfficeCategories, createOfficeIncomingDoc, deleteOfficeCategory, deleteOfficeDocReply,
  deleteOfficeIncomingDocs, getOfficeDocUrl, listOfficeCategories, listOfficeDocReplies,
  listOfficeDocTexts, listOfficeIncomingDocs, updateOfficeCategory, updateOfficeIncomingDoc,
  uploadOfficeDocReply, type OfficeCategoryInput,
} from '@/lib/api'
import {
  CONTENT_TEXT_MAX, analyzeDocFile, buildDocFileName, classifyDoc, learnIssuers,
} from '@/lib/docExtract'
import type { OfficeDocCategory, OfficeDocReply, OfficeIncomingDoc } from '@/lib/types'
import { cn } from '@/lib/utils'

const ACCEPT = '.pdf,.docx,.doc,.txt,.xlsx,.xls,.jpg,.jpeg,.png'
const SOON_DAYS = 3

/** Bảng màu đầu mục — chuỗi class tĩnh để Tailwind giữ lại khi build. */
const COLORS: Record<string, { label: string; chip: string; dot: string }> = {
  slate:  { label: 'Xám',      chip: 'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700', dot: 'bg-slate-500' },
  blue:   { label: 'Xanh dương', chip: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950 dark:text-blue-200 dark:border-blue-900', dot: 'bg-blue-500' },
  green:  { label: 'Xanh lá',  chip: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-950 dark:text-green-200 dark:border-green-900', dot: 'bg-green-500' },
  amber:  { label: 'Vàng',     chip: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-900', dot: 'bg-amber-500' },
  red:    { label: 'Đỏ',       chip: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950 dark:text-red-200 dark:border-red-900', dot: 'bg-red-500' },
  purple: { label: 'Tím',      chip: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950 dark:text-purple-200 dark:border-purple-900', dot: 'bg-purple-500' },
  teal:   { label: 'Xanh ngọc', chip: 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950 dark:text-teal-200 dark:border-teal-900', dot: 'bg-teal-500' },
  pink:   { label: 'Hồng',     chip: 'bg-pink-100 text-pink-800 border-pink-200 dark:bg-pink-950 dark:text-pink-200 dark:border-pink-900', dot: 'bg-pink-500' },
}
const colorOf = (c: string | undefined) => COLORS[c ?? 'slate'] ?? COLORS.slate

/** Bộ đầu mục gợi ý cho người mới dùng — sửa/xoá tuỳ ý. */
const SUGGESTED_CATEGORIES: OfficeCategoryInput[] = [
  { name: 'Tài chính – Kế toán', color: 'green', sort_order: 1, keywords: ['tài chính', 'kế toán', 'ngân sách', 'kinh phí', 'dự toán', 'quyết toán', 'thanh toán', 'tạm ứng', 'thu chi', 'tài sản'] },
  { name: 'Tổ chức – Cán bộ', color: 'blue', sort_order: 2, keywords: ['cán bộ', 'nhân sự', 'tuyển dụng', 'bổ nhiệm', 'điều động', 'nâng lương', 'nâng bậc', 'biên chế', 'đào tạo', 'bồi dưỡng', 'tiền lương'] },
  { name: 'Thi đua – Khen thưởng', color: 'amber', sort_order: 3, keywords: ['thi đua', 'khen thưởng', 'kỷ luật', 'danh hiệu', 'bằng khen', 'giấy khen'] },
  { name: 'Đảng – Đoàn thể', color: 'red', sort_order: 4, keywords: ['đảng ủy', 'đảng uỷ', 'chi bộ', 'đảng viên', 'công đoàn', 'đoàn thanh niên', 'phụ nữ', 'cựu chiến binh'] },
  { name: 'Hành chính – Tổng hợp', color: 'slate', sort_order: 5, keywords: ['hành chính', 'văn thư', 'lưu trữ', 'giao ban', 'lịch công tác', 'hội nghị', 'giấy mời', 'cuộc họp'] },
  { name: 'Kỹ thuật – Hậu cần', color: 'teal', sort_order: 6, keywords: ['kỹ thuật', 'hậu cần', 'xăng dầu', 'trang thiết bị', 'sửa chữa', 'bảo dưỡng', 'phương tiện'] },
  { name: 'An ninh – Bảo vệ', color: 'purple', sort_order: 7, keywords: ['an ninh', 'bảo vệ', 'phòng cháy', 'chữa cháy', 'bảo mật', 'quân sự', 'tự vệ'] },
]

type StatusFilter = 'all' | 'todo' | 'overdue' | 'done'
type SortMode = 'deadline' | 'newest'
const UNCATEGORIZED = '__none__'

// ─── Tiện ích ────────────────────────────────────────────────────────────────

function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso.slice(0, 10) + 'T00:00:00').toLocaleDateString('vi-VN')
}

function daysUntil(iso: string): number {
  const a = new Date(todayIso() + 'T00:00:00').getTime()
  const b = new Date(iso + 'T00:00:00').getTime()
  return Math.round((b - a) / 86_400_000)
}

function errMsg(e: unknown, fallback: string): string {
  if (e instanceof Error) return e.message
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return fallback
}

function DeadlineBadge({ doc }: { doc: OfficeIncomingDoc }) {
  if (!doc.deadline) return <span className="text-muted-foreground">—</span>
  if (doc.is_done) return <span className="text-muted-foreground">{fmtDate(doc.deadline)}</span>
  const n = daysUntil(doc.deadline)
  const label = n < 0 ? `Quá hạn ${-n} ngày` : n === 0 ? 'Hôm nay' : `Còn ${n} ngày`
  const variant = n <= 0 ? 'destructive' : n <= SOON_DAYS ? 'warning' : 'outline'
  return (
    <div className="space-y-0.5">
      <div className="font-medium">{fmtDate(doc.deadline)}</div>
      <Badge variant={variant} className="whitespace-nowrap">{label}</Badge>
    </div>
  )
}

function CategoryChip({ cat }: { cat: OfficeDocCategory | undefined }) {
  if (!cat) return <span className="text-xs text-muted-foreground italic">Chưa phân loại</span>
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', colorOf(cat.color).chip)}>
      {cat.name}
    </span>
  )
}

/** Mở file ở tab mới — mở tab trước khi await để không bị chặn popup. */
async function openDoc(doc: { storage_path: string; file_name: string }, download: boolean) {
  const w = download ? null : window.open('', '_blank')
  try {
    const url = await getOfficeDocUrl(doc.storage_path, download ? doc.file_name : undefined)
    if (w) w.location.href = url
    else window.location.href = url
  } catch (e) {
    w?.close()
    alert(errMsg(e, 'Không mở được file.'))
  }
}

// ─── Dialog sửa thông tin văn bản ────────────────────────────────────────────

function EditDocDialog({ doc, categories, learnedIssuers, onClose, onSaved }: {
  doc: OfficeIncomingDoc
  categories: OfficeDocCategory[]
  learnedIssuers: Map<string, string>
  onClose: () => void
  onSaved: (d: OfficeIncomingDoc) => void
}) {
  const [form, setForm] = useState({
    file_name: doc.file_name,
    category_id: doc.category_id ?? '',
    noi_ban_hanh: doc.noi_ban_hanh ?? '',
    so_ky_hieu: doc.so_ky_hieu ?? '',
    ngay_van_ban: doc.ngay_van_ban ?? '',
    trich_yeu: doc.trich_yeu ?? '',
    deadline: doc.deadline ?? '',
    deadline_note: doc.deadline_note ?? '',
    note: doc.note ?? '',
  })
  const [contentText, setContentText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [rescanning, setRescanning] = useState(false)
  const [info, setInfo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }))

  const renameByDoc = () => {
    set('file_name', buildDocFileName({
      so_ky_hieu: form.so_ky_hieu || null,
      ngay_van_ban: form.ngay_van_ban || null,
      trich_yeu: form.trich_yeu || null,
    }, doc.original_name || doc.file_name))
  }

  /** Tải lại file gốc, đọc + bóc tách lại (khi lần upload đầu đọc thiếu). */
  const rescan = async () => {
    setRescanning(true); setError(null); setInfo(null)
    try {
      const url = await getOfficeDocUrl(doc.storage_path)
      const blob = await (await fetch(url)).blob()
      const file = new File([blob], doc.original_name || doc.file_name, { type: doc.file_type || blob.type })
      const { fields: f, text, ocr } = await analyzeDocFile(file, setInfo, learnedIssuers)
      if (!text.trim() && !f.so_ky_hieu && !f.trich_yeu) {
        setInfo('Không đọc được chữ trong file — vui lòng nhập tay.')
        return
      }
      if (text.trim()) setContentText(text.slice(0, CONTENT_TEXT_MAX))
      setForm(prev => ({
        ...prev,
        noi_ban_hanh: f.noi_ban_hanh ?? prev.noi_ban_hanh,
        so_ky_hieu: f.so_ky_hieu ?? prev.so_ky_hieu,
        ngay_van_ban: f.ngay_van_ban ?? prev.ngay_van_ban,
        trich_yeu: f.trich_yeu ?? prev.trich_yeu,
        deadline: f.deadline ?? prev.deadline,
        deadline_note: f.deadline_note ?? prev.deadline_note,
        category_id: prev.category_id || (classifyDoc(categories, { ...f, content_text: text }) ?? ''),
      }))
      setInfo(`Đã đọc lại thông tin từ file${ocr ? ' (nhận dạng chữ OCR từ bản scan)' : ''} — kiểm tra rồi bấm Lưu.`)
    } catch (e) {
      setError(errMsg(e, 'Không đọc lại được file.'))
    } finally {
      setRescanning(false)
    }
  }

  const onSave = async () => {
    if (!form.file_name.trim()) { setError('Tên file không được để trống.'); return }
    setBusy(true); setError(null)
    try {
      const saved = await updateOfficeIncomingDoc(doc.id, {
        file_name: form.file_name.trim(),
        category_id: form.category_id || null,
        noi_ban_hanh: form.noi_ban_hanh.trim() || null,
        so_ky_hieu: form.so_ky_hieu.trim() || null,
        ngay_van_ban: form.ngay_van_ban || null,
        trich_yeu: form.trich_yeu.trim() || null,
        deadline: form.deadline || null,
        deadline_note: form.deadline_note.trim() || null,
        note: form.note.trim() || null,
        ...(contentText !== null ? { content_text: contentText } : {}),
      })
      onSaved(saved)
    } catch (e) {
      setError(errMsg(e, 'Không lưu được.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="relative">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pencil className="h-5 w-5 text-primary" /> Thông tin văn bản
          </DialogTitle>
          <DialogDescription>
            Thông tin được đọc tự động từ file — kiểm tra lại trước khi lưu.
            {doc.original_name && <> File gốc: <span className="font-medium">{doc.original_name}</span>.</>}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          {info && <Alert variant="info"><AlertDescription>{info}</AlertDescription></Alert>}
          <div className="space-y-1.5">
            <Label htmlFor="od_name">Tên file</Label>
            <div className="flex gap-2">
              <Input id="od_name" value={form.file_name} onChange={e => set('file_name', e.target.value)} />
              <Button type="button" variant="outline" size="icon" onClick={renameByDoc} title="Đặt tên theo số ký hiệu + ngày + trích yếu">
                <Wand2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="od_so">Số, ký hiệu</Label>
              <Input id="od_so" value={form.so_ky_hieu} onChange={e => set('so_ky_hieu', e.target.value)} placeholder="VD: 123/QĐ-UBND" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od_ngay">Ngày văn bản</Label>
              <Input id="od_ngay" type="date" value={form.ngay_van_ban} onChange={e => set('ngay_van_ban', e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="od_noi">Nơi ban hành</Label>
            <Input id="od_noi" value={form.noi_ban_hanh} onChange={e => set('noi_ban_hanh', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="od_ty">Nội dung (trích yếu)</Label>
            <Textarea id="od_ty" rows={3} value={form.trich_yeu} onChange={e => set('trich_yeu', e.target.value)} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="od_dl">Hạn xử lý</Label>
              <Input id="od_dl" type="date" value={form.deadline} onChange={e => set('deadline', e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="od_cat">Đầu mục công việc</Label>
              <Select id="od_cat" value={form.category_id} onChange={e => set('category_id', e.target.value)}>
                <option value="">— Chưa phân loại —</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </div>
          </div>
          {form.deadline_note && (
            <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">Căn cứ hạn: </span>{form.deadline_note}
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="od_note">Ghi chú xử lý</Label>
            <Textarea id="od_note" rows={2} value={form.note} onChange={e => set('note', e.target.value)} />
          </div>
        </div>
        <DialogFooter className="mt-5 flex-wrap gap-2">
          <Button variant="outline" onClick={rescan} disabled={rescanning || busy} className="mr-auto">
            {rescanning ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ScanText className="mr-1.5 h-4 w-4" />}
            Đọc lại từ file
          </Button>
          <Button variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button onClick={onSave} disabled={busy}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Lưu
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Dialog quản lý đầu mục công việc ────────────────────────────────────────

interface CatDraft { id: string | null; name: string; keywords: string; color: string }

function CategoryDialog({ categories, onClose, onChanged }: {
  categories: OfficeDocCategory[]
  onClose: () => void
  onChanged: (reclassify: boolean) => void
}) {
  const [drafts, setDrafts] = useState<CatDraft[]>(() => categories.map(c => ({
    id: c.id, name: c.name, keywords: c.keywords.join(', '), color: c.color,
  })))
  const [reclassify, setReclassify] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const update = (i: number, patch: Partial<CatDraft>) =>
    setDrafts(ds => ds.map((d, j) => (j === i ? { ...d, ...patch } : d)))

  const parseKw = (s: string) => [...new Set(s.split(/[,;\n]/).map(k => k.trim()).filter(Boolean))]

  const onSave = async () => {
    const names = drafts.map(d => d.name.trim())
    if (names.some(n => !n)) { setError('Tên đầu mục không được để trống.'); return }
    if (new Set(names.map(n => n.toLocaleLowerCase('vi'))).size !== names.length) { setError('Có 2 đầu mục trùng tên.'); return }
    setBusy(true); setError(null)
    try {
      const keep = new Set(drafts.filter(d => d.id).map(d => d.id))
      for (const c of categories) {
        if (!keep.has(c.id)) await deleteOfficeCategory(c.id)
      }
      const inserts: OfficeCategoryInput[] = []
      for (const [i, d] of drafts.entries()) {
        const row = { name: d.name.trim(), keywords: parseKw(d.keywords), color: d.color, sort_order: i + 1 }
        if (d.id) await updateOfficeCategory(d.id, row)
        else inserts.push(row)
      }
      if (inserts.length) await createOfficeCategories(inserts)
      onChanged(reclassify)
    } catch (e) {
      setError(errMsg(e, 'Không lưu được đầu mục.'))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="relative">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderCog className="h-5 w-5 text-primary" /> Đầu mục công việc
          </DialogTitle>
          <DialogDescription>
            Văn bản mới tải lên được tự xếp vào đầu mục có nhiều <strong>từ khoá</strong> khớp nhất
            (tên đầu mục cũng được tính là từ khoá). Các từ khoá cách nhau bằng dấu phẩy.
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-3">
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          {drafts.length === 0 && (
            <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
              Chưa có đầu mục nào.
              <div className="mt-2">
                <Button size="sm" variant="outline" onClick={() => setDrafts(SUGGESTED_CATEGORIES.map(c => ({
                  id: null, name: c.name, keywords: c.keywords.join(', '), color: c.color,
                })))}>
                  <Sparkles className="mr-1.5 h-4 w-4" /> Dùng bộ đầu mục gợi ý
                </Button>
              </div>
            </div>
          )}
          {drafts.map((d, i) => (
            <div key={d.id ?? `new-${i}`} className="space-y-2 rounded-md border p-3">
              <div className="flex gap-2">
                <Input value={d.name} onChange={e => update(i, { name: e.target.value })} placeholder="Tên đầu mục" />
                <Select value={d.color} onChange={e => update(i, { color: e.target.value })} className="w-32 flex-shrink-0" aria-label="Màu">
                  {Object.entries(COLORS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </Select>
                <Button
                  type="button" variant="outline" size="icon" className="flex-shrink-0"
                  onClick={() => setDrafts(ds => ds.filter((_, j) => j !== i))}
                  title="Xoá đầu mục (văn bản chuyển về Chưa phân loại)"
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
              <Textarea
                rows={2} value={d.keywords}
                onChange={e => update(i, { keywords: e.target.value })}
                placeholder="Từ khoá: kinh phí, quyết toán, ngân sách…"
              />
            </div>
          ))}
          <Button
            variant="outline" size="sm"
            onClick={() => setDrafts(ds => [...ds, { id: null, name: '', keywords: '', color: 'slate' }])}
          >
            <Plus className="mr-1.5 h-4 w-4" /> Thêm đầu mục
          </Button>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={reclassify} onChange={e => setReclassify(e.target.checked)} />
            <span>Sau khi lưu, tự phân loại lại các văn bản đang <strong>Chưa phân loại</strong> theo từ khoá mới.</span>
          </label>
        </div>
        <DialogFooter className="mt-5 gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button onClick={onSave} disabled={busy}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Lưu đầu mục
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Cột "VB trả lời / Ghi chú xử lý" ───────────────────────────────────────

function ReplyCell({ doc, replies, uid, onView, onReplies, onNote, onError }: {
  doc: OfficeIncomingDoc
  replies: OfficeDocReply[]
  uid: string | null
  onView: (f: ViewableFile) => void
  onReplies: (docId: string, next: OfficeDocReply[]) => void
  onNote: (doc: OfficeIncomingDoc, note: string | null) => Promise<void>
  onError: (msg: string) => void
}) {
  const [uploading, setUploading] = useState(false)
  const [editingNote, setEditingNote] = useState(false)
  const [note, setNote] = useState(doc.note ?? '')
  const [savingNote, setSavingNote] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => { if (!editingNote) setNote(doc.note ?? '') }, [doc.note, editingNote])

  const upload = async (files: File[]) => {
    if (!uid || files.length === 0) return
    setUploading(true)
    const added: OfficeDocReply[] = []
    try {
      for (const f of files) added.push(await uploadOfficeDocReply(uid, doc.id, f))
    } catch (e) {
      onError(errMsg(e, 'Không tải lên được văn bản trả lời.'))
    } finally {
      if (added.length) onReplies(doc.id, [...replies, ...added])
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const remove = async (r: OfficeDocReply) => {
    if (!window.confirm(`Xoá văn bản trả lời "${r.file_name}"?`)) return
    try {
      await deleteOfficeDocReply(r)
      onReplies(doc.id, replies.filter(x => x.id !== r.id))
    } catch (e) {
      onError(errMsg(e, 'Không xoá được văn bản trả lời.'))
    }
  }

  const cancelNote = () => { setEditingNote(false); setNote(doc.note ?? '') }

  const saveNote = async () => {
    setSavingNote(true)
    try {
      await onNote(doc, note.trim() || null)
      setEditingNote(false)
    } catch {
      /* lỗi đã báo ở trang */
    } finally {
      setSavingNote(false)
    }
  }

  return (
    <div className="space-y-1.5 text-xs">
      {replies.map(r => (
        <div key={r.id} className="flex items-center gap-1">
          <Paperclip className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
          <button type="button" onClick={() => onView(r)} className="truncate text-left text-primary hover:underline" title={r.file_name}>
            {r.file_name}
          </button>
          <button type="button" onClick={() => remove(r)} className="flex-shrink-0 rounded p-0.5 text-muted-foreground hover:text-destructive" aria-label="Xoá văn bản trả lời">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      {editingNote ? (
        <div className="space-y-1">
          <Textarea
            rows={3} value={note} autoFocus className="text-xs"
            onChange={e => setNote(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') cancelNote() }}
            placeholder="Ghi chú xử lý: đã báo cáo, đã chuyển phòng…"
          />
          <div className="flex gap-1">
            <Button size="sm" className="h-7 px-2 text-xs" onClick={saveNote} disabled={savingNote}>
              {savingNote && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Lưu
            </Button>
            <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={cancelNote}>Huỷ</Button>
          </div>
        </div>
      ) : doc.note ? (
        <button type="button" onClick={() => setEditingNote(true)} className="block w-full whitespace-pre-line rounded bg-muted px-2 py-1 text-left hover:bg-accent" title="Sửa ghi chú">
          {doc.note}
        </button>
      ) : null}
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => inputRef.current?.click()} disabled={uploading || !uid}>
          {uploading ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Upload className="mr-1 h-3 w-3" />} VB trả lời
        </Button>
        {!doc.note && !editingNote && (
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setEditingNote(true)}>
            <StickyNote className="mr-1 h-3 w-3" /> Ghi chú
          </Button>
        )}
      </div>
      <input ref={inputRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={e => upload([...(e.target.files ?? [])])} />
    </div>
  )
}

// ─── Trang chính ─────────────────────────────────────────────────────────────

export default function OfficeIncomingPage() {
  const { profile } = useAuth()
  const uid = profile?.user.id ?? null
  const [docs, setDocs] = useState<OfficeIncomingDoc[]>([])
  const [categories, setCategories] = useState<OfficeDocCategory[]>([])
  const [replies, setReplies] = useState<Map<string, OfficeDocReply[]>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [uploading, setUploading] = useState<{ done: number; total: number; name: string; step?: string } | null>(null)
  const [catFilter, setCatFilter] = useState<string>('all')
  const [status, setStatus] = useState<StatusFilter>('todo')
  const [sortMode, setSortMode] = useState<SortMode>('deadline')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<OfficeIncomingDoc | null>(null)
  const [viewing, setViewing] = useState<ViewableFile | null>(null)
  const [showCats, setShowCats] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [d, c, r] = await Promise.all([listOfficeIncomingDocs(), listOfficeCategories(), listOfficeDocReplies()])
      const byDoc = new Map<string, OfficeDocReply[]>()
      for (const x of r) byDoc.set(x.doc_id, [...(byDoc.get(x.doc_id) ?? []), x])
      setDocs(d); setCategories(c); setReplies(byDoc)
    } catch (e) {
      setError(errMsg(e, 'Không tải được danh sách văn bản.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const catById = useMemo(() => new Map(categories.map(c => [c.id, c])), [categories])
  /** Mã cơ quan → tên đầy đủ đã được duyệt ở các văn bản trước (VD TCCB → Vụ Tổ chức cán bộ). */
  const learnedIssuers = useMemo(() => learnIssuers(docs), [docs])
  const today = todayIso()

  const stats = useMemo(() => {
    const todo = docs.filter(d => !d.is_done)
    return {
      total: docs.length,
      todo: todo.length,
      done: docs.length - todo.length,
      overdue: todo.filter(d => d.deadline && d.deadline < today).length,
      soon: todo.filter(d => d.deadline && d.deadline >= today && daysUntil(d.deadline) <= SOON_DAYS).length,
    }
  }, [docs, today])

  /** Số văn bản theo đầu mục — tính trên bộ lọc trạng thái hiện tại. */
  const statusDocs = useMemo(() => docs.filter(d => {
    if (status === 'todo') return !d.is_done
    if (status === 'done') return d.is_done
    if (status === 'overdue') return !d.is_done && !!d.deadline && d.deadline < today
    return true
  }), [docs, status, today])

  const catCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const d of statusDocs) {
      const k = d.category_id && catById.has(d.category_id) ? d.category_id : UNCATEGORIZED
      m.set(k, (m.get(k) ?? 0) + 1)
    }
    return m
  }, [statusDocs, catById])

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi')
    const list = statusDocs.filter(d => {
      if (catFilter === UNCATEGORIZED && d.category_id && catById.has(d.category_id)) return false
      if (catFilter !== 'all' && catFilter !== UNCATEGORIZED && d.category_id !== catFilter) return false
      if (!q) return true
      return [d.file_name, d.so_ky_hieu, d.trich_yeu, d.noi_ban_hanh, d.note, ...(replies.get(d.id) ?? []).map(r => r.file_name)]
        .some(v => v?.toLocaleLowerCase('vi').includes(q))
    })
    return list.sort((a, b) => {
      if (a.is_done !== b.is_done) return a.is_done ? 1 : -1
      if (sortMode === 'deadline' && !a.is_done) {
        if (a.deadline !== b.deadline) {
          if (!a.deadline) return 1
          if (!b.deadline) return -1
          return a.deadline.localeCompare(b.deadline)
        }
      }
      return b.uploaded_at.localeCompare(a.uploaded_at)
    })
  }, [statusDocs, catFilter, catById, query, sortMode, replies])

  // ── Upload ──
  const handleFiles = async (files: File[]) => {
    if (!uid || files.length === 0) return
    setError(null); setNotice(null)
    const created: OfficeIncomingDoc[] = []
    const failed: string[] = []
    let unreadable = 0
    let ocrCount = 0
    for (const [i, file] of files.entries()) {
      setUploading({ done: i, total: files.length, name: file.name })
      try {
        const { fields: f, text, ocr } = await analyzeDocFile(
          file, step => setUploading({ done: i, total: files.length, name: file.name, step }), learnedIssuers,
        )
        if (ocr) ocrCount++
        if (!f.so_ky_hieu && !f.trich_yeu) unreadable++
        const doc = await createOfficeIncomingDoc(uid, file, {
          ...f,
          file_name: buildDocFileName(f, file.name),
          category_id: classifyDoc(categories, { ...f, content_text: text, file_name: file.name }),
          content_text: text.slice(0, CONTENT_TEXT_MAX) || null,
        })
        created.push(doc)
      } catch (e) {
        failed.push(`${file.name}: ${errMsg(e, 'lỗi không xác định')}`)
      }
    }
    setUploading(null)
    if (created.length) setDocs(ds => [...created, ...ds])
    if (failed.length) setError(`Không tải lên được ${failed.length} file — ${failed.join(' · ')}`)
    if (created.length) {
      setNotice(
        `Đã tải lên ${created.length} văn bản.` +
        (ocrCount ? ` ${ocrCount} file là bản scan — đã nhận dạng chữ (OCR).` : '') +
        (unreadable ? ` ${unreadable} file không đọc được thông tin — bấm Sửa để nhập tay.` : ' Kiểm tra lại thông tin đã tự điền.'),
      )
      if (status === 'done' || status === 'overdue') setStatus('todo')
      if (created.length === 1) setEditing(created[0])
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const toggleDone = async (doc: OfficeIncomingDoc) => {
    const next = !doc.is_done
    setDocs(ds => ds.map(d => (d.id === doc.id ? { ...d, is_done: next } : d)))
    try {
      const saved = await updateOfficeIncomingDoc(doc.id, { is_done: next })
      setDocs(ds => ds.map(d => (d.id === doc.id ? saved : d)))
    } catch (e) {
      setDocs(ds => ds.map(d => (d.id === doc.id ? doc : d)))
      setError(errMsg(e, 'Không cập nhật được trạng thái.'))
    }
  }

  const changeCategory = async (doc: OfficeIncomingDoc, category_id: string) => {
    try {
      const saved = await updateOfficeIncomingDoc(doc.id, { category_id: category_id || null })
      setDocs(ds => ds.map(d => (d.id === doc.id ? saved : d)))
    } catch (e) {
      setError(errMsg(e, 'Không đổi được đầu mục.'))
    }
  }

  const removeDocs = async (list: OfficeIncomingDoc[], confirmText: string) => {
    if (list.length === 0 || !window.confirm(confirmText)) return
    try {
      await deleteOfficeIncomingDocs(list)
      const ids = new Set(list.map(d => d.id))
      setDocs(ds => ds.filter(d => !ids.has(d.id)))
      setNotice(`Đã xoá ${list.length} văn bản.`)
    } catch (e) {
      setError(errMsg(e, 'Không xoá được văn bản.'))
    }
  }

  /** Sau khi đổi đầu mục/từ khoá: nạp lại + phân loại các văn bản chưa phân loại. */
  const onCategoriesChanged = async (reclassify: boolean) => {
    setShowCats(false)
    try {
      const [d, c] = await Promise.all([listOfficeIncomingDocs(), listOfficeCategories()])
      setCategories(c)
      if (!reclassify || c.length === 0) { setDocs(d); return }
      const pending = d.filter(x => !x.category_id)
      const texts = await listOfficeDocTexts(pending.map(x => x.id))
      let moved = 0
      const updated = new Map<string, OfficeIncomingDoc>()
      for (const x of pending) {
        const cid = classifyDoc(c, { ...x, content_text: texts.get(x.id) ?? '' })
        if (!cid) continue
        updated.set(x.id, await updateOfficeIncomingDoc(x.id, { category_id: cid }))
        moved++
      }
      setDocs(d.map(x => updated.get(x.id) ?? x))
      setNotice(moved ? `Đã phân loại lại ${moved} văn bản.` : 'Đã lưu đầu mục.')
    } catch (e) {
      setError(errMsg(e, 'Không phân loại lại được.'))
    }
  }

  const saveNote = async (doc: OfficeIncomingDoc, note: string | null) => {
    try {
      const saved = await updateOfficeIncomingDoc(doc.id, { note })
      setDocs(ds => ds.map(d => (d.id === doc.id ? saved : d)))
    } catch (e) {
      setError(errMsg(e, 'Không lưu được ghi chú.'))
      throw e
    }
  }

  const setDocReplies = (docId: string, next: OfficeDocReply[]) =>
    setReplies(m => new Map(m).set(docId, next))

  const doneInView = visible.filter(d => d.is_done)

  const statCards: { key: StatusFilter; label: string; value: number; sub?: string; icon: typeof Inbox; tone: string }[] = [
    { key: 'all', label: 'Tổng số văn bản đến', value: stats.total, icon: Inbox, tone: 'text-primary' },
    {
      key: 'todo', label: 'Cần xử lý', value: stats.todo, icon: AlertTriangle, tone: 'text-amber-600',
      sub: [stats.overdue ? `${stats.overdue} quá hạn` : '', stats.soon ? `${stats.soon} sắp đến hạn` : ''].filter(Boolean).join(' · ') || undefined,
    },
    { key: 'done', label: 'Đã hoàn thành', value: stats.done, icon: CheckCircle2, tone: 'text-green-600' },
  ]

  return (
    <div
      className="space-y-5"
      onDragOver={e => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDragOver(false) }}
      onDrop={e => { e.preventDefault(); setDragOver(false); handleFiles([...e.dataTransfer.files]) }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <FileInput className="h-6 w-6 text-primary" /> Văn bản đến
          </h1>
          <p className="text-sm text-muted-foreground">
            Văn phòng cá nhân — tải văn bản lên để tự đọc số ký hiệu, nơi ban hành, trích yếu, hạn xử lý và xếp vào đầu mục công việc.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RotateCw className={cn('mr-1.5 h-4 w-4', loading && 'animate-spin')} /> Làm mới
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowCats(true)}>
            <FolderCog className="mr-1.5 h-4 w-4" /> Đầu mục công việc
          </Button>
          <Button size="sm" onClick={() => fileRef.current?.click()} disabled={!!uploading || !uid}>
            {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
            Tải văn bản lên
          </Button>
          <input
            ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden"
            onChange={e => handleFiles([...(e.target.files ?? [])])}
          />
        </div>
      </div>

      {/* Tiêu đề thống kê — bấm để lọc */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {statCards.map(({ key, label, value, sub, icon: Icon, tone }) => (
          <button key={key} type="button" onClick={() => setStatus(key)} className="text-left">
            <Card className={cn('transition-colors hover:bg-accent/50', status === key && 'ring-2 ring-primary')}>
              <CardContent className="flex items-center gap-4 p-4">
                <Icon className={cn('h-8 w-8 flex-shrink-0', tone)} />
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground">{label}</div>
                  <div className="text-2xl font-bold tabular-nums">{loading ? '…' : value}</div>
                  {sub && <div className="text-xs font-medium text-destructive">{sub}</div>}
                </div>
              </CardContent>
            </Card>
          </button>
        ))}
      </div>

      {uploading && (
        <Alert variant="info">
          <AlertDescription className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Đang đọc & tải lên {uploading.done + 1}/{uploading.total}: <span className="font-medium">{uploading.name}</span>
            {uploading.step && <span className="text-muted-foreground">— {uploading.step}</span>}
          </AlertDescription>
        </Alert>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {notice && !uploading && (
        <Alert variant="success">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      {dragOver && (
        <div className="rounded-lg border-2 border-dashed border-primary bg-primary/5 p-6 text-center text-sm font-medium text-primary">
          Thả file vào đây để tải lên
        </div>
      )}

      {/* Đầu mục công việc */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: 'Tất cả', count: statusDocs.length, dot: '' },
          ...categories.map(c => ({ key: c.id, label: c.name, count: catCounts.get(c.id) ?? 0, dot: colorOf(c.color).dot })),
          { key: UNCATEGORIZED, label: 'Chưa phân loại', count: catCounts.get(UNCATEGORIZED) ?? 0, dot: 'bg-muted-foreground/40' },
        ].map(c => (
          <button
            key={c.key}
            type="button"
            onClick={() => setCatFilter(c.key)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors',
              catFilter === c.key ? 'border-primary bg-primary/10 text-primary font-medium' : 'hover:bg-accent',
            )}
          >
            {c.dot && <span className={cn('h-2 w-2 rounded-full', c.dot)} />}
            {c.label}
            <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground">{c.count}</span>
          </button>
        ))}
        {categories.length === 0 && !loading && (
          <button type="button" onClick={() => setShowCats(true)} className="text-sm text-primary underline-offset-2 hover:underline">
            + Tạo đầu mục công việc để tự phân loại
          </button>
        )}
      </div>

      {/* Bộ lọc */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query} onChange={e => setQuery(e.target.value)}
            placeholder="Tìm theo số ký hiệu, trích yếu, nơi ban hành…" className="pl-9"
          />
        </div>
        <Select value={status} onChange={e => setStatus(e.target.value as StatusFilter)} className="w-44" aria-label="Trạng thái">
          <option value="all">Tất cả trạng thái</option>
          <option value="todo">Cần xử lý</option>
          <option value="overdue">Quá hạn</option>
          <option value="done">Đã hoàn thành</option>
        </Select>
        <Select value={sortMode} onChange={e => setSortMode(e.target.value as SortMode)} className="w-44" aria-label="Sắp xếp">
          <option value="deadline">Theo hạn xử lý</option>
          <option value="newest">Mới tải lên trước</option>
        </Select>
        {status === 'done' && doneInView.length > 0 && (
          <Button
            variant="outline" size="sm"
            onClick={() => removeDocs(doneInView, `Xoá vĩnh viễn ${doneInView.length} văn bản đã hoàn thành đang hiển thị (kèm file gốc)?`)}
          >
            <Trash2 className="mr-1.5 h-4 w-4 text-destructive" /> Xoá {doneInView.length} văn bản đã hoàn thành
          </Button>
        )}
      </div>

      {/* Danh sách */}
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="whitespace-nowrap">Ngày tải lên</TableHead>
              <TableHead className="whitespace-nowrap">Ngày VB</TableHead>
              <TableHead className="min-w-[150px]">Nơi ban hành</TableHead>
              <TableHead className="min-w-[260px]">Nội dung văn bản</TableHead>
              <TableHead className="min-w-[160px]">Đầu mục công việc</TableHead>
              <TableHead className="whitespace-nowrap">Hạn xử lý</TableHead>
              <TableHead className="min-w-[200px]">VB trả lời / Ghi chú xử lý</TableHead>
              <TableHead className="w-36 text-right">Thao tác</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={8}><Skeleton className="h-8 w-full" /></TableCell>
                </TableRow>
              ))
            ) : visible.length === 0 ? (
              <TableEmpty colSpan={8}>
                {docs.length === 0
                  ? 'Chưa có văn bản nào — bấm "Tải văn bản lên" hoặc kéo thả file vào trang.'
                  : 'Không có văn bản phù hợp bộ lọc.'}
              </TableEmpty>
            ) : visible.map(doc => (
              <TableRow key={doc.id} className={cn('align-top', doc.is_done && 'bg-muted/30')}>
                <TableCell className="whitespace-nowrap text-sm">{fmtDate(doc.uploaded_at)}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{fmtDate(doc.ngay_van_ban)}</TableCell>
                <TableCell className="text-sm">{doc.noi_ban_hanh ?? <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell>
                  <div className={cn('text-sm font-medium', doc.is_done && 'line-through text-muted-foreground')}>
                    {doc.trich_yeu ?? <span className="italic font-normal text-muted-foreground">Chưa có trích yếu</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    {doc.so_ky_hieu && <span className="font-medium text-muted-foreground">Số {doc.so_ky_hieu}</span>}
                    <button
                      type="button" onClick={() => setViewing(doc)} title={doc.file_name}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      <Eye className="h-3.5 w-3.5" /> Xem nội dung
                    </button>
                  </div>
                </TableCell>
                <TableCell>
                  {categories.length > 0 ? (
                    <Select
                      value={doc.category_id && catById.has(doc.category_id) ? doc.category_id : ''}
                      onChange={e => changeCategory(doc, e.target.value)}
                      className="h-8 text-xs" aria-label="Đầu mục công việc"
                    >
                      <option value="">— Chưa phân loại —</option>
                      {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </Select>
                  ) : (
                    <CategoryChip cat={undefined} />
                  )}
                </TableCell>
                <TableCell className="text-sm" title={doc.deadline_note ?? undefined}><DeadlineBadge doc={doc} /></TableCell>
                <TableCell>
                  <ReplyCell
                    doc={doc} replies={replies.get(doc.id) ?? []} uid={uid}
                    onView={setViewing} onReplies={setDocReplies} onNote={saveNote} onError={setError}
                  />
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  <label
                    className={cn(
                      'mb-1 inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium',
                      doc.is_done
                        ? 'border-green-300 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300'
                        : 'hover:bg-accent',
                    )}
                    title={doc.is_done ? `Hoàn thành ${doc.done_at ? fmtDate(doc.done_at) : ''} — bỏ chọn để xử lý lại` : 'Đánh dấu đã hoàn thành'}
                  >
                    <input
                      type="checkbox" className="h-3.5 w-3.5 accent-green-600"
                      checked={doc.is_done} onChange={() => toggleDone(doc)}
                    />
                    {doc.is_done ? 'Đã xong' : 'Hoàn thành'}
                  </label>
                  <div>
                    <Button variant="ghost" size="icon" className="h-8 w-8" title="Sửa thông tin" onClick={() => setEditing(doc)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8" title="Tải về" onClick={() => openDoc(doc, true)}>
                      <Download className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost" size="icon" className="h-8 w-8" title="Xoá văn bản"
                      onClick={() => removeDocs([doc], `Xoá vĩnh viễn văn bản "${doc.file_name}" (kèm file gốc và văn bản trả lời)?`)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {editing && (
        <EditDocDialog
          doc={editing}
          categories={categories}
          learnedIssuers={learnedIssuers}
          onClose={() => setEditing(null)}
          onSaved={saved => {
            setDocs(ds => ds.map(d => (d.id === saved.id ? saved : d)))
            setEditing(null)
          }}
        />
      )}
      {viewing && <DocViewer file={viewing} onClose={() => setViewing(null)} />}
      {showCats && (
        <CategoryDialog
          categories={categories}
          onClose={() => setShowCats(false)}
          onChanged={onCategoriesChanged}
        />
      )}
    </div>
  )
}
