import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft, Lock, ShieldCheck, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useAuth } from '@/contexts/AuthContext'
import { callAuthLockout } from '@/lib/api'
import { AUTHOR } from '@/lib/org'
import { isValidCccd } from '@/lib/utils'
import { MAIN_SITE_URL, PARTY_ORG, asset, safeRedirect } from '@dangbo/lib/site'
import { PartyMark } from '@dangbo/components/PartyMark'

/**
 * Đăng nhập Nội bộ — DÙNG CHUNG tài khoản Hệ thống lương: cùng CCCD + mật khẩu,
 * kiểm tra phía máy chủ qua Edge Function `auth-lockout` (action=login).
 */
export default function LoginPage() {
  const { session, signInWithCccd, loading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const st = location.state as { from?: { pathname?: string; search?: string } } | null
  const from = safeRedirect(st?.from ? `${st.from.pathname ?? ''}${st.from.search ?? ''}` : undefined)

  const [cccd, setCccd] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(0)

  useEffect(() => {
    if (!loading && session) navigate(from, { replace: true })
  }, [loading, session, navigate, from])

  useEffect(() => {
    if (secondsLeft <= 0) return
    const id = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(id)
  }, [secondsLeft])

  const checkLocked = async (c: string): Promise<boolean> => {
    if (!isValidCccd(c)) return false
    try {
      const resp = await callAuthLockout('check', c)
      if (resp.locked) {
        setSecondsLeft(resp.remaining_seconds)
        setError(`Tài khoản đang bị khoá. Thử lại sau ${resp.remaining_seconds}s.`)
        return true
      }
      setSecondsLeft(0)
    } catch { /* lỗi mạng: không chặn, máy chủ vẫn kiểm tra khi đăng nhập */ }
    return false
  }

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!isValidCccd(cccd)) { setError('CCCD phải là 9–12 chữ số.'); return }
    if (password.length < 4) { setError('Mật khẩu không hợp lệ.'); return }
    if (await checkLocked(cccd)) return

    setSubmitting(true)
    const result = await signInWithCccd(cccd, password)
    setSubmitting(false)
    if (result.ok) { navigate(from, { replace: true }); return }
    if (result.lockedSeconds && result.lockedSeconds > 0) setSecondsLeft(result.lockedSeconds)
    setError(result.message)
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-gradient-to-br from-party-red-dark via-party-red to-party-red-dark px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center text-white">
          <PartyMark className="mx-auto h-16 w-16 rounded-[14px] ring-2 ring-party-gold-light" />
          <h1 className="mt-4 text-xl font-bold uppercase leading-snug">{PARTY_ORG.name}</h1>
          <p className="text-sm text-white/80">Đăng nhập Nội bộ — dùng tài khoản Hệ thống V75</p>
        </div>

        <Card className="border-t-4 border-t-party-gold shadow-xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /> Đăng nhập</CardTitle>
            <CardDescription>Số CCCD và mật khẩu giống như khi đăng nhập web Hệ thống lương</CardDescription>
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
                    id="cccd" inputMode="numeric" autoComplete="username" placeholder="VD: 001199000001"
                    className="pl-10" value={cccd} maxLength={12} required
                    onChange={(e) => setCccd(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    onBlur={() => { if (isValidCccd(cccd)) void checkLocked(cccd) }}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Mật khẩu</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-5 w-5 text-muted-foreground" />
                  <Input
                    id="password" type="password" autoComplete="current-password" placeholder="••••••••"
                    className="pl-10" value={password} required onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </div>
              <Button type="submit" className="w-full" disabled={submitting || secondsLeft > 0}>
                {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </Button>
            </form>
            <p className="mt-4 text-center text-xs text-muted-foreground">
              Quên mật khẩu hoặc cần đổi mật khẩu: vào{' '}
              <a href={MAIN_SITE_URL} className="font-medium text-primary underline">v75.io.vn</a>{' '}
              hoặc liên hệ quản trị hệ thống.
            </p>
          </CardContent>
        </Card>

        <div className="mt-5 flex flex-col items-center gap-2 text-xs text-white/75">
          <Link to="/" className="inline-flex items-center gap-1 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> Về Cổng thông tin công khai
          </Link>
          <p className="flex items-center gap-2 text-center">
            <img src={asset('author-logo.svg')} alt="" className="h-5 w-5" aria-hidden />
            © {new Date().getFullYear()} {AUTHOR.credit}
          </p>
        </div>
      </div>
    </div>
  )
}
