import { useEffect, useRef, useState } from 'react'
import { Check, LayoutGrid, Star, Wallet } from 'lucide-react'
import { cn } from '@/lib/utils'
import { APP_LINKS, type AppKey } from '@/lib/loginTarget'

/**
 * Nút chuyển đổi giữa Hệ thống lương (/) và Cổng thông tin Đảng bộ (/dangbo/)
 * — Module 9. Hai ứng dụng cùng tên miền nên dùng chung phiên đăng nhập:
 * bấm là sang ngay, không phải đăng nhập lại. Dùng chung cho cả hai site.
 *
 * GĐ0: hiện cho mọi người đã đăng nhập. GĐ1 (có bảng party_roles) sẽ chỉ hiện
 * với người có vai trò Đảng + admin — truyền `visible` từ nơi gọi.
 */
const APPS: { key: AppKey; label: string; hint: string; icon: typeof Wallet }[] = [
  { key: 'luong', label: 'Hệ thống lương', hint: 'Lương, chấm công, vận tải…', icon: Wallet },
  { key: 'dangbo', label: 'Đảng bộ V75', hint: 'Cổng thông tin Đảng bộ', icon: Star },
]

export function AppSwitcher({
  current,
  tone = 'light',
  visible = true,
}: {
  current: AppKey
  /** 'light' = header nền sáng (web lương) · 'dark' = header nền đỏ (site Đảng bộ) */
  tone?: 'light' | 'dark'
  visible?: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  if (!visible) return null
  const cur = APPS.find((a) => a.key === current) ?? APPS[0]

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Chuyển hệ thống"
        className={cn(
          'flex items-center gap-1.5 rounded-md px-2.5 py-2 text-sm font-medium',
          tone === 'light' ? 'border bg-card hover:bg-accent' : 'text-white hover:bg-white/10',
        )}
      >
        <LayoutGrid className="h-5 w-5" aria-hidden />
        <span className="hidden lg:inline">{cur.label}</span>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-md border bg-white text-slate-900 shadow-lg dark:bg-popover dark:text-popover-foreground"
        >
          <div className="border-b px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-muted-foreground">
            Chuyển hệ thống
          </div>
          {APPS.map((a) => {
            const active = a.key === current
            const party = a.key === 'dangbo'
            return (
              <a
                key={a.key}
                role="menuitem"
                href={APP_LINKS[a.key]}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => { if (active) { e.preventDefault(); setOpen(false) } }}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 hover:bg-slate-100 dark:hover:bg-accent',
                  active && 'bg-slate-50 dark:bg-accent/60',
                )}
              >
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-md',
                    party ? 'bg-red-700 text-amber-300' : 'bg-sky-500 text-white',
                  )}
                >
                  <a.icon className={cn('h-5 w-5', party && 'fill-amber-300')} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{a.label}</span>
                  <span className="block truncate text-xs text-slate-500 dark:text-muted-foreground">{a.hint}</span>
                </span>
                {active && <Check className="h-4 w-4 text-emerald-600" aria-label="Đang dùng" />}
              </a>
            )
          })}
        </div>
      )}
    </div>
  )
}
