/**
 * Thẻ "Điểm danh hôm nay" (v0.35) — NV bấm VÀO / RA, lấy GPS của thiết bị.
 * Máy chủ (RPC attendance_check_in) tự tính khoảng cách tới trụ sở gần nhất
 * và đánh dấu hợp lệ; ghi theo tài khoản đăng nhập nên không điểm danh hộ.
 * v0.36: lượt hợp lệ tự ghi "X" vào chấm công ngày (trigger migration 031) —
 * thẻ hiện luôn ký hiệu công hôm nay.
 */
import { useCallback, useEffect, useState } from 'react'
import { LogIn, LogOut, Loader2, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { useAuth } from '@/contexts/AuthContext'
import { checkIn, listCheckins, listDailyAttendance } from '@/lib/api'
import { dayCode } from '@/lib/dailyAttendance'
import type { AttendanceCheckin } from '@/lib/types'

function todayVN(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
}

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })

const KIND_LABEL: Record<string, string> = { in: 'Vào', out: 'Ra', form: 'Form (cũ)' }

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
    try {
      const pos = await getPosition()
      const r = await checkIn(kind, pos.coords.latitude, pos.coords.longitude, Math.round(pos.coords.accuracy))
      setMsg(r.is_valid
        ? { tone: 'ok', text: `Đã điểm danh ${KIND_LABEL[kind].toLowerCase()} lúc ${fmtTime(r.checked_at)} — cách trụ sở ${Math.round(r.distance_m ?? 0)} m. Đã ghi vào bảng chấm công hôm nay.` }
        : { tone: 'warn', text: `Đã ghi nhận lúc ${fmtTime(r.checked_at)} nhưng NGOÀI phạm vi trụ sở (cách ${Math.round(r.distance_m ?? 0)} m, sai số GPS ±${Math.round(pos.coords.accuracy)} m). Chưa tính công — trưởng phòng sẽ xem xét.` })
      await load()
    } catch (e) {
      setMsg({ tone: 'err', text: e instanceof Error ? e.message : 'Không điểm danh được.' })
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
          <div className="flex gap-2">
            <Button onClick={() => doCheck('in')} disabled={!!busy} variant={hasIn ? 'outline' : 'default'}>
              {busy === 'in' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <LogIn className="mr-1.5 h-4 w-4" />} Vào
            </Button>
            <Button onClick={() => doCheck('out')} disabled={!!busy} variant={hasIn ? 'default' : 'outline'}>
              {busy === 'out' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <LogOut className="mr-1.5 h-4 w-4" />} Ra
            </Button>
          </div>
        </div>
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
            {items.map(i => (
              <Badge key={i.id} variant={i.is_valid ? 'success' : 'warning'} title={i.distance_m != null ? `Cách trụ sở ${Math.round(i.distance_m)} m` : undefined}>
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
