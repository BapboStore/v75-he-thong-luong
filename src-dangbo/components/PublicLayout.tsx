import { useState, type ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { LogIn, Menu, X, LayoutDashboard } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { AUTHOR } from '@/lib/org'
import { cn } from '@/lib/utils'
import { PARTY_ORG, PUBLIC_CATEGORIES, asset } from '@dangbo/lib/site'
import { PartyMark } from './PartyMark'

const navCls = ({ isActive }: { isActive: boolean }) =>
  cn(
    'whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors',
    isActive ? 'bg-white/15 text-party-gold-light' : 'text-white/90 hover:bg-white/10 hover:text-white',
  )

/** Khung Cổng công khai: đầu trang đỏ cờ, menu chuyên mục, nút Đăng nhập Nội bộ góc phải. */
export function PublicLayout({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const [open, setOpen] = useState(false)

  return (
    <div className="flex min-h-screen flex-col bg-party-bg">
      <header className="bg-party-red text-white shadow">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <PartyMark className="h-11 w-11 ring-2 ring-party-gold-light/60 rounded-[14px]" />
            <div className="min-w-0 leading-tight">
              <p className="hidden truncate text-[11px] uppercase tracking-wider text-party-gold-light sm:block">{PARTY_ORG.parentName}</p>
              <p className="line-clamp-3 text-[12px] font-bold uppercase sm:line-clamp-2 sm:text-lg">{PARTY_ORG.name}</p>
            </div>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <Link
              to={session ? '/noi-bo' : '/dang-nhap'}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-party-gold px-3 py-2 text-sm font-semibold text-white shadow hover:bg-amber-700"
            >
              {session ? <LayoutDashboard className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}
              <span className="hidden sm:inline">{session ? 'Vào Nội bộ' : 'Đăng nhập Nội bộ'}</span>
              <span className="sm:hidden">{session ? 'Nội bộ' : 'Đăng nhập'}</span>
            </Link>
            <button
              type="button"
              className="rounded-md p-2 hover:bg-white/10 md:hidden"
              aria-label={open ? 'Đóng menu' : 'Mở menu'}
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        <nav className="border-t border-white/15 bg-party-red-dark/40">
          <div
            className={cn(
              'mx-auto max-w-6xl flex-col gap-1 px-4 py-2 md:flex md:flex-row md:items-center',
              open ? 'flex' : 'hidden',
            )}
          >
            <NavLink to="/" end className={navCls} onClick={() => setOpen(false)}>Trang chủ</NavLink>
            {PUBLIC_CATEGORIES.map((c) => (
              <NavLink key={c.slug} to={`/chuyen-muc/${c.slug}`} className={navCls} onClick={() => setOpen(false)}>
                {c.title}
              </NavLink>
            ))}
          </div>
        </nav>
        <div className="h-1 bg-party-gold" />
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>

      <footer className="border-t-4 border-party-gold bg-party-red-dark text-white/85">
        <div className="mx-auto max-w-6xl px-4 py-5 text-sm">
          <p className="font-semibold uppercase text-white">{PARTY_ORG.name}</p>
          <p className="mt-1 text-xs text-white/70">
            Cổng thông tin chỉ đăng tải thông tin không thuộc danh mục Bí mật Nhà nước.
          </p>
          <p className="mt-3 flex items-center gap-2 text-xs text-white/60">
            <img src={asset('author-logo.svg')} alt="" className="h-5 w-5" aria-hidden />
            © {new Date().getFullYear()} {AUTHOR.credit}
          </p>
        </div>
      </footer>
    </div>
  )
}
