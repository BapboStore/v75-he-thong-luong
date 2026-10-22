/**
 * Thẻ "Điểm danh hôm nay" (v0.35) — NV bấm VÀO / RA, lấy GPS của thiết bị.
 * Máy chủ (RPC attendance_check_in) tự tính khoảng cách tới trụ sở gần nhất
 * và đánh dấu hợp lệ; ghi theo tài khoản đăng nhập nên không điểm danh hộ.
 * v0.36: lượt hợp lệ tự ghi "X" vào chấm công ngày (trigger migration 031) —
 * thẻ hiện luôn ký hiệu công hôm nay.
 * v0.37: máy chủ kiểm IP mạng cơ quan trước, ngoài mạng dùng GPS; khi admin bật
 * "kiểm soát chặt" thì máy tính chỉ điểm danh qua mạng cơ quan. Mỗi lượt gửi mã
 * thiết bị để gắn cờ điểm danh hộ.
 */
import { useCallback, useEffect, useState } from 'react'
import { Briefcase, LogIn, LogOut, Loader2, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useAuth } from '@/contexts/AuthContext'
import { checkIn, checkInRemote, listCheckins, listDailyAttendance } from '@/lib/api'
import { REMOTE_REASON_LABEL, dayCode } from '@/lib/dailyAttendance'
import type { AttendanceCheckin, RemoteReason } from '@/lib/types'

function todayVN(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })

const KIND_LABEL: Record<string, string> = { in: 'Vào', out: 'Ra', form: 'Form (cũ)' }

const DEVICE_KEY = 'v75_device_id'
let sessionDeviceId: string | null = null

/** Mã ngẫu nhiên gắn với trình duyệt này (localStorage) — không chứa thông tin cá nhân. */
function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(DEVICE_KEY, id) }
    return id
  } catch {
    sessionDeviceId ??= crypto.randomUUID()
    return sessionDeviceId
  }
}

function getDeviceKind(): 'mobile' | 'desktop' {
  const ua = navigator.userAgent
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return 'mobile'
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'mobile' // iPadOS báo là Mac
  const uad = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData
  return uad?.mobile ? 'mobile' : 'desktop'
}

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Thiết bị không hỗ trợ định vị GPS.')); return }
    navigator.geolocation.getCurrentPosition(resolve, (err) => {
      reject(new Error(
        err.code === err.PERMISSION_DENIED
          ? 'Bạn chưa cho phép truy cập vị trí — bật quyền Vị trí cho trình duyệt/ứng dụng rồi thử lại.'
          : err.code === err.TIMEOUT ? 'Lấy vị trí quá lâu — ra chỗ thoáng hoặc bật GPS rồi thử lại.'
            : 'Không lấy được vị trí GPS.',
      ))
    }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 })
  })
}

