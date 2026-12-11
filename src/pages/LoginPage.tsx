import { useEffect, useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { AlertCircle, Lock, ShieldCheck, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useAuth } from '@/contexts/AuthContext'
import { ORG, AUTHOR } from '@/lib/org'
import { isValidCccd } from '@/lib/utils'
import { callAuthLockout } from '@/lib/api'
import { cn } from '@/lib/utils'
import { DANGBO_HOME, loginTargetFromSearch } from '@/lib/loginTarget'


export default function LoginPage() {
  const { session, signInWithCccd, loading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: { pathname?: string } })?.from?.pathname ?? '/'

  const [cccd, setCccd] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Lockout state (server-side qua Edge Function `auth-lockout`)
  const [serverLocked, setServerLocked] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(0)
  // Module 9: link /login?den=dangbo → đăng nhập xong vào thẳng Cổng Đảng bộ (/dangbo/).
  // Trang không hiện ô chọn; chuyển qua lại dùng nút AppSwitcher trên header.
  const target = loginTargetFromSearch(location.search)
  // Chỉ chuyển sang site Đảng bộ khi VỪA bấm đăng nhập (người đã đăng nhập sẵn
  // mở /login vẫn về Hệ thống lương như cũ).
  const goDangbo = useRef(false)

  useEffect(() => {
    if (loading || !session) return
    if (goDangbo.current) window.location.replace(DANGBO_HOME)
    else navigate(from, { replace: true })
  }, [loading, session, navigate, from])

  // Đếm ngược thời gian khoá còn lại (client-side ticker, không gọi lại server).
  useEffect(() => {
    if (secondsLeft <= 0) {
      if (serverLocked) setServerLocked(false)
      return
    }
    const id = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1))
    }, 1000)
    return () => clearInterval(id)
  }, [secondsLeft, serverLocked])

  /** Kiểm tra lock server-side khi user blur ô CCCD hoặc nhấn login. */
  const checkLockoutForCccd = async (c: string): Promise<boolean> => {
    if (!isValidCccd(c)) return false
    try {
      const resp = await callAuthLockout('check', c)
      if (resp.locked) {
        setServerLocked(true)
        setSecondsLeft(resp.remaining_seconds)
        setError(`Tài khoản đang bị khoá. Thử lại sau ${resp.remaining_seconds}s.`)
        return true
      }
      setServerLocked(false)
      setSecondsLeft(0)
      return false
    } catch (e) {
      // Edge Function lỗi / mạng → KHÔNG block UI, log warn, dùng client fallback
      // eslint-disable-next-line no-console
      console.warn('[V75] auth-lockout check thất bại:', e)
      return false
    }
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!isValidCccd(cccd)) { setError('CCCD phải là 9–12 chữ số.'); return }
    if (password.length < 4) { setError('Mật khẩu không hợp lệ.'); return }

    // 1. Check server-side lockout
    const isLocked = await checkLockoutForCccd(cccd)
    if (isLocked) return

    setSubmitting(true)
    goDangbo.current = target === 'dangbo'
    const result = await signInWithCccd(cccd, password)
    setSubmitting(false)

    if (result.ok) {
      if (target === 'dangbo') window.location.replace(DANGBO_HOME)
      else navigate(from, { replace: true })
      return
    }
    goDangbo.current = false
    if (result.lockedSeconds && result.lockedSeconds > 0) {
      setServerLocked(true)
      setSecondsLeft(result.lockedSeconds)
    }
    setError(result.message)
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-sky-50 via-white to-sky-100 dark:from-slate-950 dark:via-background dark:to-slate-900 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          {/* Nền trắng cố định để logo hiển thị đúng cả ở chế độ tối */}
          <div className="mx-auto h-20 w-20 rounded-2xl bg-white p-1.5 shadow-md ring-1 ring-border">
            <img src={ORG.logoUrl} alt={`Logo ${ORG.shortName}`} className="h-full w-full object-contain" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight">{ORG.name}</h1>
          <p className="text-sm text-muted-foreground">Hệ thống Quản lý Tiền lương — đăng nhập bằng số CCCD</p>
        </div>

        <Card className="shadow-lg">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Đăng nhập</CardTitle>
            <CardDescription>Lần đầu sử dụng, dùng mật khẩu tạm trên phiếu được cấp</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} className="space-y-4">
              {error && (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Không thể đăng nhập</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              )}
              {secondsLeft > 0 && (
                <Alert variant="warning">
                  <Lock className="h-4 w-4" />
                  <AlertTitle>Tài khoản đang bị khoá</AlertTitle>
                  <AlertDescription>Còn {secondsLeft}s nữa bạn mới có thể thử lại.</AlertDescription>
                </Alert>
              )}

              <div className="space-y-2">
                <Label htmlFor="cccd">Số CCCD</Label>
                <div className="relative">
                  <User className="absolute left-3 top-2.5 h-5 w-5 text-muted-foreground" />
                  <Input
                    id="cccd"
                    inputMode="numeric"
                    autoComplete="username"
                    placeholder="VD: 001199000001"
                    className="pl-10"
                    value={cccd}
                    onChange={(e) => setCccd(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    onBlur={() => { if (isValidCccd(cccd)) void checkLockoutForCccd(cccd) }}
                    maxLength={12}
                    required
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">Mật khẩu</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-5 w-5 text-muted-foreground" />
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="••••••••"
                    className="pl-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
              </div>

              <Button
                type="submit"
                className={cn('w-full', target === 'dangbo' && 'bg-red-700 text-white hover:bg-red-800')}
                disabled={submitting || serverLocked}
              >
                {submitting ? 'Đang đăng nhập...' : target === 'dangbo' ? 'Đăng nhập vào Đảng bộ' : 'Đăng nhập'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          Quên mật khẩu vui lòng liên hệ quản trị hệ thống.
        </p>
        <p className="mt-2 flex items-center justify-center gap-2 text-center text-xs leading-snug text-muted-foreground">
          <img src={AUTHOR.logoUrl} alt="" className="h-6 w-6" aria-hidden />
          <span>
            © {new Date().getFullYear()} {AUTHOR.creditLine1}
            <br />
            {AUTHOR.creditLine2}
          </span>
        </p>
      </div>
    </div>
  )
}
