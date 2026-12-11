import { useRef, useState } from 'react'
import { Download, Eye, FileText, Loader2, Trash2, UploadCloud } from 'lucide-react'
import { cn, errorText } from '@/lib/utils'
import { SecretWarning } from './SecretWarning'
import {
  MAX_FILES_PER_SUBMISSION, UPLOAD_ACCEPT, fmtBytes, openSubmissionFile, removeSubmissionFile,
  uploadSubmissionFile, validateUploadFile, type SubmissionFile,
} from '@dangbo/lib/party'

/** Bước 2 — khung kéo-thả / chọn file nộp bài, kèm danh sách file đã nộp. */
export function UploadZone({
  annId, memberId, files, disabled, onChanged,
}: {
  annId: string
  memberId: string
  files: SubmissionFile[]
  disabled: boolean
  onChanged: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [ack, setAck] = useState(false)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handle = async (list: FileList | null) => {
    if (!list || list.length === 0) return
    setError(null)
    if (!ack) { setError('Hãy tích xác nhận tài liệu không thuộc danh mục Bí mật Nhà nước trước khi tải lên.'); return }
    const arr = Array.from(list)
    if (files.length + arr.length > MAX_FILES_PER_SUBMISSION) { setError(`Tối đa ${MAX_FILES_PER_SUBMISSION} file cho mỗi bài.`); return }
    const bad = arr.map(validateUploadFile).find(Boolean)
    if (bad) { setError(bad); return }
    try {
      for (const f of arr) {
        setBusy(`Đang tải ${f.name}…`)
        await uploadSubmissionFile(annId, memberId, f, ack)
      }
      onChanged()
    } catch (e) {
      setError(errorText(e, 'Tải file không thành công.'))
      onChanged()
    } finally {
      setBusy(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const open = async (id: string, action: 'view' | 'download') => {
    setError(null)
    try { await openSubmissionFile(id, action) } catch (e) { setError(errorText(e, 'Không mở được file.')) }
  }

  const remove = async (f: SubmissionFile) => {
    if (!window.confirm(`Gỡ file "${f.file_name}" khỏi bài nộp?`)) return
    setError(null); setBusy('Đang gỡ file…')
    try { await removeSubmissionFile(f.id); onChanged() } catch (e) { setError(errorText(e, 'Gỡ file không thành công.')) } finally { setBusy(null) }
  }

  return (
    <div className="space-y-2">
      {!disabled && (
        <>
          <SecretWarning />
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-red-700" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            Tôi xác nhận tài liệu tải lên không thuộc danh mục Bí mật Nhà nước.
          </label>
          <div
            role="button"
            tabIndex={0}
            aria-label="Kéo thả hoặc chọn file để nộp"
            onClick={() => inputRef.current?.click()}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
            onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); void handle(e.dataTransfer.files) }}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-4 py-5 text-center text-sm transition-colors',
              drag ? 'border-party-red bg-red-50' : 'border-slate-300 hover:border-party-gold hover:bg-amber-50/50',
              busy && 'pointer-events-none opacity-60',
            )}
          >
            {busy ? <Loader2 className="h-6 w-6 animate-spin text-party-red" /> : <UploadCloud className="h-6 w-6 text-party-gold" />}
            <span className="font-medium">{busy ?? 'Kéo thả file vào đây hoặc bấm để chọn'}</span>
            <span className="text-xs text-muted-foreground">PDF, DOCX, JPG, PNG · tối đa 10 MB/file</span>
            <input ref={inputRef} type="file" multiple accept={UPLOAD_ACCEPT} className="hidden" onChange={(e) => void handle(e.target.files)} />
          </div>
        </>
      )}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      {files.length > 0 && (
        <ul className="divide-y rounded-md border bg-white">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <FileText className="h-4 w-4 shrink-0 text-party-red" aria-hidden />
              <span className="min-w-0 flex-1 truncate" title={f.file_name}>{f.file_name}</span>
              <span className="hidden text-xs text-muted-foreground sm:inline">{fmtBytes(f.size_bytes)}</span>
              <button type="button" className="rounded p-1 hover:bg-muted" title="Xem" aria-label={`Xem ${f.file_name}`} onClick={() => open(f.id, 'view')}>
                <Eye className="h-4 w-4" />
              </button>
              <button type="button" className="rounded p-1 hover:bg-muted" title="Tải về" aria-label={`Tải ${f.file_name}`} onClick={() => open(f.id, 'download')}>
                <Download className="h-4 w-4" />
              </button>
              {!disabled && (
                <button type="button" className="rounded p-1 text-red-700 hover:bg-red-50" title="Gỡ file" aria-label={`Gỡ ${f.file_name}`} onClick={() => remove(f)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
