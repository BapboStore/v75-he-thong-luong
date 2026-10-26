/**
 * App lái xe (v0.46) — ô ký bằng ngón tay (canvas, Pointer Events) → PNG.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'

export interface SignaturePadHandle {
  clear: () => void
  isEmpty: () => boolean
  toBlob: () => Promise<Blob | null>
}

export const SignaturePad = forwardRef<SignaturePadHandle, { height?: number }>(({ height = 220 }, ref) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [empty, setEmpty] = useState(true)

  // Canvas theo kích thước hiển thị × devicePixelRatio để nét mịn
  useEffect(() => {
    const c = canvasRef.current!
    const r = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(r.width * dpr); c.height = Math.round(height * dpr)
    const ctx = c.getContext('2d')!
    ctx.scale(dpr, dpr)
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, r.width, height)
    ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a'
  }, [height])

  const point = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  useImperativeHandle(ref, () => ({
    clear: () => {
      const c = canvasRef.current!
      const ctx = c.getContext('2d')!
      const r = c.getBoundingClientRect()
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, r.width, height)
      setEmpty(true)
    },
    isEmpty: () => empty,
    toBlob: () => new Promise(res => canvasRef.current!.toBlob(b => res(b), 'image/png')),
  }), [empty, height])

  return (
    <canvas
      ref={canvasRef}
      style={{ height, touchAction: 'none' }}
      className="w-full rounded-lg border-2 border-dashed border-slate-400 bg-white"
      onPointerDown={e => {
        drawing.current = true
        canvasRef.current!.setPointerCapture(e.pointerId)
        const ctx = canvasRef.current!.getContext('2d')!
        const p = point(e)
        ctx.beginPath(); ctx.moveTo(p.x, p.y)
      }}
      onPointerMove={e => {
        if (!drawing.current) return
        const ctx = canvasRef.current!.getContext('2d')!
        const p = point(e)
        ctx.lineTo(p.x, p.y); ctx.stroke()
        if (empty) setEmpty(false)
      }}
      onPointerUp={() => { drawing.current = false }}
      onPointerCancel={() => { drawing.current = false }}
    />
  )
})
SignaturePad.displayName = 'SignaturePad'
