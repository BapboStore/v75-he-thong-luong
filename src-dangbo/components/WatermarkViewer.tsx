import { useEffect, useRef, useState } from 'react'
import { Loader2, ShieldCheck, X } from 'lucide-react'
import { errorText } from '@/lib/utils'

/**
 * Trình xem tài liệu CÓ DẤU CHÌM (watermark) — họ tên + mã đảng viên của
 * NGƯỜI ĐANG XEM + thời điểm, lặp chéo toàn trang.
 * - PDF: pdfjs vẽ từng trang vào canvas rồi vẽ watermark lên chính canvas đó.
 * - Ảnh: vẽ ảnh vào canvas rồi vẽ watermark.
 * - DOCX: hiện phần chữ trên nền watermark (không chọn/copy được).
 * Không có nút tải trong trình xem; chặn chuột phải. Đây là biện pháp RĂN ĐE
 * (vẫn chụp màn hình được) — mỗi lần mở đã được máy chủ ghi nhật ký.
 */
const MAX_PAGES = 60

function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, text: string) {
  const size = Math.max(14, Math.round(w / 38))
  ctx.save()
  ctx.font = `600 ${size}px Inter, Roboto, Arial, sans-serif`
  ctx.fillStyle = 'rgba(185, 28, 28, 0.17)'
  ctx.textBaseline = 'middle'
  const stepX = ctx.measureText(text).width + size * 4
  const stepY = size * 7
  ctx.translate(w / 2, h / 2)
  ctx.rotate(-Math.PI / 6)
  const span = Math.hypot(w, h)
  for (let y = -span; y < span; y += stepY) {
    const offset = (Math.round(y / stepY) % 2) * (stepX / 2)
    for (let x = -span - offset; x < span; x += stepX) ctx.fillText(text, x, y)
  }
  ctx.restore()
}

function kindOf(name: string, mime: string): 'pdf' | 'image' | 'docx' | 'other' {
  const n = name.toLowerCase()
  if (mime === 'application/pdf' || n.endsWith('.pdf')) return 'pdf'
  if (mime.startsWith('image/') || /\.(jpe?g|png)$/.test(n)) return 'image'
  if (n.endsWith('.docx')) return 'docx'
  return 'other'
}

export function WatermarkViewer({
  fileName, mime, viewerText, loadBlob, onClose,
}: {
  fileName: string
  mime: string
  viewerText: string
  loadBlob: () => Promise<Blob>
  onClose: () => void
}) {
  const kind = kindOf(fileName, mime)
  const hostRef = useRef<HTMLDivElement>(null)
  const [progress, setProgress] = useState<string | null>('Đang tải…')
  const [error, setError] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [bg, setBg] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  useEffect(() => {
    let alive = true
    let destroy: (() => void) | null = null
    ;(async () => {
      try {
        if (kind === 'other') throw new Error('Định dạng này không xem trước được.')
        const blob = await loadBlob()
        if (!alive) return
        const host = hostRef.current
        if (!host) return
        host.replaceChildren()
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const width = Math.min(host.clientWidth || 900, 1000)

        if (kind === 'image') {
          const bmp = await createImageBitmap(blob)
          const scale = Math.min(1, (width * dpr) / bmp.width) || 1
          const c = document.createElement('canvas')
          c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale)
          const ctx = c.getContext('2d')!
          ctx.drawImage(bmp, 0, 0, c.width, c.height)
          drawWatermark(ctx, c.width, c.height, viewerText)
          c.className = 'mx-auto block h-auto w-full max-w-[1000px] bg-white shadow-md'
          host.appendChild(c)
          setProgress(null)
          return
        }

        if (kind === 'docx') {
          const { extractDocText } = await import('@/lib/docExtract')
          const t = await extractDocText(new File([blob], fileName, { type: blob.type }))
          const c = document.createElement('canvas')
          c.width = 900; c.height = 600
          const ctx = c.getContext('2d')!
          drawWatermark(ctx, c.width, c.height, viewerText)
          if (alive) { setBg(c.toDataURL('image/png')); setText(t.trim() || '(Không đọc được chữ trong file DOCX.)'); setProgress(null) }
          return
        }

        const { loadPdfjs } = await import('@/lib/invoiceExtract')
        const pdfjs = await loadPdfjs()
        const doc = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise
        destroy = () => { void doc.destroy() }
        const n = Math.min(doc.numPages, MAX_PAGES)
        for (let p = 1; p <= n; p++) {
          if (!alive) return
          setProgress(`Đang hiển thị trang ${p}/${doc.numPages}…`)
          const page = await doc.getPage(p)
          const base = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({ scale: (width / base.width) * dpr })
          const c = document.createElement('canvas')
          c.width = Math.ceil(viewport.width); c.height = Math.ceil(viewport.height)
          c.className = 'mx-auto block h-auto w-full max-w-[1000px] bg-white shadow-md'
          const ctx = c.getContext('2d')
          if (!ctx) continue
          host.appendChild(c)
          await page.render({ canvasContext: ctx, viewport }).promise
          drawWatermark(ctx, c.width, c.height, viewerText)
        }
        if (alive) setProgress(doc.numPages > MAX_PAGES ? `Chỉ hiển thị ${MAX_PAGES}/${doc.numPages} trang.` : null)
      } catch (e) {
        if (alive) { setError(errorText(e, 'Không mở được tài liệu.')); setProgress(null) }
      }
    })()
    return () => { alive = false; destroy?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileName, kind, viewerText])

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/75" role="dialog" aria-modal="true" aria-label={fileName}
      onContextMenu={(e) => e.preventDefault()}>
      <div className="flex items-center gap-2 border-b-4 border-party-gold bg-party-red px-3 py-2 text-white sm:px-4">
        <ShieldCheck className="h-5 w-5 shrink-0 text-party-gold-light" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold" title={fileName}>{fileName}</div>
          <div className="truncate text-[11px] text-white/80">Bản xem có dấu chìm: {viewerText}</div>
        </div>
        {progress && <span className="hidden items-center gap-1 text-xs sm:flex"><Loader2 className="h-3 w-3 animate-spin" /> {progress}</span>}
        <button type="button" onClick={onClose} className="rounded p-1.5 hover:bg-white/15" aria-label="Đóng">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="flex-1 overflow-auto p-3 sm:p-6">
        {error && <p className="mx-auto max-w-xl rounded-md bg-white p-4 text-sm text-red-800">{error}</p>}
        <div ref={hostRef} className="mx-auto max-w-[1000px] space-y-4 select-none" />
        {text != null && (
          <div className="mx-auto max-w-[900px] select-none whitespace-pre-wrap rounded bg-white p-6 text-sm leading-relaxed shadow-md"
            style={{ backgroundImage: bg ? `url(${bg})` : undefined, backgroundRepeat: 'repeat' }}>
            {text}
          </div>
        )}
      </div>
    </div>
  )
}
