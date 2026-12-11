import { ShieldAlert } from 'lucide-react'
import { SECRET_WARNING } from '@dangbo/lib/site'
import { cn } from '@/lib/utils'

/** Cảnh báo Bí mật Nhà nước — đặt ở MỌI khu vực đăng bài và tải file. */
export function SecretWarning({ className }: { className?: string }) {
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900',
        className,
      )}
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-party-gold" aria-hidden />
      <span>{SECRET_WARNING}</span>
    </div>
  )
}
