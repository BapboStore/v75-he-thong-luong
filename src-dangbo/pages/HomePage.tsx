import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Loader2, Newspaper } from 'lucide-react'
import { errorText } from '@/lib/utils'
import { PARTY_ORG, PUBLIC_CATEGORIES } from '@dangbo/lib/site'
import { PublicLayout } from '@dangbo/components/PublicLayout'
import { PostCard } from '@dangbo/components/PostCard'
import { fetchFeed, type FeedItem } from '@dangbo/lib/publicPosts'

/** Trang chủ Cổng công khai: tin nổi bật + tin mới + các chuyên mục. */
export default function HomePage() {
  const [items, setItems] = useState<FeedItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetchFeed(null, 13, 0).then(setItems).catch((e) => { setError(errorText(e, 'Không tải được tin.')); setItems([]) })
  }, [])

  const featured = items?.find((i) => i.is_featured) ?? items?.[0] ?? null
  const rest = (items ?? []).filter((i) => i.id !== featured?.id).slice(0, 12)

  return (
    <PublicLayout>
      <section className="overflow-hidden rounded-xl border bg-white shadow-sm">
        <div className="bg-gradient-to-r from-party-red to-party-red-dark px-6 py-7 text-white sm:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-party-gold-light">Cổng thông tin điện tử</p>
          <h1 className="mt-2 text-2xl font-bold uppercase leading-snug sm:text-3xl">{PARTY_ORG.name}</h1>
          <p className="mt-2 max-w-2xl text-sm text-white/85">
            Tin tức hoạt động, công tác triển khai nghị quyết, học tập và làm theo tư tưởng, đạo đức, phong cách Hồ Chí Minh.
          </p>
        </div>
      </section>

      {items === null && (
        <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải tin…</p>
      )}
      {error && <p className="mt-6 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}

      {featured && <div className="mt-6"><PostCard item={featured} big /></div>}

      {rest.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 border-b-2 border-party-gold pb-1.5 text-lg font-bold uppercase text-party-red">Tin mới</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rest.map((i) => <PostCard key={i.id} item={i} />)}
          </div>
        </section>
      )}

      {items !== null && items.length === 0 && !error && (
        <section className="mt-6 rounded-xl border bg-white p-6 text-center shadow-sm">
          <Newspaper className="mx-auto h-8 w-8 text-party-gold" aria-hidden />
          <p className="mt-2 font-medium">Chưa có bài viết được đăng.</p>
          <p className="text-sm text-muted-foreground">Bài viết sẽ hiển thị tại đây sau khi được Đảng ủy duyệt đăng.</p>
        </section>
      )}

      <section className="mt-8">
        <h2 className="mb-3 border-b-2 border-party-gold pb-1.5 text-lg font-bold uppercase text-party-red">Chuyên mục</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {PUBLIC_CATEGORIES.map((c) => (
            <Link key={c.slug} to={`/chuyen-muc/${c.slug}`}
              className="group rounded-xl border border-l-4 border-l-party-red bg-white p-5 shadow-sm transition hover:shadow-md">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-party-red">{c.title}</h3>
                <ChevronRight className="h-5 w-5 text-party-gold transition group-hover:translate-x-0.5" />
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>
            </Link>
          ))}
        </div>
      </section>
    </PublicLayout>
  )
}
