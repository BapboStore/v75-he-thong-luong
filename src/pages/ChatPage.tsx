/**
 * /chat — Trao đổi nội bộ + Ghi chú ghim (Module 6 GĐ1 — v0.20, migration 019).
 *
 * 3 vùng: danh sách kênh · luồng tin nhắn (Supabase Realtime) · ghim của kênh.
 * - Kênh: "Toàn đơn vị" + kênh phòng ban (RLS quyết định ai thấy kênh nào).
 * - Tin mới đẩy realtime; có polling 30s dự phòng khi mất kết nối.
 * - Gỡ tin: của mình ≤15 phút hoặc admin (RPC kiểm tra server-side).
 * - Ghim: truong_phong (phòng mình) + admin; hiện cột phải, ưu tiên cao lên đầu.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Hash, Megaphone, Pin, PinOff, Plus, RotateCw, Send, Trash2, X,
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
import { supabase } from '@/lib/supabase'
import {
  createPinnedNote, deleteChatMessage, deletePinnedNote, fetchUnreadCounts,
  listChatChannels, listChatMessages, listPinnedNotes, markChannelRead,
  sendChatMessage, updatePinnedNote, type PinnedNoteInput,
} from '@/lib/api'
import {
  NOTE_CATEGORY_LABEL,
  type ChatChannel, type ChatMessage, type NoteCategory, type PinnedNote,
} from '@/lib/types'

const POLL_MS = 30_000
const DELETE_WINDOW_MS = 15 * 60_000

function fmtMsgTime(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const hm = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  return sameDay ? hm : `${d.toLocaleDateString('vi-VN')} ${hm}`
}

/** Chữ cái đầu của tên (avatar). */
function initials(name: string | null): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  const last = parts[parts.length - 1]?.[0] ?? ''
  const first = parts.length > 1 ? parts[0][0] : ''
  return (first + last).toUpperCase() || '?'
}

const CATEGORY_BADGE: Record<NoteCategory, 'info' | 'warning' | 'success'> = {
  thong_bao: 'info',
  viec_can_lam: 'warning',
  lich: 'success',
}

// ─── Dialog tạo/sửa ghi chú ghim ─────────────────────────────────────────────

interface NoteDialogProps {
  channel: ChatChannel
  editing: PinnedNote | null
  canPinAll: boolean
  onClose: () => void
  onSaved: () => void
}

