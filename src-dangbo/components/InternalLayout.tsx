import { useState, type ReactNode } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { Globe, LogOut, Menu } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { AUTHOR } from '@/lib/org'
import { cn } from '@/lib/utils'
import { AppSwitcher } from '@/components/AppSwitcher'
import { PARTY_ORG } from '@dangbo/lib/site'
import { useParty } from '@dangbo/lib/PartyContext'
import { INTERNAL_NAV, useNavAccess } from '@dangbo/lib/nav'
import { PartyMark } from './PartyMark'

export function InternalLayout({ children }: { children: ReactNode }) {
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const displayName = profile?.employee?.ho_ten ?? profile?.user.cccd ?? ''
  const party = useParty()
  const access = useNavAccess()
  const nav = INTERNAL_NAV.filter((n) => n.show(access))

  const groups = [...new Set(nav.map((n) => n.group))]

  const sidebar = (
    <nav className="space-y-4 p-3">
      {groups.map((g) => (
        <div key={g || 'root'}>
          {g && <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-party-gold-light/90">{g}</p>}
          {nav.filter((n) => n.group === g).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors',
                  isActive ? 'bg-white text-party-red font-semibold' : 'text-white/90 hover:bg-white/10',
                )
              }
            >
              <n.icon className="h-4 w-4 shrink-0" /> {n.label}
            </NavLink>
          ))}
        </div>
      ))}
      <Link to="/" className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-white/80 hover:bg-white/10">
        <Globe className="h-4 w-4" /> Cổng công khai
      </Link>
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-party-bg">
      <aside className="hidden w-64 shrink-0 bg-party-red-dark md:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <button className="absolute inset-0 bg-black/40" aria-label="Đóng menu" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 overflow-y-auto bg-party-red-dark">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b-4 border-party-gold bg-party-red px-4 py-2.5 text-white">
          <button className="rounded-md p-1.5 hover:bg-white/10 md:hidden" aria-label="Mở menu" onClick={() => setOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>
          <PartyMark className="h-8 w-8" />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-bold uppercase">{PARTY_ORG.name}</p>
            <p className="text-[11px] text-party-gold-light">Cổng thông tin nội bộ</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden max-w-[14rem] truncate text-sm sm:inline">{displayName}</span>
            <AppSwitcher current="dangbo" tone="dark" visible={party.hasAccess} />
            <button
              type="button"
              onClick={async () => { await signOut(); navigate('/', { replace: true }) }}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-sm hover:bg-white/10"
            >
              <LogOut className="h-4 w-4" /> <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6">{children}</main>
        <footer className="px-4 pb-4 text-center text-[11px] text-muted-foreground">
          © {new Date().getFullYear()} {AUTHOR.credit}
        </footer>
      </div>
    </div>
  )
}
