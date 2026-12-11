import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, EyeOff, PencilLine, Plus, Star, Trash2, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/contexts/AuthContext'
import { cn, errorText } from '@/lib/utils'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { Modal } from '@dangbo/components/Modal'
import { SecretWarning } from '@dangbo/components/SecretWarning'
import { useParty } from '@dangbo/lib/PartyContext'
import { PUBLIC_CATEGORIES, categoryBySlug } from '@dangbo/lib/site'
import {
  COVER_ACCEPT, PUBLIC_STATUS_LABEL, coverUrl, deletePublicPost, fmtDateVN, listStaffPosts, moderatePost, savePublicPost,
  validateCover, validatePublicPost,
  type PublicCategorySlug, type PublicPostInput, type PublicStatus, type StaffPost,
} from '@dangbo/lib/publicPosts'

type Tab = 'pending' | 'published' | 'mine'

/** Soạn & duyệt tin cho Cổng công khai. Cấp ủy soạn → Đảng ủy duyệt đăng. */
export default function PublicPostsPage() {
  const party = useParty()
  const { session } = useAuth()
  const uid = session?.user.id
  const canWrite = party.isDangUy || party.managedBranchIds.length > 0
  const [posts, setPosts] = useState<StaffPost[]>([])
  const [tab, setTab] = useState<Tab>('mine')
  // Quyền nạp xong mới biết tab mặc định (Đảng ủy/admin: Chờ duyệt; cấp ủy: Tin của tôi)
  useEffect(() => {
    if (!party.loading) setTab(party.isDangUy || party.isAdmin ? 'pending' : 'mine')
  }, [party.loading, party.isDangUy, party.isAdmin])
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<StaffPost | null | 'new'>(null)
  const [returning, setReturning] = useState<StaffPost | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try { setPosts(await listStaffPosts()) } catch (e) { setError(errorText(e, 'Không tải được danh sách tin.')) }
  }, [])
  useEffect(() => { void load() }, [load])

  const act = async (fn: () => Promise<void>) => {
    setError(null)
    try { await fn(); await load() } catch (e) { setError(errorText(e, 'Thao tác không thành công.')) }
  }

  const shown = posts.filter((p) =>
    tab === 'pending' ? p.status === 'pending'
      : tab === 'published' ? p.status === 'published' || p.status === 'hidden'
        : p.author_id === uid)
  const pendingCount = posts.filter((p) => p.status === 'pending').length

  return (
    <InternalLayout>
      <div className="flex flex-wrap items-end gap-3 border-b-2 border-party-gold pb-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-party-red">Tin Cổng công khai</h1>
          <p className="text-sm text-muted-foreground">Cấp ủy chi bộ soạn tin và gửi duyệt. Đảng ủy V75 duyệt đăng lên <Link to="/" className="text-party-red underline">Cổng công khai</Link>.</p>
        </div>
        {canWrite && <Button onClick={() => setEditing('new')}><Plus className="mr-1 h-4 w-4" /> Soạn tin mới</Button>}
      </div>

      <div className="mt-4 flex gap-1 border-b" role="tablist">
        {([
          ...(party.isDangUy || party.isAdmin ? [['pending', `Chờ duyệt (${pendingCount})`], ['published', 'Đã đăng / đã gỡ']] : []),
          ...(canWrite ? [['mine', 'Tin của tôi']] : []),
        ] as [Tab, string][]).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
            className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium',
              tab === v ? 'border-party-red text-party-red' : 'border-transparent text-muted-foreground hover:text-foreground')}>{l}</button>
        ))}
      </div>
      {error && <p className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}

      <ul className="mt-4 space-y-3">
        {shown.length === 0 && <li className="rounded-xl border bg-white p-8 text-center text-sm text-muted-foreground">Không có tin nào.</li>}
        {shown.map((p) => {
          const mine = p.author_id === uid
          const editable = party.isDangUy || (mine && ['draft', 'pending', 'rejected'].includes(p.status))
          return (
            <li key={p.id} className="flex gap-3 rounded-xl border bg-white p-3 shadow-sm">
              {p.cover_path && <img src={coverUrl(p.cover_path) ?? ''} alt="" className="hidden h-20 w-32 shrink-0 rounded object-cover sm:block" />}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold uppercase text-party-gold">{categoryBySlug(p.category)?.title}</span>
                  <span className={cn('rounded border px-2 py-0.5 font-medium',
                    p.status === 'published' ? 'border-green-300 bg-green-50 text-green-800'
                      : p.status === 'pending' ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : p.status === 'rejected' ? 'border-red-300 bg-red-50 text-red-800' : 'border-slate-300 bg-slate-50')}>
                    {PUBLIC_STATUS_LABEL[p.status]}
                  </span>
                  {p.is_featured && <span className="inline-flex items-center gap-0.5 font-semibold text-party-gold"><Star className="h-3 w-3 fill-current" /> Nổi bật</span>}
                  <span className="text-muted-foreground">{p.author_name ?? '—'} · {fmtDateVN(p.published_at ?? p.updated_at)}</span>
                </div>
                <p className="mt-1 font-semibold leading-snug">
                  {p.status === 'published' ? <Link to={`/tin/${p.id}`} className="hover:text-party-red hover:underline">{p.title}</Link> : p.title}
                </p>
                {p.status === 'rejected' && p.review_note && <p className="mt-1 text-sm text-red-800">Lý do trả lại: {p.review_note}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {editable && <Button size="sm" variant="outline" onClick={() => setEditing(p)}><PencilLine className="mr-1 h-4 w-4" /> Sửa</Button>}
                  {party.isDangUy && p.status === 'pending' && (
                    <>
                      <Button size="sm" className="bg-green-700 text-white hover:bg-green-800" onClick={() => act(() => moderatePost(p.id, { status: 'published', review_note: null }))}>
                        <CheckCircle2 className="mr-1 h-4 w-4" /> Duyệt đăng
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setReturning(p)}><Undo2 className="mr-1 h-4 w-4" /> Trả lại</Button>
                    </>
                  )}
                  {party.isDangUy && p.status === 'published' && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => act(() => moderatePost(p.id, { is_featured: !p.is_featured }))}>
                        <Star className="mr-1 h-4 w-4" /> {p.is_featured ? 'Bỏ nổi bật' : 'Đặt nổi bật'}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => window.confirm('Gỡ tin khỏi Cổng công khai?') && act(() => moderatePost(p.id, { status: 'hidden', is_featured: false }))}>
                        <EyeOff className="mr-1 h-4 w-4" /> Gỡ xuống
                      </Button>
                    </>
                  )}
                  {party.isDangUy && p.status === 'hidden' && (
                    <Button size="sm" variant="outline" onClick={() => act(() => moderatePost(p.id, { status: 'published' }))}>Đăng lại</Button>
                  )}
                  {(party.isDangUy || (mine && ['draft', 'pending', 'rejected'].includes(p.status))) && (
                    <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50"
                      onClick={() => window.confirm(`Xoá tin "${p.title}"?`) && act(() => deletePublicPost(p.id))}>
                      <Trash2 className="mr-1 h-4 w-4" /> Xoá
                    </Button>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>

      {editing && canWrite && (
        <PostEditor post={editing === 'new' ? null : editing} isDangUy={party.isDangUy} onClose={() => setEditing(null)} onSaved={() => void load()} />
      )}
      <ReturnDialog post={returning} onClose={() => setReturning(null)} onDone={() => void load()} />
    </InternalLayout>
  )
}

function ReturnDialog({ post, onClose, onDone }: { post: StaffPost | null; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setNote(''); setError(null) }, [post])
  return (
    <Modal open={Boolean(post)} onClose={onClose} title="Trả lại tin cho người soạn"
      footer={<><Button variant="outline" onClick={onClose}>Huỷ</Button>
        <Button onClick={async () => {
          if (!post) return
          if (!note.trim()) { setError('Ghi rõ lý do / nội dung cần sửa.'); return }
          try { await moderatePost(post.id, { status: 'rejected', review_note: note.trim() }); onDone(); onClose() }
          catch (e) { setError(errorText(e, 'Không trả lại được.')) }
        }}>Trả lại</Button></>}>
      <Label htmlFor="ret-note">Lý do / nội dung cần sửa</Label>
      <Textarea id="ret-note" rows={4} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1" />
      {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
    </Modal>
  )
}

function PostEditor({ post, isDangUy, onClose, onSaved }: { post: StaffPost | null; isDangUy: boolean; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<PublicPostInput>({
    category: post?.category ?? 'tin-hoat-dong', title: post?.title ?? '', summary: post?.summary ?? '', content: post?.content ?? '',
  })
  const [cover, setCover] = useState<File | null>(null)
  const [ack, setAck] = useState(Boolean(post))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof PublicPostInput>(k: K, v: PublicPostInput[K]) => setF((x) => ({ ...x, [k]: v }))

  const save = async (status: PublicStatus) => {
    const err = (cover && validateCover(cover)) || validatePublicPost(f, ack)
    if (err) { setError(err); return }
    setSaving(true); setError(null)
    try { await savePublicPost(post?.id ?? null, f, status, cover, post?.cover_path ?? null); onSaved(); onClose() }
    catch (e) { setError(errorText(e, 'Không lưu được tin.')) } finally { setSaving(false) }
  }
  const keepStatus: PublicStatus | null = post && isDangUy && (post.status === 'published' || post.status === 'hidden') ? post.status : null

  return (
    <Modal open onClose={onClose} size="xl" title={post ? 'Sửa tin' : 'Soạn tin mới cho Cổng công khai'}
      footer={<>
        <Button variant="outline" onClick={onClose} disabled={saving}>Huỷ</Button>
        {keepStatus ? <Button onClick={() => save(keepStatus)} disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</Button> : (
          <>
            <Button variant="secondary" onClick={() => save('draft')} disabled={saving}>Lưu nháp</Button>
            {isDangUy
              ? <Button onClick={() => save('published')} disabled={saving}>{saving ? 'Đang lưu…' : 'Đăng ngay'}</Button>
              : <Button onClick={() => save('pending')} disabled={saving}>{saving ? 'Đang gửi…' : 'Gửi Đảng ủy duyệt'}</Button>}
          </>
        )}
      </>}>
      <div className="space-y-3">
        <SecretWarning />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="p-title">Tiêu đề *</Label>
            <Input id="p-title" maxLength={300} value={f.title} onChange={(e) => set('title', e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="p-cat">Chuyên mục</Label>
            <Select id="p-cat" value={f.category} onChange={(e) => set('category', e.target.value as PublicCategorySlug)}>
              {PUBLIC_CATEGORIES.map((c) => <option key={c.slug} value={c.slug}>{c.title}</option>)}
            </Select></div>
        </div>
        <div className="space-y-1"><Label htmlFor="p-sum">Tóm tắt (sapo)</Label>
          <Textarea id="p-sum" rows={2} maxLength={1000} value={f.summary} onChange={(e) => set('summary', e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="p-content">Nội dung *</Label>
          <Textarea id="p-content" rows={12} maxLength={50000} value={f.content} onChange={(e) => set('content', e.target.value)}
            placeholder="Văn bản thuần. Xuống dòng để tách đoạn." /></div>
        <div className="space-y-1">
          <Label htmlFor="p-cover">Ảnh bìa (JPG, PNG, WEBP · tối đa 5 MB){post?.cover_path ? ' — đang có ảnh, chọn file mới để thay' : ''}</Label>
          <Input id="p-cover" type="file" accept={COVER_ACCEPT} onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
          <p className="text-xs text-muted-foreground">Ảnh bìa đăng công khai ai cũng xem được — không dùng ảnh có thông tin nội bộ.</p>
        </div>
        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-red-700" checked={ack} onChange={(e) => setAck(e.target.checked)} />
          <span>Tôi xác nhận nội dung và ảnh <b>không</b> thuộc danh mục Bí mật Nhà nước và được phép công bố công khai.</span>
        </label>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
