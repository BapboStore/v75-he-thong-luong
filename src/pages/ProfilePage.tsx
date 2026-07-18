/**
 * /profile — "Thông tin cá nhân" (A4 — v0.18).
 *
 * Nhân viên tự cập nhật SĐT + email của mình (qua RPC update_my_contact).
 * Các thông tin khác (họ tên, CCCD, phòng ban, số tài khoản) chỉ đọc —
 * muốn đổi phải liên hệ quản trị.
 */
import { useEffect, useState } from 'react'
import { Bell, BellOff, CheckCircle2, Mail, Phone, UserCircle2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { getMyContact, updateMyContact } from '@/lib/api'
import { getPushStatus, subscribePush, unsubscribePush } from '@/lib/push'
import { useAuth } from '@/contexts/AuthContext'
import { ROLE_LABEL } from '@/lib/types'

/** Khối bật/tắt thông báo đẩy cho THIẾT BỊ đang dùng (v0.27). */
function PushSettings({ userId }: { userId: string }) {
  const [status, setStatus] = useState<'loading' | 'unsupported' | 'denied' | 'subscribed' | 'off'>('loading')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getPushStatus().then(setStatus).catch(() => setStatus('unsupported'))
  }, [])

  const onToggle = async () => {
    setBusy(true); setError(null)
    try {
      if (status === 'subscribed') {
        await unsubscribePush()
        setStatus('off')
      } else {
        await subscribePush(userId)
        setStatus('subscribed')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không thay đổi được cài đặt thông báo.')
      setStatus(await getPushStatus().catch(() => 'unsupported' as const))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Bell className="h-4 w-4 text-primary" /> Thông báo trên thiết bị này
        </CardTitle>
        <CardDescription>
          Nhận thông báo đẩy khi có tin nhắn mới, ghim quan trọng, bản tin và đơn nghỉ phép — kể cả khi không mở app.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
        )}
        {status === 'loading' ? (
          <Skeleton className="h-9 w-40" />
        ) : status === 'unsupported' ? (
          <p className="text-sm text-muted-foreground">
            Trình duyệt này chưa hỗ trợ thông báo đẩy. Trên iPhone: cần iOS 16.4+ và mở app từ icon đã "Thêm vào Màn hình chính".
          </p>
        ) : status === 'denied' ? (
          <p className="text-sm text-muted-foreground">
            Bạn đã chặn quyền thông báo cho trang web này. Mở cài đặt trình duyệt → quyền Thông báo → cho phép, rồi quay lại đây.
          </p>
        ) : (
          <div className="flex items-center gap-3">
            <Button onClick={onToggle} disabled={busy} variant={status === 'subscribed' ? 'outline' : 'default'}>
              {status === 'subscribed'
                ? <><BellOff className="mr-2 h-4 w-4" /> Tắt thông báo</>
                : <><Bell className="mr-2 h-4 w-4" /> Bật thông báo</>}
            </Button>
            <span className="text-sm text-muted-foreground">
              {status === 'subscribed' ? 'Đang bật trên thiết bị này.' : 'Đang tắt.'}
            </span>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Cài đặt áp dụng riêng từng thiết bị — điện thoại và máy tính bật/tắt độc lập.
        </p>
      </CardContent>
    </Card>
  )
}

const isValidEmail = (s: string) => s === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)
const isValidPhone = (s: string) => s === '' || /^[0-9+\-.\s()]{6,20}$/.test(s)

export default function ProfilePage() {
  const { profile } = useAuth()
  const employeeId = profile?.user.employee_id ?? null

  const [hoTen, setHoTen] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  useEffect(() => {
    if (!employeeId) { setLoading(false); return }
    (async () => {
      setLoading(true); setError(null)
      try {
        const c = await getMyContact(employeeId)
        setHoTen(c.ho_ten)
        setPhone(c.so_dien_thoai ?? '')
        setEmail(c.email ?? '')
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được thông tin cá nhân.')
      } finally {
        setLoading(false)
      }
    })()
  }, [employeeId])

  const onSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null); setDone(false)
    if (!isValidPhone(phone)) { setError('Số điện thoại không hợp lệ.'); return }
    if (!isValidEmail(email)) { setError('Email không hợp lệ.'); return }
    setSaving(true)
    try {
      await updateMyContact(phone.trim(), email.trim())
      setDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lưu được thay đổi.')
    } finally {
      setSaving(false)
    }
  }

  if (!employeeId) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <UserCircle2 className="h-6 w-6 text-primary" /> Thông tin cá nhân
        </h1>
        <Alert variant="warning">
          <AlertTitle>Chưa liên kết hồ sơ nhân viên</AlertTitle>
          <AlertDescription>
            Tài khoản của bạn chưa được liên kết với hồ sơ nhân viên. Liên hệ quản trị hệ thống để được hỗ trợ.
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <UserCircle2 className="h-6 w-6 text-primary" /> Thông tin cá nhân
        </h1>
        <p className="text-sm text-muted-foreground">
          Bạn có thể tự cập nhật số điện thoại và email. Các thông tin khác do quản trị quản lý.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Thông tin liên hệ</CardTitle>
          <CardDescription>Thay đổi sẽ được ghi vào nhật ký hệ thống.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <form onSubmit={onSave} className="space-y-4">
              {error && (
                <Alert variant="destructive">
                  <AlertTitle>Lỗi</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              {done && (
                <Alert variant="success">
                  <CheckCircle2 className="h-4 w-4" />
                  <AlertTitle>Đã lưu</AlertTitle>
                  <AlertDescription>Thông tin liên hệ của bạn đã được cập nhật.</AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                <Label>Họ và tên</Label>
                <Input value={hoTen} disabled readOnly />
                <p className="text-xs text-muted-foreground">Muốn đổi họ tên / số tài khoản, vui lòng liên hệ quản trị.</p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="phone">Số điện thoại</Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-2.5 h-5 w-5 text-muted-foreground" />
                  <Input
                    id="phone" className="pl-10" inputMode="tel" placeholder="VD: 0912345678"
                    value={phone} onChange={(e) => { setPhone(e.target.value); setDone(false) }}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-2.5 h-5 w-5 text-muted-foreground" />
                  <Input
                    id="email" type="email" className="pl-10" placeholder="VD: nguyenvana@email.com"
                    value={email} onChange={(e) => { setEmail(e.target.value); setDone(false) }}
                  />
                </div>
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {profile && <PushSettings userId={profile.user.id} />}

      <Card>
        <CardHeader><CardTitle className="text-base">Tài khoản</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm">
          <div><span className="text-muted-foreground">CCCD: </span>{profile?.user.cccd}</div>
          <div><span className="text-muted-foreground">Vai trò: </span>{profile ? ROLE_LABEL[profile.user.role] : '—'}</div>
          <div><span className="text-muted-foreground">Phòng ban: </span>{profile?.department?.name ?? '—'}</div>
        </CardContent>
      </Card>
    </div>
  )
}
