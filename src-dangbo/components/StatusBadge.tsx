import { cn } from '@/lib/utils'
import { TRACK_COLOR, TRACK_LABEL, type TrackStatus } from '@dangbo/lib/partyReview'

/** Trạng thái = chấm màu + nhãn chữ (chữ luôn màu mực, không dùng màu trạng thái). */
export function StatusBadge({ status, className }: { status: TrackStatus; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border bg-white px-2 py-0.5 text-xs font-semibold text-slate-800', className)}>
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: TRACK_COLOR[status] }} aria-hidden />
      {TRACK_LABEL[status]}
    </span>
  )
}
