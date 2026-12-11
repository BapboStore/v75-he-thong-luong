/**
 * Xem văn bản ngay trên web (v0.33.2) — dùng cho Văn phòng cá nhân.
 * - PDF: vẽ từng trang bằng pdfjs vào canvas (chạy cả trên iPhone, nơi
 *   iframe PDF chỉ hiện trang đầu).
 * - Ảnh: hiển thị trực tiếp. DOCX/TXT: hiện phần chữ.
 * - Định dạng khác: mời tải về.
 */
import { useEffect, useRef, useState } from 'react'
import { Download, ExternalLink, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getOfficeDocUrl } from '@/lib/api'
import { errorText } from '@/lib/utils'

export interface ViewableFile {
  storage_path: string
  file_name: string
  file_type?: string | null
}

type Kind = 'pdf' | 'image' | 'text' | 'other'

/** Trần số trang vẽ — văn bản hành chính hiếm khi dài hơn; tránh treo máy với file lạc. */
const MAX_PAGES = 60

function kindOf(f: ViewableFile): Kind {
  const n = f.file_name.toLowerCase()
  const t = f.file_type ?? ''
  if (n.endsWith('.pdf') || t === 'application/pdf') return 'pdf'
  if (/\.(jpe?g|png|gif|webp|bmp)$/.test(n) || t.startsWith('image/')) return 'image'
  if (n.endsWith('.docx') || n.endsWith('.txt')) return 'text'
  return 'other'
}

export function DocViewer({ file, onClose, getUrl = getOfficeDocUrl }: {
  file: ViewableFile
  onClose: () => void
  /** Lấy signed URL — mặc định bucket office-docs; Quy trình quy chế truyền bucket reg-docs. */
  getUrl?: (path: string, downloadAs?: string) => Promise<string>
}) {
  const kind = kindOf(file)
  const pagesRef = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [imgSrc, setImgSrc] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>('Đang tải văn bản…')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  useEffect(() => {
    let alive = true
    let objectUrl: string | null = null
    let destroyPdf: (() => void) | null = null
    ;(async () => {
      try {
        const signed = await getUrl(file.storage_path)
        if (!alive) return
        setUrl(signed)
        if (kind === 'other') { setProgress(null); return }
        const blob = await (await fetch(signed)).blob()
        if (!alive) return
        if (kind === 'image') {
          objectUrl = URL.createObjectURL(blob)
          setImgSrc(objectUrl)
          setProgress(null)
          return
        }
        if (kind === 'text') {
          const { extractDocText } = await import('@/lib/docExtract')
          const t = await extractDocText(new File([blob], file.file_name, { type: blob.type }))
          if (alive) { setText(t.trim() || '(Không đọc được chữ trong file — bấm Tải về để mở bằng Word.)'); setProgress(null) }
          return
        }
        // PDF
        const { loadPdfjs } = await import('@/lib/invoiceExtract')
        const pdfjs = await loadPdfjs()
        const doc = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise
        destroyPdf = () => { void doc.destroy() }
        const host = pagesRef.current
        if (!alive || !host) return
        host.replaceChildren() // StrictMode chạy effect 2 lần — xoá trang của lượt trước
        const n = Math.min(doc.numPages, MAX_PAGES)
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        for (let p = 1; p <= n; p++) {
          if (!alive) return
          setProgress(`Đang hiển thị trang ${p}/${doc.numPages}…`)
          const page = await doc.getPage(p)
          const base = page.getViewport({ scale: 1 })
          const width = Math.min(host.clientWidth || 900, 1000)
          const viewport = page.getViewport({ scale: (width / base.width) * dpr })
          const canvas = document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          canvas.className = 'mx-auto block w-full max-w-[1000px] bg-white shadow-md'
          const ctx = canvas.getContext('2d')
          if (!ctx || !alive) continue
          host.appendChild(canvas)
          await page.render({ canvasContext: ctx, viewport }).promise
        }
        if (alive) setProgress(doc.numPages > MAX_PAGES ? `Chỉ hiển thị ${MAX_PAGES}/${doc.numPages} trang — bấm Mở tab mới để xem đủ.` : null)
      } catch (e) {
        if (alive) { setError(errorText(e, 'Không mở được văn bản.')); setProgress(null) }
      }
    })()
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      destroyPdf?.()
    }
  }, [file.storage_path, file.file_name, kind, getUrl])

  const download = async () => {
    try {
      window.location.href = await getUrl(file.storage_path, file.file_name)
    } catch (e) {
      setError(errorText(e, 'Không tải được file.'))
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={file.file_name}>
      <div className="flex items-center gap-2 border-b bg-background px-3 py-2 sm:px-4">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold" title={file.file_name}>{file.file_name}</div>
          {progress && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> {progress}
            </div>
          )}
        </div>
        {url && (
          <Button variant="outline" size="sm" className="hidden sm:inline-flex" onClick={() => window.open(url, '_blank', 'noopener')}>
            <ExternalLink className="mr-1.5 h-4 w-4" /> Mở tab mới
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={download}>
          <Download className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Tải về</span>
        </Button>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Đóng">
          <X className="h-5 w-5" />
        </Button>
      </div>
      <div className="flex-1 overflow-auto p-2 sm:p-4" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
        {error && (
          <div className="mx-auto max-w-md rounded-md bg-background p-4 text-sm text-destructive">{error}</div>
        )}
        {kind === 'pdf' && <div ref={pagesRef} className="mx-auto max-w-[1000px] space-y-3" />}
        {kind === 'image' && imgSrc && (
          <img src={imgSrc} alt={file.file_name} className="mx-auto max-w-full bg-white shadow-md" />
        )}
        {kind === 'text' && text !== null && (
          <div className="mx-auto max-w-[850px] whitespace-pre-wrap rounded-md bg-background p-6 font-serif text-[15px] leading-relaxed shadow-md">
            {text}
          </div>
        )}
        {kind === 'other' && !error && (
          <div className="mx-auto max-w-md rounded-md bg-background p-6 text-center text-sm">
            Định dạng này không xem trực tiếp được trên web.
            <div className="mt-3"><Button size="sm" onClick={download}><Download className="mr-1.5 h-4 w-4" /> Tải về để mở</Button></div>
          </div>
        )}
      </div>
    </div>
  )
}
