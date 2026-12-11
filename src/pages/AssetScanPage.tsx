/**
 * Module 10 — trang điện thoại /ts và /ts/<mã QR>: quét tem, ghi phiếu kiểm kê, xem tài sản mình giữ, báo hỏng.
 * Không sidebar; cần đăng nhập (ProtectedRoute đưa về đúng đường dẫn sau khi đăng nhập).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Camera, Home, QrCode } from 'lucide-react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, StatusBadge } from '@/components/assets/common'
import { CameraCapture } from '@/components/driver/CameraCapture'
import { useAuth } from '@/contexts/AuthContext'
import {
  RESULT_LABEL, UNIT_LABEL, assetError, dmy, dt, invRecord, listAssets, num, numText, parseQr, saveService, scanAsset, uploadInvPhoto, vnd, type Asset, type InvResult, type ScanInfo,
} from '@/lib/assets'
import { cn } from '@/lib/utils'

export default function AssetScanPage() {
  const { token } = useParams()
  const nav = useNavigate()
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 flex h-14 items-center gap-2 border-b bg-card px-3">
        {token ? <button type="button" aria-label="Quay lại quét" className="rounded p-2 hover:bg-accent" onClick={() => nav('/ts')}><ArrowLeft className="h-6 w-6" /></button> : <QrCode className="m-2 h-6 w-6 text-primary" />}
        <h1 className="flex-1 text-lg font-semibold">{token ? 'Tài sản' : 'Quét tài sản'}</h1>
        <Link to="/" aria-label="Về trang chủ" className="rounded p-2 hover:bg-accent"><Home className="h-6 w-6" /></Link>
      </header>
      <main className="mx-auto max-w-xl p-4">{token ? <AssetView key={token} token={token} /> : <ScanHome />}</main>
    </div>
  )
}

/** Đã quét bằng camera trong trang này? (ghi nhận via_qr; mở link từ máy ảnh ngoài cũng là quét QR). */
let typedKey: string | null = null

function ScanHome() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [scanning, setScanning] = useState(false)
  const [code, setCode] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [mine, setMine] = useState<Asset[]>([])
  const eid = profile?.employee?.id
  useEffect(() => {
    if (!eid) return
    listAssets().then(l => setMine(l.filter(a => a.holder_employee_id === eid && a.status !== 'da_giam'))).catch(() => { /* chỉ là danh sách phụ */ })
  }, [eid])
  const found = useCallback((text: string) => {
    const k = parseQr(text)
    if (!k) { setErr('Mã này không phải tem tài sản V75.'); setScanning(false); return }
    typedKey = null
    nav(`/ts/${encodeURIComponent(k)}`)
  }, [nav])
  return (
    <div className="space-y-5">
      {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
      {scanning ? <Scanner onFound={found} onClose={() => setScanning(false)} /> : <Button className="h-16 w-full text-lg" onClick={() => { setErr(null); setScanning(true) }}><QrCode className="mr-2 h-7 w-7" />Quét mã QR</Button>}
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); const k = parseQr(code); if (k) { typedKey = k; nav(`/ts/${encodeURIComponent(k)}`) } else setErr('Mã tài sản chưa đúng, ví dụ XLT-0001.') }}>
        <Input className="h-12 text-base uppercase" placeholder="Tem mờ? Gõ mã tài sản" aria-label="Mã tài sản" value={code} onChange={e => setCode(e.target.value)} /><Button type="submit" variant="outline" className="h-12">Mở</Button>
      </form>
      {mine.length > 0 && <section><h2 className="mb-2 font-semibold">Tài sản tôi giữ ({mine.length})</h2><ul className="divide-y rounded-lg border">{mine.map(a => (
        <li key={a.id}><Link to={`/ts/${a.code}`} className="flex items-center gap-2 p-3 hover:bg-accent" onClick={() => { typedKey = a.code }}><div className="flex-1"><div className="font-medium">{a.name}</div><div className="text-sm text-muted-foreground">{a.plate_number ?? a.code}{a.dk_expiry && `. Đăng kiểm ${dmy(a.dk_expiry)}`}</div></div><StatusBadge s={a.status} /></Link></li>))}</ul></section>}
    </div>
  )
}

