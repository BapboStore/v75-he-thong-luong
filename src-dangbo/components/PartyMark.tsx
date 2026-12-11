import { cn } from '@/lib/utils'

/** Biểu tượng ngôi sao vàng trên nền đỏ (dùng cho đầu trang, không phải con dấu). */
export function PartyMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn('h-10 w-10 shrink-0', className)} aria-hidden>
      <rect width="64" height="64" rx="14" fill="#B91C1C" />
      <path fill="#FCD34D" d="M32 10l6.2 19.1H58l-16 11.7 6.1 19.1L32 48.2 15.9 59.9 22 40.8 6 29.1h19.8z" />
    </svg>
  )
}
