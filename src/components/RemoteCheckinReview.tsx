/**
 * Duyệt điểm danh ngoài (v0.38, migration 035) — công tác, đi đoàn, đi họp,
 * lao động cho thuê… NV gửi kèm GPS + lý do; TP của NV hoặc admin lương duyệt.
 * Duyệt ⇒ lượt hợp lệ ⇒ trigger ghi "X" vào ô công ngày nếu còn trống.
 * RLS tự giới hạn danh sách (admin lương: tất cả, TP: phòng mình); lượt của
 * chính người đang xem bị ẩn vì không được tự duyệt.
 */
import { useCallback, useEffect, useState } from 'react'
import { Briefcase, Check, Loader2, MapPin, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/contexts/AuthContext'
import { decideRemoteCheckin, listPendingRemoteCheckins, type RemoteCheckinRow } from '@/lib/api'
import { REMOTE_REASON_LABEL } from '@/lib/dailyAttendance'
import { errorText } from '@/lib/utils'

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', {
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh',
  })

const KIND_LABEL: Record<string, string> = { in: 'Vào', out: 'Ra' }

export function RemoteCheckinReview({ employeeIds, onDecided, hideWhenEmpty }: {
  /** Giới hạn theo danh sách NV (VD phòng đang xem trên lưới chấm công) */
  employeeIds?: string[]
  onDecided?: () => void
  hideWhenEmpty?: boolean
}) {
  const { profile } = useAuth()
  const myEmp = profile?.employee?.id ?? null
  const [rows, setRows] = useState<RemoteCheckinRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const idsKey = employeeIds?.join(',')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await listPendingRemoteCheckins(idsKey === undefined ? undefined : idsKey ? idsKey.split(',') : [])
      setRows(r.filter(x => x.employee_id !== myEmp))
      setError(null)
    } catch (e) {
      setError(errorText(e, 'Không tải được điểm danh ngoài.'))
    } finally {
      setLoading(false)
    }
  }, [idsKey, myEmp])

  useEffect(() => { void load() }, [load])

  const decide = async (id: string, approve: boolean) => {
    setBusy(id); setError(null)
    try {
      await decideRemoteCheckin(id, approve)
      setRows(rs => rs.filter(r => r.id !== id))
      onDecided?.()
    } catch (e) {
      setError((e as { message?: string })?.message ?? 'Thao tác thất bại.')
    } finally {
      setBusy(null)
    }
  }

  if (hideWhenEmpty && !loading && rows.length === 0 && !error) return null

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Briefcase className="h-4 w-4 text-primary" /> Điểm danh ngoài chờ duyệt
          {rows.length > 0 && <Badge variant="warning" className="ml-1">{rows.length} lượt</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {error && <p className="text-sm text-destructive">{error}</p>}
        {loading ? (
          <p className="text-sm text-muted-foreground"><Loader2 className="mr-1 inline h-4 w-4 animate-spin" /> Đang tải…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Không có lượt nào chờ duyệt.</p>
        ) : (
          <ul className="divide-y">
            {rows.map(r => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 text-sm">
                  <div className="font-medium">
                    {r.employees?.ho_ten ?? '—'}
                    <span className="ml-2 font-normal text-muted-foreground">
                      {KIND_LABEL[r.kind] ?? r.kind} · {fmtDateTime(r.checked_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <Badge variant="info">{REMOTE_REASON_LABEL[r.remote_reason ?? ''] ?? 'Khác'}</Badge>
                    {r.remote_note && <span className="break-words">{r.remote_note}</span>}
                    {r.lat != null && r.lng != null && (
                      <a className="inline-flex items-center gap-0.5 text-primary hover:underline" target="_blank" rel="noreferrer"
                        href={`https://www.google.com/maps?q=${r.lat},${r.lng}`}>
                        <MapPin className="h-3 w-3" /> Vị trí{r.accuracy_m != null ? ` (±${Math.round(r.accuracy_m)} m)` : ''}
                      </a>
                    )}
                    {r.flags?.includes('shared_device') && (
                      <span className="text-red-600">⚠ cùng máy với {r.shared_with.join(', ')}</span>
                    )}
                    {r.flags?.includes('new_device') && <span className="text-violet-600">⚠ thiết bị mới</span>}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" onClick={() => decide(r.id, true)} disabled={busy === r.id}>
                    {busy === r.id ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Check className="mr-1 h-4 w-4" />} Duyệt
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => decide(r.id, false)} disabled={busy === r.id}>
                    <X className="mr-1 h-4 w-4" /> Không duyệt
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