function Scanner({ onFound, onClose }: { onFound: (t: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let stream: MediaStream | null = null
    let timer = 0
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Trình duyệt không hỗ trợ máy ảnh. Mở ứng dụng Máy ảnh của điện thoại và hướng vào tem cũng được.')
        const [{ default: jsQR }, st] = await Promise.all([import('jsqr'), navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })])
        stream = st
        if (!alive || !video.current) { st.getTracks().forEach(t => t.stop()); return }
        video.current.srcObject = st
        await video.current.play().catch(() => {})
        const cv = document.createElement('canvas')
        const cx = cv.getContext('2d', { willReadFrequently: true })!
        const tick = () => {
          const v = video.current
          if (!alive || !v) return
          if (v.videoWidth) {
            const k = Math.min(1, 800 / Math.max(v.videoWidth, v.videoHeight))
            cv.width = Math.round(v.videoWidth * k); cv.height = Math.round(v.videoHeight * k)
            cx.drawImage(v, 0, 0, cv.width, cv.height)
            const r = jsQR(cx.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' })
            if (r?.data) { navigator.vibrate?.(80); onFound(r.data); return }
          }
          timer = window.setTimeout(tick, 150)
        }
        tick()
      } catch (e) {
        const x = e as { name?: string; message?: string }
        if (alive) setErr(x.name === 'NotAllowedError' ? 'Chưa cho phép dùng máy ảnh. Vào cài đặt trình duyệt, cho phép Máy ảnh cho v75.io.vn rồi thử lại.' : x.message ?? 'Không mở được máy ảnh.')
      }
    })()
    return () => { alive = false; clearTimeout(timer); stream?.getTracks().forEach(t => t.stop()) }
  }, [onFound])
  return (
    <div className="space-y-2">
      {err ? <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert> : (
        <div className="relative aspect-square overflow-hidden rounded-lg bg-black"><video ref={video} playsInline muted className="h-full w-full object-cover" /><div className="pointer-events-none absolute inset-[18%] rounded-lg border-4 border-white/80" /></div>)}
      <p className="text-center text-sm text-muted-foreground">Đưa tem QR vào giữa khung</p>
      <Button variant="outline" className="h-12 w-full" onClick={onClose}>Dừng quét</Button>
    </div>
  )
}

const RESULTS: InvResult[] = ['tot', 'cong_tac', 'nam_xuong', 'sai_vi_tri', 'hong', 'khong_thay']

