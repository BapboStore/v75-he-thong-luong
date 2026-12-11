/** Module 10 — khung dùng chung của các trang Tài sản. */
import { useEffect, type ReactNode } from 'react'
import { Lock, X } from 'lucide-react'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { STATUS_LABEL, isAssetStaff, type AssetAccess, type AssetStatus } from '@/lib/assets'
import { cn } from '@/lib/utils'

/** Hộp thoại rộng (Dialog chung giới hạn 512px, không đủ cho hồ sơ tài sản). */
export function Modal({ title, desc, onClose, children, footer, width = 'max-w-3xl' }: {
  title: string; desc?: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: string
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', k)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = '' }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className={cn('relative z-10 flex max-h-[94vh] w-full flex-col rounded-t-lg border bg-background shadow-xl sm:rounded-lg', width)}>
        <div className="flex items-start justify-between gap-3 border-b p-4">
          <div>
            <h3 className="text-lg font-semibold">{title}</h3>
            {desc && <p className="text-sm text-muted-foreground">{desc}</p>}
          </div>
          <button type="button" aria-label="Đóng" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-accent"><X className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t p-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, hint, required, full, children }: { label: string; hint?: string; required?: boolean; full?: boolean; children: ReactNode }) {
  return (
    <div className={cn('space-y-1', full && 'sm:col-span-2')}>
      <Label>{label}{required && <span className="text-destructive"> *</span>}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

const STATUS_VARIANT: Record<AssetStatus, BadgeProps['variant']> = {
  dang_dung: 'success', nam_xuong: 'warning', tam_ngung: 'secondary', cho_thanh_ly: 'destructive', da_giam: 'outline',
}
export const StatusBadge = ({ s }: { s: AssetStatus }) => <Badge variant={STATUS_VARIANT[s]} className="whitespace-nowrap">{STATUS_LABEL[s]}</Badge>

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'bad' | 'warn' }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={cn('mt-1 text-2xl font-bold tabular-nums', tone === 'bad' && 'text-destructive', tone === 'warn' && 'text-amber-600 dark:text-amber-400')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

/** Chặn trang khi chưa tải quyền / chưa được cấp vai trò tài sản. */
export function AssetGate({ access, children }: { access: AssetAccess | null; children: ReactNode }) {
  if (!access) return <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Đang tải quyền…</div>
  if (!isAssetStaff(access)) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Lock className="h-8 w-8" />
        <div className="font-medium text-foreground">Bạn chưa được cấp vai trò Tài sản</div>
        <div className="text-sm">Quản trị hệ thống cấp tại Tài sản, mục Phân quyền & loại tài sản.</div>
      </div>
    )
  }
  return <>{children}</>
}

export function Tabs<T extends string>({ items, value, onChange }: { items: [T, string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b" role="tablist">
      {items.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
            value === k ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{l}</button>
      ))}
    </div>
  )
}
