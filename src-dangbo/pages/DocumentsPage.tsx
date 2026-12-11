import { useCallback, useEffect, useState } from 'react'
import { BookOpenCheck, Eye, FileText, PencilLine, Plus, Trash2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn, errorText } from '@/lib/utils'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { Modal } from '@dangbo/components/Modal'
import { SecretWarning } from '@dangbo/components/SecretWarning'
import { WatermarkViewer } from '@dangbo/components/WatermarkViewer'
import { useParty } from '@dangbo/lib/PartyContext'
import { useViewerWatermark } from '@dangbo/lib/viewer'
import { fmtBytes } from '@dangbo/lib/party'
import {
  DOC_ACCEPT, DOC_TYPE_LABEL, deleteDocument, localDateIso, documentReadStats, fetchDocumentBlob, listDocuments, saveDocument,
  validateDocument, validateDocumentFile,
  type DocReadStat, type DocType, type DocumentInput, type PartyDocument,
} from '@dangbo/lib/partyReview'

/** Văn bản & Nghị quyết — Đảng ủy V75 ban hành xuống các chi bộ. */
export default function DocumentsPage() {
  const party = useParty()
  const mark = useViewerWatermark()
  const [docs, setDocs] = useState<PartyDocument[]>([])
  const [type, setType] = useState<'' | DocType>('')
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<PartyDocument | null | 'new'>(null)
  const [viewing, setViewing] = useState<{ doc: PartyDocument; mark: string } | null>(null)
  const [stats, setStats] = useState<{ doc: PartyDocument; rows: DocReadStat[] } | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try { setDocs(await listDocuments()) } catch (e) { setError(errorText(e, 'Không tải được văn bản.')) }
  }, [])
  useEffect(() => { void load() }, [load])

  const branchNames = (d: PartyDocument) => d.target_all ? 'Tất cả chi bộ'
    : d.target_branch_ids.map((id) => party.branches.find((b) => b.id === id)?.name ?? '—').join(', ')
  const shown = docs.filter((d) => !type || d.doc_type === type)

  return (
    <InternalLayout>
      <div className="flex flex-wrap items-end gap-3 border-b-2 border-party-gold pb-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-party-red">Văn bản & Nghị quyết</h1>
          <p className="text-sm text-muted-foreground">Chỉ thị, nghị quyết, kế hoạch… do Đảng ủy V75 ban hành tới các chi bộ.</p>
        </div>
        {party.isDangUy && <Button onClick={() => setEditing('new')}><Plus className="mr-1 h-4 w-4" /> Ban hành văn bản</Button>}
      </div>
      <div className="mt-4 flex items-center gap-2">
        <Select aria-label="Lọc loại văn bản" className="w-auto" value={type} onChange={(e) => setType(e.target.value as DocType | '')}>
          <option value="">Tất cả loại ({docs.length})</option>
          {(Object.keys(DOC_TYPE_LABEL) as DocType[]).map((t) => <option key={t} value={t}>{DOC_TYPE_LABEL[t]}</option>)}
        </Select>
      </div>
      {error && <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}

      <ul className="mt-4 space-y-3">
        {shown.length === 0 && <li className="rounded-xl border bg-white p-8 text-center text-sm text-muted-foreground">Chưa có văn bản nào.</li>}
        {shown.map((d) => (
          <li key={d.id} className={cn('rounded-xl border border-l-4 border-l-party-red bg-white p-4 shadow-sm', d.status === 'draft' && 'border-dashed')}>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-party-red px-2 py-0.5 font-semibold text-white">{DOC_TYPE_LABEL[d.doc_type]}</span>
              {d.doc_number && <span className="font-semibold">Số {d.doc_number}</span>}
              {d.issued_date && <span className="text-muted-foreground">ngày {new Date(d.issued_date).toLocaleDateString('vi-VN')}</span>}
              {d.status === 'draft' && <span className="rounded border px-2 py-0.5">Bản nháp</span>}
              <span className="ml-auto text-muted-foreground">Nơi nhận: {branchNames(d)}</span>
            </div>
            <h3 className="mt-1.5 font-bold leading-snug">{d.title}</h3>
            {d.summary && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{d.summary}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {d.storage_path && (
                <Button size="sm" onClick={() => setViewing({ doc: d, mark: mark() })}>
                  <Eye className="mr-1 h-4 w-4" /> Xem văn bản
                </Button>
              )}
              {d.file_name && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><FileText className="h-3.5 w-3.5" />{d.file_name}{d.size_bytes ? ` · ${fmtBytes(d.size_bytes)}` : ''}</span>}
              {d.signer && <span className="text-xs text-muted-foreground">· Ký: {d.signer}</span>}
              {(party.isDangUy || party.isAdmin) && d.status === 'published' && (
                <Button size="sm" variant="outline" className="ml-auto" onClick={async () => {
                  try { setStats({ doc: d, rows: await documentReadStats(d.id) }) } catch (e) { setError(errorText(e, 'Không tải được thống kê.')) }
                }}><Users className="mr-1 h-4 w-4" /> Ai đã đọc</Button>
              )}
              {party.isDangUy && (
                <>
                  <Button size="sm" variant="outline" className={cn(d.status !== 'published' && 'ml-auto')} onClick={() => setEditing(d)}><PencilLine className="mr-1 h-4 w-4" /> Sửa</Button>
                  <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" onClick={async () => {
                    if (!window.confirm(`Xoá văn bản "${d.title}"?`)) return
                    try { await deleteDocument(d.id); await load() } catch (e) { setError(errorText(e, 'Không xoá được.')) }
                  }}><Trash2 className="mr-1 h-4 w-4" /> Xoá</Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>

      {party.isDangUy && editing && (
        <DocumentEditor doc={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => void load()} />
      )}
      {viewing && viewing.doc.file_name && (
        <WatermarkViewer fileName={viewing.doc.file_name} mime={viewing.doc.mime_type ?? ''} viewerText={viewing.mark}
          loadBlob={() => fetchDocumentBlob(viewing.doc.id)} onClose={() => setViewing(null)} />
      )}
      <Modal open={Boolean(stats)} onClose={() => setStats(null)} title={stats ? `Tình hình đọc: ${stats.doc.title}` : ''} size="lg">
        {stats && (
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-1.5"><BookOpenCheck className="h-4 w-4 text-green-700" />
              <b>{stats.rows.filter((r) => r.first_read_at).length}</b> / {stats.rows.length} người nhận đã mở văn bản</p>
            <ul className="divide-y rounded border">
              {stats.rows.map((r) => (
                <li key={r.user_id} className="flex items-center gap-2 px-3 py-1.5">
                  <span className="flex-1">{r.full_name} <span className="text-xs text-muted-foreground">· {r.branch_name}</span></span>
                  {r.first_read_at
                    ? <span className="text-xs text-green-800">Đã đọc {new Date(r.first_read_at).toLocaleString('vi-VN')}{r.read_count && r.read_count > 1 ? ` (${r.read_count} lần)` : ''}</span>
                    : <span className="text-xs font-semibold text-slate-600">Chưa đọc</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </InternalLayout>
  )
}

function DocumentEditor({ doc, onClose, onSaved }: { doc: PartyDocument | null; onClose: () => void; onSaved: () => void }) {
  const party = useParty()
  const [f, setF] = useState<DocumentInput>(() => ({
    doc_type: doc?.doc_type ?? 'nghi_quyet', doc_number: doc?.doc_number ?? '', title: doc?.title ?? '', summary: doc?.summary ?? '',
    issued_date: doc?.issued_date ?? localDateIso(), signer: doc?.signer ?? '',
    target_all: doc?.target_all ?? true, target_branch_ids: doc?.target_branch_ids ?? [], status: doc?.status ?? 'published',
  }))
  const [file, setFile] = useState<File | null>(null)
  const [ack, setAck] = useState(Boolean(doc))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof DocumentInput>(k: K, v: DocumentInput[K]) => setF((x) => ({ ...x, [k]: v }))

  const save = async (status: 'draft' | 'published') => {
    const input = { ...f, status }
    const err = (file && validateDocumentFile(file)) || validateDocument(input, Boolean(file || doc?.storage_path), ack)
    if (err) { setError(err); return }
    setSaving(true); setError(null)
    try { await saveDocument(doc?.id ?? null, input, file, doc?.storage_path ?? null); onSaved(); onClose() }
    catch (e) { setError(errorText(e, 'Không lưu được văn bản.')) } finally { setSaving(false) }
  }

  return (
    <Modal open onClose={onClose} size="lg" title={doc ? 'Sửa văn bản' : 'Ban hành văn bản / Nghị quyết'}
      footer={<>
        <Button variant="outline" onClick={onClose} disabled={saving}>Huỷ</Button>
        {(!doc || doc.status === 'draft') && <Button variant="secondary" onClick={() => save('draft')} disabled={saving}>Lưu nháp</Button>}
        <Button onClick={() => save('published')} disabled={saving}>{saving ? 'Đang lưu…' : doc?.status === 'published' ? 'Lưu thay đổi' : 'Ban hành'}</Button>
      </>}>
      <div className="space-y-3">
        <SecretWarning />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1"><Label htmlFor="d-type">Loại</Label>
            <Select id="d-type" value={f.doc_type} onChange={(e) => set('doc_type', e.target.value as DocType)}>
              {(Object.keys(DOC_TYPE_LABEL) as DocType[]).map((t) => <option key={t} value={t}>{DOC_TYPE_LABEL[t]}</option>)}
            </Select></div>
          <div className="space-y-1"><Label htmlFor="d-num">Số / ký hiệu</Label>
            <Input id="d-num" maxLength={60} placeholder="VD: 05-NQ/ĐU" value={f.doc_number} onChange={(e) => set('doc_number', e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="d-date">Ngày ban hành</Label>
            <Input id="d-date" type="date" value={f.issued_date ?? ''} onChange={(e) => set('issued_date', e.target.value || null)} /></div>
        </div>
        <div className="space-y-1"><Label htmlFor="d-title">Trích yếu / tên văn bản *</Label>
          <Input id="d-title" maxLength={500} value={f.title} onChange={(e) => set('title', e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="d-sum">Tóm tắt nội dung</Label>
          <Textarea id="d-sum" rows={3} maxLength={5000} value={f.summary} onChange={(e) => set('summary', e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="d-signer">Người ký</Label>
          <Input id="d-signer" maxLength={200} value={f.signer} onChange={(e) => set('signer', e.target.value)} /></div>
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold">Nơi nhận</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-red-700" checked={f.target_all}
            onChange={(e) => set('target_all', e.target.checked)} /> Tất cả chi bộ</label>
          {!f.target_all && (
            <div className="mt-2 grid gap-1 sm:grid-cols-2">
              {party.branches.map((b) => (
                <label key={b.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 accent-red-700" checked={f.target_branch_ids.includes(b.id)}
                    onChange={(e) => set('target_branch_ids', e.target.checked ? [...f.target_branch_ids, b.id] : f.target_branch_ids.filter((x) => x !== b.id))} />
                  {b.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <div className="space-y-1">
          <Label htmlFor="d-file">File văn bản (PDF hoặc DOCX, tối đa 20 MB){doc?.file_name ? ` — hiện có: ${doc.file_name}` : ''}</Label>
          <Input id="d-file" type="file" accept={DOC_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-red-700" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>Tôi xác nhận văn bản <b>không</b> thuộc danh mục Bí mật Nhà nước (Mật, Tối mật, Tuyệt mật).</span>
        </label>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