export function CheckinCard() {
  const { profile } = useAuth()
  const empId = profile?.employee?.id ?? null
  const [items, setItems] = useState<AttendanceCheckin[]>([])
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState<'in' | 'out' | null>(null)
  const [msg, setMsg] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null)
  // Điểm danh ngoài (v0.38): công tác, đi đoàn, đi họp, cho thuê… — chờ TP duyệt
  const [remoteOpen, setRemoteOpen] = useState(false)
  const [reason, setReason] = useState<RemoteReason>('cong_tac')
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    if (!empId) return
    const d = todayVN()
    try {
      const [chk, daily] = await Promise.all([listCheckins(d, d, [empId]), listDailyAttendance([empId], d, d)])
      setItems(chk); setCode(daily[0]?.ky_hieu ?? null)
    } catch { /* mạng lỗi — giữ danh sách cũ */ }
  }, [empId])

  useEffect(() => { load() }, [load])

  if (!empId) return null

  const doCheck = async (kind: 'in' | 'out') => {
    setBusy(kind); setMsg(null)
    const device = { id: getDeviceId(), kind: getDeviceKind() }
    // Lấy GPS; nếu lỗi vẫn gửi để máy chủ thử khớp IP mạng cơ quan.
    let gpsErr: Error | null = null
    let pos: { lat: number; lng: number; accuracy: number } | null = null
    try {
      const p = await getPosition()
      pos = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }
    } catch (e) { gpsErr = e instanceof Error ? e : new Error('Không lấy được vị trí GPS.') }
    try {
      if (remoteOpen) {
        if (!pos) throw gpsErr ?? new Error('Không lấy được vị trí GPS.')
        const r = await checkInRemote(kind, pos, device, reason, note)
        setMsg({ tone: 'ok', text: `Đã gửi điểm danh ngoài (${REMOTE_REASON_LABEL[reason].toLowerCase()}) lúc ${fmtTime(r.checked_at)}. Chờ trưởng phòng duyệt mới tính công.` })
        setRemoteOpen(false); setNote('')
        await load()
        return
      }
      const r = await checkIn(kind, pos, device)
      const where = r.via === 'ip' ? 'qua mạng cơ quan' : `cách trụ sở ${Math.round(r.distance_m ?? 0)} m`
      setMsg(r.is_valid
        ? { tone: 'ok', text: `Đã điểm danh ${KIND_LABEL[kind].toLowerCase()} lúc ${fmtTime(r.checked_at)} — ${where}. Đã ghi vào bảng chấm công hôm nay.` }
        : { tone: 'warn', text: `Đã ghi nhận lúc ${fmtTime(r.checked_at)} nhưng NGOÀI phạm vi trụ sở (cách ${Math.round(r.distance_m ?? 0)} m, sai số GPS ±${pos?.accuracy ?? '?'} m). Chưa tính công — trưởng phòng sẽ xem xét.` })
      await load()
    } catch (e) {
      const serverMsg = e instanceof Error ? e.message : (e as { message?: string })?.message
      // Máy chủ báo thiếu GPS mà điện thoại đã lỗi GPS → lỗi GPS dễ hiểu hơn
      const text = gpsErr && (!serverMsg || /GPS/.test(serverMsg)) ? gpsErr.message : serverMsg ?? 'Không điểm danh được.'
      setMsg({ tone: 'err', text })
    } finally {
      setBusy(null)
    }
  }

  const hasIn = items.some(i => i.kind === 'in' || i.kind === 'form')

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-primary" />
            <div>
              <div className="font-semibold">Điểm danh hôm nay</div>
              <div className="text-xs text-muted-foreground">
                {new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' })}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => doCheck('in')} disabled={!!busy} variant={hasIn ? 'outline' : 'default'}>
              {busy === 'in' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <LogIn className="mr-1.5 h-4 w-4" />} Vào{remoteOpen ? ' (ngoài)' : ''}
            </Button>
            <Button onClick={() => doCheck('out')} disabled={!!busy} variant={hasIn ? 'default' : 'outline'}>
              {busy === 'out' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <LogOut className="mr-1.5 h-4 w-4" />} Ra{remoteOpen ? ' (ngoài)' : ''}
            </Button>
            <Button variant={remoteOpen ? 'secondary' : 'ghost'} onClick={() => { setRemoteOpen(o => !o); setMsg(null) }} disabled={!!busy}>
              <Briefcase className="mr-1.5 h-4 w-4" /> Điểm danh ngoài
            </Button>
          </div>
        </div>
        {remoteOpen && (
          <div className="space-y-2 rounded-md border border-sky-300 bg-sky-50 p-3 text-sm dark:border-sky-800 dark:bg-sky-950/40">
            <p className="text-xs text-muted-foreground">
              Dùng khi không ở trụ sở: đi công tác, đi đoàn, đi họp sớm, làm ở chỗ khách (cho thuê)… Hệ thống lưu vị trí GPS;
              <strong> lượt này chờ trưởng phòng duyệt mới tính công.</strong> Chọn lý do rồi bấm Vào / Ra ở trên.
            </p>
            <div className="flex flex-wrap gap-2">
              <Select value={reason} onChange={e => setReason(e.target.value as RemoteReason)} className="w-48" aria-label="Lý do">
                {Object.entries(REMOTE_REASON_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              <Input value={note} onChange={e => setNote(e.target.value)} maxLength={300} className="min-w-[200px] flex-1"
                placeholder={reason === 'khac' ? 'Ghi rõ lý do (bắt buộc)' : 'Ghi chú: nơi đến, nội dung… (không bắt buộc)'} />
            </div>
          </div>
        )}
        {msg && (
          <div className={
            msg.tone === 'ok' ? 'rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-200'
              : msg.tone === 'warn' ? 'rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                : 'rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300'
          }>{msg.text}</div>
        )}
        {code && (
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Công hôm nay:</span>
            <span className={`rounded px-2 py-0.5 text-xs font-semibold ${dayCode(code)?.tone ?? 'bg-muted'}`}>{code}</span>
            <span className="text-xs text-muted-foreground">{dayCode(code)?.label}</span>
          </div>
        )}
        {items.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {items.map(i => i.remote ? (
              <Badge key={i.id} variant={i.review_status === 'approved' ? 'success' : i.review_status === 'rejected' ? 'destructive' : 'info'}
                title={[REMOTE_REASON_LABEL[i.remote_reason ?? ''], i.remote_note].filter(Boolean).join(' — ')}>
                {KIND_LABEL[i.kind]} {fmtTime(i.checked_at)} · ngoài ·{' '}
                {i.review_status === 'approved' ? 'đã duyệt' : i.review_status === 'rejected' ? 'không duyệt' : 'chờ duyệt'}
              </Badge>
            ) : (
              <Badge key={i.id} variant={i.is_valid ? 'success' : 'warning'}
                title={i.via === 'ip' ? 'Qua mạng cơ quan' : i.distance_m != null ? `Cách trụ sở ${Math.round(i.distance_m)} m` : undefined}>
                {KIND_LABEL[i.kind]} {fmtTime(i.checked_at)}{i.is_valid ? '' : ' · ngoài phạm vi'}
              </Badge>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Chưa điểm danh hôm nay. Bấm "Vào" khi tới cơ quan, "Ra" khi về.</p>
        )}
      </CardContent>
    </Card>
  )
}
