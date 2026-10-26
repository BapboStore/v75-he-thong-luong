/**
 * App lái xe (v0.46) — chụp ảnh bằng camera TRONG app (getUserMedia, camera sau).
 * Không có lựa chọn lấy ảnh từ thư viện. Ảnh nén JPEG cạnh dài ≤ 1600px (~200KB).
 * Cần header Permissions-Policy camera=(self) (public/.htaccess).
 */
import { useEffect, useRef, useState } from 'react'
import { Camera, RotateCcw, X } from 'lucide-react'

interface Props {
  title: string
  onCapture: (blob: Blob) => void
  onClose: () => void
}

export function CameraCapture({ title, onCapture, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null)

  useEffect(() => {
    let alive = true
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Điện thoại / trình duyệt không hỗ trợ chụp ảnh trong app. Hãy cập nhật trình duyệt (Chrome, Safari mới).')
      return
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } }, audio: false })
      .then(s => {
        if (!alive) { s.getTracks().forEach(t => t.stop()); return }
        streamRef.current = s
        if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play().catch(() => {}) }
      })
      .catch(e => setError(e?.name === 'NotAllowedError'
        ? 'Chưa cho phép dùng camera — vào cài đặt trình duyệt, cho phép Camera cho trang v75.io.vn rồi thử lại.'
        : 'Không mở được camera: ' + (e?.message ?? e)))
    return () => { alive = false; streamRef.current?.getTracks().forEach(t => t.stop()) }
  }, [])

  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url) }, [shot])

  const take = () => {
    const v = videoRef.current
    if (!v || !v.videoWidth) return
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
    c.toBlob(b => { if (b) setShot({ blob: b, url: URL.createObjectURL(b) }) }, 'image/jpeg', 0.72)
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white">
      <div className="flex items-center justify-between p-3 text-lg font-semibold">
        <span>{title}</span>
        <button type="button" aria-label="Đóng" onClick={onClose} className="rounded-full p-2 hover:bg-white/10"><X className="h-7 w-7" /></button>
      </div>
      <div className="relative flex flex-1 items-center justify-center overflow-hidden">
        {error ? <div className="p-6 text-center text-lg">{error}</div>
          : shot ? <img src={shot.url} alt="Ảnh vừa chụp" className="max-h-full max-w-full object-contain" />
          : <video ref={videoRef} playsInline muted className="max-h-full max-w-full object-contain" />}
      </div>
      <div className="flex items-center justify-center gap-6 p-6">
        {shot ? (
          <>
            <button type="button" onClick={() => setShot(null)} className="flex h-16 items-center gap-2 rounded-full bg-white/15 px-6 text-lg">
              <RotateCcw className="h-6 w-6" /> Chụp lại
            </button>
            <button type="button" onClick={() => onCapture(shot.blob)} className="h-16 rounded-full bg-green-600 px-8 text-lg font-bold">
              Dùng ảnh này
            </button>
          </>
        ) : !error && (
          <button type="button" aria-label="Chụp" onClick={take}
            className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-white/20 active:bg-white/40">
            <Camera className="h-9 w-9" />
          </button>
        )}
      </div>
    </div>
  )
}
