import { useState } from 'react'
import { cn } from '@/lib/utils'
import { TRACK_COLOR, TRACK_LABEL, TRACK_ORDER, type TrackStatus } from '@dangbo/lib/partyReview'

type Counts = Record<TrackStatus, number>

/**
 * Thanh 100% chia theo trạng thái (Đạt → Chờ → Bổ sung → Chưa nộp, thứ tự cố định).
 * Theo hướng dẫn dataviz: đoạn mảnh, khe 2px giữa các đoạn, bo 4px hai đầu, chú giải
 * luôn có, nhãn số đi kèm chữ (màu chỉ để nhận dạng), di chuột xem chi tiết từng đoạn.
 */
export function StatusBar({ counts, label, className, showLegend = true }: {
  counts: Counts
  label: string
  className?: string
  showLegend?: boolean
}) {
  const [hover, setHover] = useState<TrackStatus | null>(null)
  const total = TRACK_ORDER.reduce((n, s) => n + counts[s], 0)
  if (total === 0) return null
  const pct = (n: number) => Math.round((1000 * n) / total) / 10

  return (
    <div className={cn('rounded-lg border bg-white p-3', className)}>
      <div className="mb-1.5 flex items-baseline gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-slate-700">{label}</span>
        <span className="ml-auto tabular-nums">{hover ? `${TRACK_LABEL[hover]}: ${counts[hover]}/${total} (${pct(counts[hover]).toLocaleString('vi-VN')}%)` : `${total} lượt yêu cầu`}</span>
      </div>
      <div className="flex h-3.5 w-full gap-[2px]" role="img"
        aria-label={TRACK_ORDER.map((s) => `${TRACK_LABEL[s]} ${counts[s]}`).join(', ')}>
        {TRACK_ORDER.filter((s) => counts[s] > 0).map((s, i, arr) => (
          <div key={s}
            className={cn('h-full transition-opacity', i === 0 && 'rounded-l', i === arr.length - 1 && 'rounded-r',
              hover && hover !== s && 'opacity-40')}
            style={{ width: `${(100 * counts[s]) / total}%`, minWidth: 4, background: TRACK_COLOR[s] }}
            onMouseEnter={() => setHover(s)} onMouseLeave={() => setHover(null)}
            title={`${TRACK_LABEL[s]}: ${counts[s]} (${pct(counts[s]).toLocaleString('vi-VN')}%)`} />
        ))}
      </div>
      {showLegend && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
          {TRACK_ORDER.map((s) => (
            <li key={s} className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: TRACK_COLOR[s] }} aria-hidden />
              {TRACK_LABEL[s]} <b className="tabular-nums">{counts[s]}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
