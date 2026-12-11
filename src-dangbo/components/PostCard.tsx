import { Link } from 'react-router-dom'
import { CalendarDays, Star } from 'lucide-react'
import { cn } from '@/lib/utils'
import { categoryBySlug } from '@dangbo/lib/site'
import { coverUrl, excerpt, fmtDateVN, type FeedItem } from '@dangbo/lib/publicPosts'
import { PartyMark } from './PartyMark'

/** Thẻ tin trên Cổng công khai. `big` = tin nổi bật (ảnh lớn bên trái). */
export function PostCard({ item, big = false }: { item: FeedItem; big?: boolean }) {
  const img = coverUrl(item.cover_path)
  const cat = categoryBySlug(item.category)
  return (
    <Link to={`/tin/${item.id}`}
      className={cn('group flex overflow-hidden rounded-xl border bg-white shadow-sm transition hover:shadow-md',
        big ? 'flex-col md:flex-row' : 'flex-col')}>
      <div className={cn('relative shrink-0 bg-gradient-to-br from-party-red to-party-red-dark',
        big ? 'aspect-[16/9] md:aspect-auto md:w-1/2' : 'aspect-[16/9]')}>
        {img
          ? <img src={img} alt="" loading="lazy" className="h-full w-full object-cover" />
          : <div className="flex h-full w-full items-center justify-center"><PartyMark className="h-14 w-14 opacity-90" /></div>}
        {item.is_featured && (
          <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded bg-party-gold px-2 py-0.5 text-xs font-semibold text-white">
            <Star className="h-3 w-3 fill-white" aria-hidden /> Nổi bật
          </span>
        )}
      </div>
      <div className={cn('flex min-w-0 flex-1 flex-col p-4', big && 'md:p-6')}>
        {cat && <span className="text-xs font-semibold uppercase tracking-wide text-party-gold">{cat.title}</span>}
        <h3 className={cn('mt-1 font-bold leading-snug text-slate-900 group-hover:text-party-red', big ? 'text-xl md:text-2xl' : 'line-clamp-3 text-base')}>
          {item.title}
        </h3>
        {item.summary && <p className={cn('mt-2 text-sm text-slate-600', big ? 'line-clamp-5' : 'line-clamp-3')}>{excerpt(item.summary, big ? 400 : 180)}</p>}
        <p className="mt-auto flex items-center gap-1 pt-3 text-xs text-muted-foreground">
          <CalendarDays className="h-3.5 w-3.5" aria-hidden /> {fmtDateVN(item.published_at)}
        </p>
      </div>
    </Link>
  )
}
