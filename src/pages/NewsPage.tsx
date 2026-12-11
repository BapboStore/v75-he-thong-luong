/**
 * /news — Bản tin đơn vị (v0.23, migration 021).
 *
 * Nơi đăng các bài viết của đơn vị: thông báo lớn, tin hoạt động, quy định…
 * - Mọi thành viên: đọc danh sách (bài ghim nổi bật lên đầu) + xem chi tiết.
 * - Admin (Quản trị Lương / Hệ thống): viết / sửa / xoá / ghim bài,
 *   ảnh bìa tối đa 5MB (bucket news-images riêng tư — signed URL).
 * - Mọi thao tác đăng/sửa/xoá được audit vào Nhật ký.
 */
import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft, ImagePlus, Newspaper, Pencil, Pin, Plus, RotateCw, Trash2, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { useAuth } from '@/contexts/AuthContext'
import { ORG } from '@/lib/org'
import {
  createNewsPost, deleteNewsPost, getNewsImageUrl, listNewsPosts, notifyPush,
  updateNewsPost, uploadNewsCover, ATTACHMENT_MAX_BYTES, type NewsPostInput,
} from '@/lib/api'
import { NEWS_CATEGORY_LABEL, type NewsCategory, type NewsPost } from '@/lib/types'
import { errorText } from '@/lib/utils'

/** Màu nhận diện 3 khối: Chính quyền (xanh dương) · Đảng (đỏ) · Công đoàn (xanh lá). */
const CATEGORY_STYLE: Record<NewsCategory, { bar: string; text: string; badge: string }> = {
  chinh_quyen: {
    bar: 'bg-sky-600',
    text: 'text-sky-700 dark:text-sky-400',
    badge: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-900',
  },
  dang: {
    bar: 'bg-red-600',
    text: 'text-red-700 dark:text-red-400',
    badge: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-900',
  },
  cong_doan: {
    bar: 'bg-green-600',
    text: 'text-green-700 dark:text-green-400',
    badge: 'bg-green-100 text-green-800 border-green-200 dark:bg-green-950/60 dark:text-green-300 dark:border-green-900',
  },
}

const CATEGORIES: NewsCategory[] = ['chinh_quyen', 'dang', 'cong_doan']

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
  })
}

/** Đoạn trích hiển thị trên thẻ bài viết. */
function excerpt(content: string, len = 180): string {
  const flat = content.replace(/\s+/g, ' ').trim()
  return flat.length <= len ? flat : flat.slice(0, len).trimEnd() + '…'
}

