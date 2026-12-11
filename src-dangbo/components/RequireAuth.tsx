import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { KeyRound } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'

/** Vùng Nội bộ: bắt buộc đăng nhập. Phân quyền theo vai trò Đảng có từ GĐ1. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, session, profile } = useAuth()
  const location = useLocation()

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Đang kiểm tra đăng nhập…</div>
  }
  if (!session) {
    return <Navigate to="/dang-nhap" replace state={{ from: { pathname: location.pathname, search: location.search } }} />
  }
  // Mật khẩu tạm: đổi trên web Hệ thống lương (một nơi duy nhất quản lý mật khẩu).
  if (profile?.user.must_change_password) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-party-bg px-4">
        <div className="max-w-md rounded-xl border-t-4 border-t-party-gold bg-white p-6 text-center shadow">
          <KeyRound className="mx-auto h-8 w-8 text-party-gold" aria-hidden />
          <h1 className="mt-2 text-lg font-bold">Cần đổi mật khẩu tạm</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Tài khoản đang dùng mật khẩu tạm. Vui lòng đổi mật khẩu trên web Hệ thống V75, sau đó quay lại trang này.
          </p>
          <a
            href="/change-password"
            className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Đổi mật khẩu tại v75.io.vn
          </a>
        </div>
      </div>
    )
  }
  return <>{children}</>
}