function NoteDialog({ channel, editing, canPinAll, onClose, onSaved }: NoteDialogProps) {
  const isGeneral = channel.type === 'general'
  const [title, setTitle] = useState(editing?.title ?? '')
  const [content, setContent] = useState(editing?.content ?? '')
  const [category, setCategory] = useState<NoteCategory>(editing?.category ?? 'thong_bao')
  const [until, setUntil] = useState(editing?.effective_until ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSave = async () => {
    if (!title.trim() || !content.trim()) { setError('Cần nhập tiêu đề và nội dung.'); return }
    setBusy(true); setError(null)
    try {
      const input: PinnedNoteInput = {
        scope: isGeneral ? 'all' : 'department',
        department_id: isGeneral ? null : channel.department_id,
        title: title.trim(),
        content: content.trim(),
        category,
        effective_until: until || null,
      }
      if (editing) await updatePinnedNote(editing.id, input)
      else await createPinnedNote(input)
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được ghi chú.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Pin className="h-5 w-5 text-primary" /> {editing ? 'Sửa ghi chú ghim' : 'Ghim ghi chú mới'}
          </DialogTitle>
          <DialogDescription>
            {isGeneral
              ? canPinAll ? 'Ghim toàn đơn vị — mọi thành viên đều thấy.' : 'Chỉ quản trị được ghim toàn đơn vị.'
              : <>Ghim cho kênh <strong>{channel.name}</strong> — thành viên phòng này thấy.</>}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {error && (
            <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="note_title">Tiêu đề</Label>
            <Input id="note_title" value={title} onChange={e => setTitle(e.target.value)} maxLength={200} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="note_content">Nội dung</Label>
            <Textarea id="note_content" rows={4} value={content} onChange={e => setContent(e.target.value)} maxLength={4000} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="note_cat">Phân loại</Label>
              <Select id="note_cat" value={category} onChange={e => setCategory(e.target.value as NoteCategory)}>
                {(Object.keys(NOTE_CATEGORY_LABEL) as NoteCategory[]).map(c => (
                  <option key={c} value={c}>{NOTE_CATEGORY_LABEL[c]}</option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="note_until">Hiển thị đến (tuỳ chọn)</Label>
              <Input id="note_until" type="date" value={until} onChange={e => setUntil(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button onClick={onSave} disabled={busy || (isGeneral && !canPinAll)}>
            {busy ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Ghim'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Trang chính ─────────────────────────────────────────────────────────────

export default function ChatPage() {
  const { profile, hasRole } = useAuth()
  const userId = profile?.user.id ?? ''
  const isAdmin = hasRole('admin_luong', 'admin_he_thong')
  const isTP = profile?.user.role === 'truong_phong'
  const myDept = profile?.user.department_id ?? null

  const [channels, setChannels] = useState<ChatChannel[]>([])
  const [activeId, setActiveId] = useState<string>('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [notes, setNotes] = useState<PinnedNote[]>([])
  const [unread, setUnread] = useState<Map<string, number>>(new Map())

  const [loading, setLoading] = useState(true)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [showPinsMobile, setShowPinsMobile] = useState(false)
  const [noteDialog, setNoteDialog] = useState<{ open: boolean; editing: PinnedNote | null }>({ open: false, editing: null })

  const listRef = useRef<HTMLDivElement>(null)
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId

  const active = useMemo(() => channels.find(c => c.id === activeId) ?? null, [channels, activeId])

  // Ghim hiển thị cho kênh đang mở: toàn đơn vị luôn hiện; ghim phòng chỉ ở kênh phòng đó.
  const activeNotes = useMemo(() => {
    if (!active) return []
    const today = new Date().toISOString().slice(0, 10)
    return notes
      .filter(n => !n.effective_until || n.effective_until >= today)
      .filter(n => n.scope === 'all' || (active.type === 'department' && n.department_id === active.department_id))
  }, [notes, active])

  const canPinHere = useMemo(() => {
    if (!active) return false
    if (isAdmin) return true
    if (isTP && active.type === 'department' && active.department_id === myDept) return true
    return false
  }, [active, isAdmin, isTP, myDept])

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      const el = listRef.current
      if (el) el.scrollTop = el.scrollHeight
    })
  }, [])

  // ── Nạp ban đầu: kênh + ghim + unread ──────────────────────────────────────
  useEffect(() => {
    (async () => {
      setLoading(true); setError(null)
      try {
        const [chs, ns, un] = await Promise.all([
          listChatChannels(), listPinnedNotes(), fetchUnreadCounts(),
        ])
        setChannels(chs)
        setNotes(ns)
        setUnread(un)
        if (chs.length > 0) setActiveId(prev => prev || chs[0].id)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được dữ liệu trao đổi.')
      } finally {
        setLoading(false)
      }
    })()
  }, [])

  // ── Đổi kênh: nạp tin nhắn + đánh dấu đã đọc ───────────────────────────────
  const loadMessages = useCallback(async (channelId: string) => {
    setLoadingMsgs(true)
    try {
      const { messages: msgs, hasMore: more } = await listChatMessages(channelId)
      if (activeIdRef.current !== channelId) return
      setMessages(msgs)
      setHasMore(more)
      scrollToBottom()
      if (userId) {
        void markChannelRead(userId, channelId).then(() =>
          setUnread(prev => { const m = new Map(prev); m.delete(channelId); return m }))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được tin nhắn.')
    } finally {
      setLoadingMsgs(false)
    }
  }, [userId, scrollToBottom])

  useEffect(() => {
    if (activeId) void loadMessages(activeId)
  }, [activeId, loadMessages])

  // ── Realtime: tin mới / tin bị gỡ trong kênh đang mở ───────────────────────
  useEffect(() => {
    if (!activeId) return
    const ch = supabase
      .channel(`chat-${activeId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `channel_id=eq.${activeId}` },
        (payload) => {
          const msg = payload.new as ChatMessage
          setMessages(prev => prev.some(m => m.id === msg.id) ? prev : [...prev, msg])
          scrollToBottom()
          if (userId && msg.sender_id !== userId) void markChannelRead(userId, activeId)
        })
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `channel_id=eq.${activeId}` },
        (payload) => {
          const msg = payload.new as ChatMessage
          setMessages(prev => prev.map(m => m.id === msg.id ? msg : m))
        })
      .subscribe()
    return () => { void supabase.removeChannel(ch) }
  }, [activeId, userId, scrollToBottom])

  // ── Polling dự phòng 30s: đồng bộ tin kênh đang mở + badge kênh khác ──────
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return
      const id = activeIdRef.current
      if (id) {
        void listChatMessages(id).then(({ messages: msgs }) => {
          if (activeIdRef.current !== id) return
          setMessages(prev => {
            // hợp nhất theo id — giữ các tin cũ đã tải thêm phía trước
            const known = new Set(msgs.map(m => m.id))
            const older = prev.filter(m => !known.has(m.id) && (msgs.length === 0 || m.created_at < msgs[0].created_at))
            return [...older, ...msgs]
          })
        }).catch(() => {})
      }
      void fetchUnreadCounts().then(un => {
        un.delete(activeIdRef.current)
        setUnread(un)
      }).catch(() => {})
    }, POLL_MS)
    return () => clearInterval(t)
  }, [])

  // ── Hành động ──────────────────────────────────────────────────────────────
  const onSend = async () => {
    const content = draft.trim()
    if (!content || !activeId || sending) return
    setSending(true); setError(null)
    try {
      const msg = await sendChatMessage(activeId, content)
      setDraft('')
      setMessages(prev => prev.some(m => m.id === msg.id) ? prev : [...prev, msg])
      scrollToBottom()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không gửi được tin nhắn.')
    } finally {
      setSending(false)
    }
  }

  const onDeleteMsg = async (id: string) => {
    if (!confirm('Gỡ tin nhắn này?')) return
    try {
      await deleteChatMessage(id)
      setMessages(prev => prev.map(m => m.id === id ? { ...m, deleted_at: new Date().toISOString() } : m))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không gỡ được tin nhắn.')
    }
  }

  const onLoadOlder = async () => {
    if (!activeId || messages.length === 0) return
    try {
      const { messages: older, hasMore: more } = await listChatMessages(activeId, messages[0].created_at)
      setMessages(prev => [...older, ...prev])
      setHasMore(more)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được tin cũ hơn.')
    }
  }

  const refreshNotes = async () => {
    try { setNotes(await listPinnedNotes()) } catch { /* giữ danh sách cũ */ }
  }

  const onDeleteNote = async (n: PinnedNote) => {
    if (!confirm(`Gỡ ghi chú "${n.title}"?`)) return
    try {
      await deletePinnedNote(n.id)
      setNotes(prev => prev.filter(x => x.id !== n.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không gỡ được ghi chú.')
    }
  }

  const canDeleteMsg = (m: ChatMessage): boolean => {
    if (m.deleted_at) return false
    if (isAdmin) return true
    return m.sender_id === userId && Date.now() - new Date(m.created_at).getTime() < DELETE_WINDOW_MS
  }

  // ── Render ────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-bold">Trao đổi</h1>
        <div className="grid gap-4 lg:grid-cols-[220px_1fr_260px]">
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-64 rounded-lg" />)}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col" style={{ height: 'calc(100vh - 7.5rem)' }}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Trao đổi</h1>
        <Button
          variant="outline" size="sm" className="lg:hidden"
          onClick={() => setShowPinsMobile(v => !v)}
        >
          <Pin className="mr-1 h-4 w-4" /> Ghim ({activeNotes.length})
        </Button>
      </div>

      {error && (
        <Alert variant="destructive" className="mb-3">
          <AlertTitle className="flex items-center justify-between">
            Lỗi
            <button onClick={() => setError(null)} aria-label="Đóng"><X className="h-4 w-4" /></button>
          </AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid flex-1 min-h-0 gap-3 lg:grid-cols-[220px_1fr_280px]">
        {/* ── Kênh ── */}
        <div className="rounded-lg border bg-card p-2 overflow-x-auto lg:overflow-y-auto">
          <div className="hidden lg:block px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Kênh</div>
          <div className="flex gap-1 lg:flex-col">
            {channels.map(c => {
              const n = unread.get(c.id) ?? 0
              return (
                <button
                  key={c.id}
                  onClick={() => setActiveId(c.id)}
                  className={`flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap lg:whitespace-normal text-left transition-colors ${
                    c.id === activeId
                      ? 'bg-primary/10 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                  }`}
                >
                  <Hash className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{c.name}</span>
                  {n > 0 && (
                    <span className="ml-auto rounded-full bg-destructive px-1.5 text-[11px] font-bold text-destructive-foreground">
                      {n > 99 ? '99+' : n}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* ── Luồng tin nhắn ── */}
        <div className="flex min-h-0 flex-col rounded-lg border bg-card">
          <div className="flex items-center gap-2 border-b px-4 py-2.5">
            <Hash className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-semibold">{active?.name ?? '—'}</span>
            {active?.type === 'general' && (
              <span className="text-xs text-muted-foreground">· mọi thành viên</span>
            )}
            <Button variant="ghost" size="sm" className="ml-auto h-7 px-2" onClick={() => activeId && loadMessages(activeId)} disabled={loadingMsgs}>
              <RotateCw className={`h-3.5 w-3.5 ${loadingMsgs ? 'animate-spin' : ''}`} />
            </Button>
          </div>

          <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3">
            {hasMore && (
              <div className="mb-3 text-center">
                <Button variant="outline" size="sm" onClick={onLoadOlder}>Tải tin cũ hơn</Button>
              </div>
            )}
            {loadingMsgs && messages.length === 0 ? (
              <div className="space-y-3">
                {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-3/4" />)}
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Chưa có tin nhắn nào — hãy là người mở lời đầu tiên!
              </div>
            ) : (
              messages.map((m, i) => {
                const mine = m.sender_id === userId
                const showHeader = i === 0 || messages[i - 1].sender_id !== m.sender_id
                return (
                  <div key={m.id} className={`group flex gap-2.5 ${showHeader ? 'mt-3' : 'mt-0.5'}`}>
                    <div className="w-8 flex-shrink-0">
                      {showHeader && (
                        <div className={`flex h-8 w-8 items-center justify-center rounded-full text-[11px] font-bold ${
                          mine ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground'
                        }`}>
                          {initials(m.sender_name)}
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      {showHeader && (
                        <div className="text-[13px] font-semibold">
                          {mine ? 'Bạn' : (m.sender_name ?? m.sender_cccd ?? '—')}
                          <span className="ml-2 text-[11px] font-normal text-muted-foreground">{fmtMsgTime(m.created_at)}</span>
                        </div>
                      )}
                      {m.deleted_at ? (
                        <div className="text-sm italic text-muted-foreground">Tin nhắn đã được gỡ.</div>
                      ) : (
                        <div className="flex items-start gap-2">
                          <div className="whitespace-pre-wrap break-words text-sm">{m.content}</div>
                          {canDeleteMsg(m) && (
                            <button
                              onClick={() => onDeleteMsg(m.id)}
                              className="invisible mt-0.5 flex-shrink-0 text-muted-foreground hover:text-destructive group-hover:visible"
                              title={isAdmin && m.sender_id !== userId ? 'Gỡ tin (quản trị)' : 'Gỡ tin của bạn (trong 15 phút)'}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          <div className="border-t p-3">
            <div className="flex items-end gap-2">
              <Textarea
                value={draft}
                onChange={e => setDraft(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void onSend() }
                }}
                placeholder={active ? `Nhắn tin tới ${active.name}… (Enter gửi, Shift+Enter xuống dòng)` : 'Chọn kênh…'}
                rows={2}
                maxLength={4000}
                className="min-h-0 resize-none"
                disabled={!active || sending}
              />
              <Button onClick={onSend} disabled={!draft.trim() || sending} className="flex-shrink-0">
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>

        {/* ── Ghim ── */}
        <div className={`rounded-lg border bg-card p-3 overflow-y-auto ${showPinsMobile ? '' : 'hidden lg:block'}`}>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Pin className="h-3.5 w-3.5" /> Ghim của kênh
            </div>
            {canPinHere && (
              <Button size="sm" variant="outline" className="h-7 px-2" onClick={() => setNoteDialog({ open: true, editing: null })}>
                <Plus className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>

          {activeNotes.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              <Megaphone className="mx-auto mb-2 h-6 w-6 opacity-40" />
              Chưa có ghi chú nào được ghim.
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeNotes.map(n => (
                <div key={n.id} className="rounded-md border border-l-4 border-l-amber-500 bg-background p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <Badge variant={CATEGORY_BADGE[n.category]} className="text-[10px]">
                      {NOTE_CATEGORY_LABEL[n.category]}
                    </Badge>
                    {(isAdmin || (isTP && n.scope === 'department' && n.department_id === myDept)) && (
                      <div className="flex gap-1">
                        <button onClick={() => setNoteDialog({ open: true, editing: n })}
                          className="text-muted-foreground hover:text-foreground" title="Sửa ghi chú">
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button onClick={() => onDeleteNote(n)}
                          className="text-muted-foreground hover:text-destructive" title="Gỡ ghim">
                          <PinOff className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="mt-1 text-sm font-semibold leading-snug">{n.title}</div>
                  <div className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground">{n.content}</div>
                  <div className="mt-1.5 text-[11px] text-muted-foreground">
                    {n.created_by_name ?? '—'} · {new Date(n.created_at).toLocaleDateString('vi-VN')}
                    {n.effective_until && <> · đến {new Date(n.effective_until).toLocaleDateString('vi-VN')}</>}
                    {n.scope === 'all' && <> · toàn đơn vị</>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {noteDialog.open && active && (
        <NoteDialog
          channel={active}
          editing={noteDialog.editing}
          canPinAll={isAdmin}
          onClose={() => setNoteDialog({ open: false, editing: null })}
          onSaved={() => { setNoteDialog({ open: false, editing: null }); void refreshNotes() }}
        />
      )}
    </div>
  )
}