function AssetView({ token }: { token: string }) {
  const nav = useNavigate()
  const [a, setA] = useState<ScanInfo | null>(null)
  const [state, setState] = useState<'load' | 'ok' | 'none'>('load')
  const [err, setErr] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [cam, setCam] = useState(false)
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null)
  const [f, setF] = useState({ result: '' as InvResult | '', qty: '', loc: '', km: '', note: '' })
  const [broken, setBroken] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const x = await scanAsset(token)
      if (!x) { setState('none'); return }
      setA(x); setState('ok')
      // Xe đã được KH-ĐV/KT-DV báo trước → chọn sẵn, đỡ gõ lại ghi chú
      setF({ result: x.record?.result ?? x.pre_mark ?? '', qty: numText(Number(x.record?.counted_qty ?? x.quantity)), loc: x.record?.found_location ?? '', km: '', note: x.record?.note ?? x.pre_mark_note ?? '' })
    } catch (e) { setErr(assetError(e)); setState('none') }
  }, [token])
  useEffect(() => { void load() }, [load])
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url) }, [photo])

  const set = (k: keyof typeof f, v: string) => setF(p => ({ ...p, [k]: v }))
  const needPhoto = f.result !== '' && f.result !== 'khong_thay' && f.result !== 'cong_tac'

  const save = async () => {
    if (!a?.session_id) return
    if (!f.result) { setErr('Chọn tình trạng.'); return }
    const km = num(f.km), qty = num(f.qty)
    if (Number.isNaN(km) || Number.isNaN(qty)) { setErr('Số km hoặc số lượng chưa đúng.'); return }
    if (needPhoto && !photo) { setErr('Phải chụp ảnh hiện trạng.'); return }
    if (a.is_vehicle && needPhoto && km === null) { setErr('Nhập số km trên đồng hồ.'); return }
    setBusy(true); setErr(null)
    try {
      const path = photo ? await uploadInvPhoto(a.session_id, photo.blob) : null
      const r = await invRecord(a.session_id, a.asset_id, { result: f.result, counted_qty: qty, found_location: f.loc, odometer_km: km, photo_path: path, note: f.note, via_qr: typedKey !== token })
      setSaved(r.warn ? `Đã lưu. Lưu ý: ${r.warn}` : 'Đã lưu phiếu kiểm kê.')
    } catch (e) { setErr(assetError(e)) } finally { setBusy(false) }
  }
  const report = async () => {
    if (!a || !broken?.trim()) { setErr('Mô tả hỏng hóc.'); return }
    setBusy(true); setErr(null)
    try { await saveService(null, a.asset_id, { kind: 'bao_hong', status: 'moi', description: broken.trim() }); setBroken(null); setSaved('Đã gửi báo hỏng tới Phòng Kỹ thuật Dịch vụ.') }
    catch (e) { setErr(assetError(e)) } finally { setBusy(false) }
  }

  if (state === 'load') return <p className="py-10 text-center text-muted-foreground">Đang tra cứu…</p>
  if (state === 'none' || !a) return <div className="space-y-4 py-8 text-center"><p>{err ?? 'Không có tài sản ứng với mã này.'}</p><Button className="h-12 w-full" onClick={() => nav('/ts')}>Quét mã khác</Button></div>
  if (saved) return (
    <div className="space-y-4 py-8 text-center"><div className="text-lg font-semibold">{saved}</div><div>{a.code} {a.name}</div>
      <Button className="h-14 w-full text-lg" onClick={() => nav('/ts')}><QrCode className="mr-2 h-6 w-6" />Quét tài sản tiếp theo</Button></div>)

  return (
    <div className="space-y-4">
      <section className="rounded-lg border bg-card p-4">
        <div className="flex items-start gap-2"><div className="flex-1"><div className="text-sm text-muted-foreground">{a.code}</div><div className="text-lg font-semibold">{a.name}</div>{a.plate_number && <div className="text-xl font-bold">{a.plate_number}</div>}</div><StatusBadge s={a.status} /></div>
        <div className="mt-2 space-y-0.5 text-sm text-muted-foreground">
          <div>{a.category_name}, {UNIT_LABEL[a.unit_code]}. Số lượng trên sổ {Number(a.quantity)} {a.uom}</div>
          <div>Vị trí: {a.location ?? 'chưa ghi'}. Người giữ: {a.holder_name ?? 'chưa giao'}</div>
          {a.is_vehicle && <div>Đăng kiểm {dmy(a.dk_expiry) || 'chưa ghi'}, BH TNDS {dmy(a.tnds_expiry) || 'chưa ghi'}{a.odometer_km !== null && `, ${vnd(a.odometer_km)} km`}</div>}
        </div>
      </section>
      {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}

      {a.can_count && a.in_session && (
        <section className="space-y-4">
          <h2 className="font-semibold">{a.session_name}</h2>
          {a.record && <Alert variant="info"><AlertDescription>{a.record.counted_name} đã ghi "{RESULT_LABEL[a.record.result]}" lúc {dt(a.record.counted_at)}. Lưu lại sẽ thay phiếu đó.</AlertDescription></Alert>}
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tình trạng">{RESULTS.filter(r => r !== 'cong_tac' || a.is_vehicle).map(r => (
            <button key={r} type="button" role="radio" aria-checked={f.result === r} onClick={() => set('result', r)} className={cn('min-h-14 rounded-lg border-2 px-2 py-2 text-sm font-medium', f.result === r ? 'border-primary bg-primary/10 text-primary' : 'border-border')}>{RESULT_LABEL[r]}</button>))}</div>
          {f.result === 'sai_vi_tri' && <Field label="Vị trí thực tế" required><Input className="h-12 text-base" value={f.loc} onChange={e => set('loc', e.target.value)} /></Field>}
          {Number(a.quantity) > 1 && f.result !== 'khong_thay' && <Field label={`Số lượng đếm được (sổ: ${Number(a.quantity)})`} required><Input className="h-12 text-base" inputMode="decimal" value={f.qty} onChange={e => set('qty', e.target.value)} /></Field>}
          {a.is_vehicle && f.result !== 'khong_thay' && f.result !== 'cong_tac' && <Field label="Số km trên đồng hồ" required hint={a.odometer_km !== null ? `Lần ghi trước ${vnd(a.odometer_km)} km` : undefined}><Input className="h-12 text-base" inputMode="numeric" value={f.km} onChange={e => set('km', e.target.value)} /></Field>}
          {f.result !== 'khong_thay' && <div>{photo && <img src={photo.url} alt="Ảnh hiện trạng vừa chụp" className="mb-2 max-h-60 rounded-lg" />}<Button type="button" variant="outline" className="h-12 w-full" onClick={() => setCam(true)}><Camera className="mr-2 h-5 w-5" />{photo ? 'Chụp lại' : `Chụp ảnh hiện trạng${needPhoto ? ' (bắt buộc)' : ''}`}</Button></div>}
          <Field label={f.result === 'hong' ? 'Mô tả hư hỏng' : f.result === 'khong_thay' || f.result === 'sai_vi_tri' ? 'Giải trình' : 'Ghi chú'} required={f.result === 'hong' || f.result === 'khong_thay' || f.result === 'sai_vi_tri'}><Textarea rows={2} className="text-base" value={f.note} onChange={e => set('note', e.target.value)} /></Field>
          <Button className="h-14 w-full text-lg" disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu phiếu kiểm kê'}</Button>
        </section>)}
      {a.can_count && !a.in_session && <Alert variant="info"><AlertDescription>Tài sản này ghi tăng trong đợt kiểm kê, không cần ghi phiếu.</AlertDescription></Alert>}

      {a.status !== 'da_giam' && (broken === null ? <Button variant="outline" className="h-12 w-full" onClick={() => setBroken('')}>Báo hỏng</Button> : (
        <section className="space-y-2 rounded-lg border p-3"><Field label="Mô tả hỏng hóc" required><Textarea rows={3} className="text-base" value={broken} onChange={e => setBroken(e.target.value)} /></Field>
          <div className="flex gap-2"><Button variant="outline" className="h-12 flex-1" onClick={() => setBroken(null)}>Huỷ</Button><Button className="h-12 flex-1" disabled={busy} onClick={() => void report()}>Gửi báo hỏng</Button></div></section>))}
      {cam && <CameraCapture title="Ảnh hiện trạng" onClose={() => setCam(false)} onCapture={b => { setPhoto({ blob: b, url: URL.createObjectURL(b) }); setCam(false) }} />}
    </div>
  )
}
