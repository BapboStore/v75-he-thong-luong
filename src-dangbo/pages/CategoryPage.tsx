import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Loader2, Newspaper } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { errorText } from '@/lib/utils'
import { categoryBySlug } from '@dangbo/lib/site'
import { PublicLayout } from '@dangbo/components/PublicLayout'
import { PostCard } from '@dangbo/components/PostCard'
import { fetchFeed, type FeedItem, type PublicCategorySlug } from '@dangbo/lib/publicPosts'

const PAGE = 12

export default function CategoryPage() {
  const { slug } = useParams()
  const cat = categoryBySlug(slug)
  const [items, setItems] = useState<FeedItem[]>([])
  const [loading, setLoading] = useState(false)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (offset: number) => {
    if (!cat) return
    setLoading(true); setError(null)
    try {
      const page = await fetchFeed(cat.slug as PublicCategorySlug, PAGE, offset)
      setItems((prev) => (offset === 0 ? page : [...prev, ...page]))
      setMore(page.length === PAGE)
    } catch (e) { setError(errorText(e, 'Không tải được tin.')) } finally { setLoading(false) }
  }, [cat])

  useEffect(() => { setItems([]); void load(0) }, [load])

  return (
    <PublicLayout>
      {cat ? (
        <>
          <nav className="text-sm text-muted-foreground">
            <Link to="/" className="hover:text-party-red">Trang chủ</Link> › {cat.title}
          </nav>
          <h1 className="mt-2 border-b-2 border-party-gold pb-2 text-2xl font-bold uppercase text-party-red">{cat.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{cat.description}</p>
          {error && <p className="mt-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
          {items.length > 0 && (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((i) => <PostCard key={i.id} item={i} />)}
            </div>
          )}
          {loading && <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải…</p>}
          {!loading && items.length === 0 && !error && (
            <div className="mt-6 rounded-xl border bg-white p-8 text-center shadow-sm">
              <Newspaper className="mx-auto h-8 w-8 text-party-gold" aria-hidden />
              <p className="mt-2 font-medium">Chuyên mục chưa có bài viết.</p>
            </div>
          )}
          {more && !loading && (
            <div className="mt-6 text-center"><Button variant="outline" onClick={() => void load(items.length)}>Xem thêm</Button></div>
          )}
        </>
      ) : (
        <div className="rounded-xl border bg-white p-8 text-center shadow-sm">
          <p className="font-medium">Không tìm thấy chuyên mục.</p>
          <Link to="/" className="mt-2 inline-block text-sm text-party-red underline">Về trang chủ</Link>
        </div>
      )}
    </PublicLayout>
  )
}