/** Ảnh bìa (signed URL nạp lười). */
function CoverImage({ path, className }: { path: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    getNewsImageUrl(path)
      .then(u => { if (alive) setUrl(u) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [path])
  if (failed) return null
  if (!url) return <Skeleton className={className} />
  return <img src={url} alt="Ảnh bìa bài viết" className={className} loading="lazy" />
}

// ─── Dialog soạn / sửa bài ───────────────────────────────────────────────────

interface EditorProps {
  editing: NewsPost | null
  onClose: () => void
  onSaved: () => void
}

function PostEditor({ editing, onClose, onSaved }: EditorProps) {
  const [title, setTitle] = useState(editing?.title ?? '')
  const [content, setContent] = useState(editing?.content ?? '')
  const [category, setCategory] = useState<NewsCategory>(editing?.category ?? 'chinh_quyen')
  const [pinned, setPinned] = useState(editing?.is_pinned ?? false)
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [removeCover, setRemoveCover] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const hasExistingCover = !!editing?.cover_path && !removeCover

  const onSave = async () => {
    if (!title.trim() || !content.trim()) { setError('Cần nhập tiêu đề và nội dung.'); return }
    setBusy(true); setError(null)
    try {
      let cover_path: string | null | undefined
      if (coverFile) cover_path = await uploadNewsCover(coverFile)
      else if (removeCover) cover_path = null
      // undefined = giữ nguyên ảnh cũ khi sửa

      const input: NewsPostInput = {
        title: title.trim(),
        content: content.trim(),
        category,
        is_pinned: pinned,
        ...(cover_path !== undefined ? { cover_path } : {}),
      }
      if (editing) {
        await updateNewsPost(editing.id, input)
      } else {
        const created = await createNewsPost({ ...input, cover_path: cover_path ?? null })
        notifyPush('news', created.id) // báo thành viên có bài viết mới
      }
      onSaved()
    } catch (e) {
      setError(errorText(e, 'Không lưu được bài viết.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Newspaper className="h-5 w-5 text-primary" /> {editing ? 'Sửa bài viết' : 'Viết bài mới'}
          </DialogTitle>
          <DialogDescription>
            Bài viết hiển thị cho mọi thành viên trong Bản tin đơn vị.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {error && (
            <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <div className="space-y-1.5">
              <Label htmlFor="post_title">Tiêu đề</Label>
              <Input id="post_title" value={title} onChange={e => setTitle(e.target.value)} maxLength={300} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="post_category">Khối</Label>
              <Select id="post_category" value={category} onChange={e => setCategory(e.target.value as NewsCategory)}>
                {/* Module 9: tin khối Đảng đăng ở Cổng thông tin Đảng bộ (/dangbo/) — chỉ giữ lựa chọn khi sửa bài cũ */}
                {CATEGORIES.filter(c => c !== 'dang' || editing?.category === 'dang').map(c => (
                  <option key={c} value={c}>{NEWS_CATEGORY_LABEL[c]}</option>
                ))}
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="post_content">Nội dung</Label>
            <Textarea
              id="post_content" rows={12} value={content}
              onChange={e => setContent(e.target.value)} maxLength={20000}
              placeholder="Nội dung bài viết… (xuống dòng để tách đoạn)"
            />
            <p className="text-right text-xs text-muted-foreground">{content.length.toLocaleString('vi-VN')}/20.000 ký tự</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="post_cover" type="file" accept="image/*" className="hidden"
              onChange={e => {
                const f = e.target.files?.[0]
                if (f) {
                  if (f.size > ATTACHMENT_MAX_BYTES) setError(`Ảnh "${f.name}" vượt quá 5MB.`)
                  else { setCoverFile(f); setRemoveCover(false); setError(null) }
                }
                e.target.value = ''
              }}
            />
            <Button variant="outline" size="sm" onClick={() => document.getElementById('post_cover')?.click()} disabled={busy}>
              <ImagePlus className="mr-1.5 h-4 w-4" />
              {coverFile ? 'Đổi ảnh bìa' : hasExistingCover ? 'Thay ảnh bìa' : 'Thêm ảnh bìa'}
            </Button>
            {coverFile && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                {coverFile.name}
                <button onClick={() => setCoverFile(null)} aria-label="Bỏ ảnh đã chọn"><X className="h-3.5 w-3.5" /></button>
              </span>
            )}
            {hasExistingCover && !coverFile && (
              <button onClick={() => setRemoveCover(true)} className="text-xs text-destructive hover:underline">
                Gỡ ảnh bìa hiện tại
              </button>
            )}
            {removeCover && (
              <span className="text-xs text-muted-foreground">Sẽ gỡ ảnh bìa khi lưu.</span>
            )}
            <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox" checked={pinned} onChange={e => setPinned(e.target.checked)}
                className="h-4 w-4 rounded border-input accent-[hsl(var(--primary))]"
              />
              <Pin className="h-3.5 w-3.5" /> Ghim lên đầu bản tin
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button onClick={onSave} disabled={busy}>
            {busy ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Đăng bài'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Trang chính ─────────────────────────────────────────────────────────────

export default function NewsPage() {
  const { hasRole } = useAuth()
  const isAdmin = hasRole('admin_luong', 'admin_he_thong')

  const [posts, setPosts] = useState<NewsPost[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState<NewsPost | null>(null)
  const [editor, setEditor] = useState<{ open: boolean; editing: NewsPost | null }>({ open: false, editing: null })

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      setPosts(await listNewsPosts())
    } catch (e) {
      setError(errorText(e, 'Không tải được bản tin.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const onDelete = async (p: NewsPost) => {
    if (!confirm(`Xoá bài viết "${p.title}"? Hành động được ghi vào Nhật ký.`)) return
    try {
      await deleteNewsPost(p.id)
      setPosts(prev => prev.filter(x => x.id !== p.id))
      if (reading?.id === p.id) setReading(null)
    } catch (e) {
      setError(errorText(e, 'Không xoá được bài viết.'))
    }
  }

  // ── Chế độ ĐỌC chi tiết ────────────────────────────────────────────────────
  if (reading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={() => setReading(null)}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Bản tin
          </Button>
          {isAdmin && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditor({ open: true, editing: reading })}>
                <Pencil className="mr-1.5 h-3.5 w-3.5" /> Sửa
              </Button>
              <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10" onClick={() => onDelete(reading)}>
                <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Xoá
              </Button>
            </div>
          )}
        </div>

        <article className="rounded-lg border bg-card p-6 md:p-8">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${CATEGORY_STYLE[reading.category].badge}`}>
              {NEWS_CATEGORY_LABEL[reading.category]}
            </span>
            {reading.is_pinned && (
              <Badge variant="warning"><Pin className="mr-1 h-3 w-3" /> Bài ghim</Badge>
            )}
          </div>
          <h1 className="text-2xl font-bold leading-tight md:text-3xl">{reading.title}</h1>
          <div className="mt-2 text-sm text-muted-foreground">
            {reading.created_by_name ?? '—'} · {fmtDate(reading.created_at)}
            {reading.updated_at !== reading.created_at && <> · cập nhật {fmtDate(reading.updated_at)}</>}
          </div>
          {reading.cover_path && (
            <CoverImage path={reading.cover_path} className="mt-4 max-h-96 w-full rounded-md border object-cover" />
          )}
          <div className="mt-5 whitespace-pre-wrap text-[15px] leading-relaxed">
            {reading.content}
          </div>
        </article>

        {editor.open && (
          <PostEditor
            editing={editor.editing}
            onClose={() => setEditor({ open: false, editing: null })}
            onSaved={() => {
              setEditor({ open: false, editing: null })
              setReading(null)
              void load()
            }}
          />
        )}
      </div>
    )
  }

  // ── Danh sách bài viết ─────────────────────────────────────────────────────
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Newspaper className="h-6 w-6 text-primary" /> Bản tin đơn vị
          </h1>
          <p className="text-sm text-muted-foreground">
            Tin tức, thông báo và bài viết chính thức của {ORG.name} — theo 3 khối Chính quyền · Đảng · Công đoàn. Bài ghim hiển thị đầu mỗi cột.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RotateCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </Button>
          {isAdmin && (
            <Button size="sm" onClick={() => setEditor({ open: true, editing: null })}>
              <Plus className="mr-1.5 h-4 w-4" /> Viết bài
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map(i => (
            <div key={i} className="rounded-lg border bg-card p-4 space-y-3">
              <Skeleton className="h-36 w-full rounded-md" />
              <Skeleton className="h-5 w-3/4" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-1/2" />
            </div>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-lg border bg-card py-16 text-center text-muted-foreground">
          <Newspaper className="mx-auto mb-3 h-10 w-10 opacity-30" />
          <p className="text-sm">Chưa có bài viết nào.</p>
          {isAdmin && (
            <Button size="sm" className="mt-3" onClick={() => setEditor({ open: true, editing: null })}>
              <Plus className="mr-1.5 h-4 w-4" /> Viết bài đầu tiên
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          {CATEGORIES.map(cat => {
            const catPosts = posts.filter(p => p.category === cat)
            const style = CATEGORY_STYLE[cat]
            return (
              <section key={cat} className="min-w-0">
                {/* Tiêu đề cột khối */}
                <div className="mb-3 flex items-center gap-2">
                  <span className={`h-5 w-1.5 rounded-full ${style.bar}`} />
                  <h2 className={`text-base font-bold uppercase tracking-wide ${style.text}`}>
                    {NEWS_CATEGORY_LABEL[cat]}
                  </h2>
                  <span className="text-xs text-muted-foreground">({catPosts.length} bài)</span>
                </div>

                {cat === 'dang' && (
                  <a href="/dangbo/" className="mb-3 block rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900 hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                    <b>Tin hoạt động Đảng bộ</b> được đăng tại <u>Cổng thông tin Đảng bộ V75</u> →
                  </a>
                )}
                {catPosts.length === 0 ? (
                  cat === 'dang' ? null : (
                  <div className="rounded-lg border border-dashed bg-card/50 py-8 text-center text-xs text-muted-foreground">
                    Chưa có bài viết.
                  </div>
                  )
                ) : (
                  <div className="space-y-3">
                    {catPosts.map(p => (
                      <article
                        key={p.id}
                        className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-card transition-shadow hover:shadow-md"
                        onClick={() => setReading(p)}
                      >
                        {p.cover_path && (
                          <CoverImage path={p.cover_path} className="h-32 w-full border-b object-cover" />
                        )}
                        <div className="flex flex-1 flex-col p-3.5">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold leading-snug group-hover:text-primary">
                              {p.is_pinned && <Pin className="mr-1 inline h-3.5 w-3.5 text-amber-500" />}
                              {p.title}
                            </h3>
                            {isAdmin && (
                              <div className="flex flex-shrink-0 gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                                <button
                                  onClick={(e) => { e.stopPropagation(); setEditor({ open: true, editing: p }) }}
                                  className="text-muted-foreground hover:text-foreground" title="Sửa bài"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={(e) => { e.stopPropagation(); void onDelete(p) }}
                                  className="text-muted-foreground hover:text-destructive" title="Xoá bài"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                          <p className="mt-1 flex-1 text-xs text-muted-foreground">{excerpt(p.content, 140)}</p>
                          <div className="mt-2.5 text-[11px] text-muted-foreground">
                            {p.created_by_name ?? '—'} · {fmtDate(p.created_at)}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      {editor.open && (
        <PostEditor
          editing={editor.editing}
          onClose={() => setEditor({ open: false, editing: null })}
          onSaved={() => { setEditor({ open: false, editing: null }); void load() }}
        />
      )}
    </div>
  )
}
