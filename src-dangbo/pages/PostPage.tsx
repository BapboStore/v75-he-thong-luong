import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CalendarDays, Loader2 } from 'lucide-react'
import { errorText } from '@/lib/utils'
import { categoryBySlug } from '@dangbo/lib/site'
import { PublicLayout } from '@dangbo/components/PublicLayout'
import { coverUrl, fetchPublicPost, fmtDateVN, type PublicPost } from '@dangbo/lib/publicPosts'

/** Đọc một tin công khai. Nội dung hiển thị dạng văn bản (không render HTML). */
export default function PostPage() {
  const { id = '' } = useParams()
  const [post, setPost] = useState<PublicPost | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  // Trả lại tiêu đề tab khi rời trang tin
  useEffect(() => {
    const prev = document.title
    return () => { document.title = prev }
  }, [])

  useEffect(() => {
    setPost(undefined); setError(null)
    fetchPublicPost(id).then((p) => {
      setPost(p)
      if (p) document.title = `${p.title} — Đảng bộ V75`
    }).catch((e) => { setError(errorText(e, 'Không tải được tin.')); setPost(null) })
  }, [id])

  const cat = post ? categoryBySlug(post.category) : undefined
  const img = coverUrl(post?.cover_path)

  return (
    <PublicLayout>
      {post === undefined && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải…</p>}
      {post === null && (
        <div className="rounded-xl border bg-white p-8 text-center shadow-sm">
          <p className="font-medium">{error ?? 'Không tìm thấy tin hoặc tin đã được gỡ.'}</p>
          <Link to="/" className="mt-2 inline-block text-sm text-party-red underline">Về trang chủ</Link>
        </div>
      )}
      {post && (
        <article className="mx-auto max-w-3xl">
          <nav className="text-sm text-muted-foreground">
            <Link to="/" className="hover:text-party-red">Trang chủ</Link>
            {cat && <> › <Link to={`/chuyen-muc/${cat.slug}`} className="hover:text-party-red">{cat.title}</Link></>}
          </nav>
          <h1 className="mt-3 text-2xl font-bold leading-snug text-slate-900 sm:text-3xl">{post.title}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays className="h-4 w-4" aria-hidden /> {fmtDateVN(post.published_at)}
            {post.branch_name && <span>· {post.branch_name}</span>}
          </p>
          {post.summary && <p className="mt-4 border-l-4 border-party-gold pl-3 font-semibold leading-relaxed text-slate-800">{post.summary}</p>}
          {img && <img src={img} alt="" className="mt-5 w-full rounded-lg object-cover shadow-sm" />}
          <div className="mt-5 whitespace-pre-wrap break-words text-base leading-relaxed text-slate-800">{post.content}</div>
        </article>
      )}
    </PublicLayout>
  )
}
