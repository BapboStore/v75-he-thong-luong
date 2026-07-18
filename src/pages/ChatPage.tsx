/**
 * /chat — Trao đổi nội bộ + Ghi chú ghim (Module 6 — v0.21).
 *
 * GĐ1 (migration 019): kênh chung + kênh phòng ban, tin nhắn realtime,
 *   ghim phân loại, badge chưa đọc, gỡ tin ≤15′/admin.
 * GĐ2 (migration 020): trả lời trích dẫn, reaction 👍❤️✅😄, sửa tin ≤15′,
 *   tìm kiếm trong kênh, đính kèm ảnh/file 5MB (bucket riêng tư, signed URL),
 *   ghim "yêu cầu xác nhận đã đọc" + danh sách ai đã xác nhận.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check, CornerUpLeft, Download, FileText, Hash, ImageIcon, Megaphone,
  MessageCircle, Paperclip, Pencil, Pin, PinOff, Plus, RotateCw, Search,
  Send, Trash2, UserPlus, X,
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
  ackNote, addReaction, createPinnedNote, deleteChatMessage, deletePinnedNote,
  editChatMessage, fetchChatDirectory, fetchUnreadCounts, getAttachmentUrl,
  listChatChannels, listChatMessages, listChatReactions, listNoteAcks,
  listPinnedNotes, markChannelRead, notifyPush, openDm, removeReaction,
  searchChatMessages, sendChatMessage, sendChatMessageWithAttachment,
  updatePinnedNote, uploadChatAttachment, ATTACHMENT_MAX_BYTES,
  type PinnedNoteInput,
} from '@/lib/api'
import {
  NOTE_CATEGORY_LABEL, REACTION_EMOJIS,
  type ChatChannel, type ChatMessage, type ChatReaction, type DirectoryEntry,
  type NoteAck, type NoteCategory, type PinnedNote, type ReactionEmoji,
} from '@/lib/types'

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const POLL_MS = 30_000
const DELETE_WINDOW_MS = 15 * 60_000

function fmtMsgTime(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const sameDay = d.toDateString() === today.toDateString()
  const hm = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
  return sameDay ? hm : `${d.toLocaleDateString('vi-VN')} ${hm}`
}

function initials(name: string | null): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  const last = parts[parts.length - 1]?.[0] ?? ''
  const first = parts.length > 1 ? parts[0][0] : ''
  return (first + last).toUpperCase() || '?'
}

function fmtSize(bytes: number | null): string {
  const b = bytes ?? 0
  if (b >= 1024 * 1024) return (b / 1024 / 1024).toFixed(1) + ' MB'
  if (b >= 1024) return Math.round(b / 1024) + ' KB'
  return b + ' B'
}

const CATEGORY_BADGE: Record<NoteCategory, 'info' | 'warning' | 'success'> = {
  thong_bao: 'info',
  viec_can_lam: 'warning',
  lich: 'success',
}

// ─── Đính kèm trong tin nhắn (signed URL lazy) ───────────────────────────────

function AttachmentView({ m }: { m: ChatMessage }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const isImage = (m.attachment_type ?? '').startsWith('image/')

  useEffect(() => {
    let alive = true
    if (!m.attachment_path) return
    getAttachmentUrl(m.attachment_path)
      .then(u => { if (alive) setUrl(u) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [m.attachment_path])

  if (!m.attachment_path) return null
  if (failed) return <div className="mt-1 text-xs text-muted-foreground">Không tải được file đính kèm.</div>

  if (isImage) {
    return url ? (
      <a href={url} target="_blank" rel="noreferrer" className="mt-1 block">
        <img src={url} alt={m.attachment_name ?? 'ảnh'} className="max-h-56 max-w-full rounded-md border object-contain" />
      </a>
    ) : (
      <Skeleton className="mt-1 h-32 w-48 rounded-md" />
    )
  }
  return (
    <a
      href={url ?? '#'}
      target="_blank" rel="noreferrer"
      className={`mt-1 inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm hover:bg-accent ${url ? '' : 'pointer-events-none opacity-60'}`}
    >
      <FileText className="h-4 w-4 text-primary" />
      <span className="max-w-[220px] truncate">{m.attachment_name ?? 'file'}</span>
      <span className="text-xs text-muted-foreground">{fmtSize(m.attachment_size)}</span>
      <Download className="h-3.5 w-3.5 text-muted-foreground" />
    </a>
  )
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
  const [requireAck, setRequireAck] = useState(editing?.require_ack ?? false)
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
        require_ack: requireAck,
      }
      if (editing) {
        await updatePinnedNote(editing.id, input)
      } else {
        const created = await createPinnedNote(input)
        notifyPush('pin', created.id) // báo thành viên có ghim mới
      }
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
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={requireAck}
              onChange={e => setRequireAck(e.target.checked)}
              className="h-4 w-4 rounded border-input accent-[hsl(var(--primary))]"
            />
            Yêu cầu thành viên bấm "Xác nhận đã đọc" (bạn sẽ thấy danh sách ai đã xác nhận)
          </label>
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
  const [reactions, setReactions] = useState<ChatReaction[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [notes, setNotes] = useState<PinnedNote[]>([])
  const [acks, setAcks] = useState<NoteAck[]>([])
  const [unread, setUnread] = useState<Map<string, number>>(new Map())

  const [loading, setLoading] = useState(true)
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null)
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState<ChatMessage[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [showPinsMobile, setShowPinsMobile] = useState(false)
  const [noteDialog, setNoteDialog] = useState<{ open: boolean; editing: PinnedNote | null }>({ open: false, editing: null })
  const [ackListNote, setAckListNote] = useState<PinnedNote | null>(null)
  // GĐ3 — danh bạ, DM, @mention
  const [directory, setDirectory] = useState<DirectoryEntry[]>([])
  const [showDmPicker, setShowDmPicker] = useState(false)
  const [dmSearch, setDmSearch] = useState('')
  const [pendingMentions, setPendingMentions] = useState<Map<string, string>>(new Map())

  const listRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId

  const active = useMemo(() => channels.find(c => c.id === activeId) ?? null, [channels, activeId])

  const dirById = useMemo(() => new Map(directory.map(d => [d.user_id, d])), [directory])

  /** Tên hiển thị của kênh — DM lấy tên đối phương từ danh bạ. */
  const channelLabel = useCallback((c: ChatChannel): string => {
    if (c.type !== 'dm') return c.name
    const partner = c.dm_user_a === userId ? c.dm_user_b : c.dm_user_a
    return dirById.get(partner ?? '')?.display_name ?? 'Nhắn riêng'
  }, [dirById, userId])

  /** Phát hiện đang gõ @mention ở cuối ô soạn (fragment sau '@', không chứa khoảng trắng). */
  const mentionFragment = useMemo(() => {
    const m = draft.match(/@([^\s@]*)$/)
    return m ? m[1] : null
  }, [draft])

  const mentionCandidates = useMemo(() => {
    if (mentionFragment === null) return []
    const q = mentionFragment.toLowerCase()
    return directory
      .filter(d => q === '' || d.display_name.toLowerCase().includes(q))
      .slice(0, 6)
  }, [mentionFragment, directory])

  const msgById = useMemo(() => {
    const m = new Map<string, ChatMessage>()
    for (const x of messages) m.set(x.id, x)
    return m
  }, [messages])

  const reactionsByMsg = useMemo(() => {
    const m = new Map<string, ChatReaction[]>()
    for (const r of reactions) {
      const arr = m.get(r.message_id) ?? []
      arr.push(r)
      m.set(r.message_id, arr)
    }
    return m
  }, [reactions])

  const acksByNote = useMemo(() => {
    const m = new Map<string, NoteAck[]>()
    for (const a of acks) {
      const arr = m.get(a.note_id) ?? []
      arr.push(a)
      m.set(a.note_id, arr)
    }
    return m
  }, [acks])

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

  // ── Nạp ban đầu ────────────────────────────────────────────────────────────
  const refreshNotesAndAcks = useCallback(async () => {
    try {
      const ns = await listPinnedNotes()
      setNotes(ns)
      setAcks(await listNoteAcks(ns.filter(n => n.require_ack).map(n => n.id)))
    } catch { /* giữ dữ liệu cũ */ }
  }, [])

  useEffect(() => {
    (async () => {
      setLoading(true); setError(null)
      try {
        const [chs, un, dir] = await Promise.all([
          listChatChannels(), fetchUnreadCounts(),
          fetchChatDirectory().catch(() => [] as DirectoryEntry[]),
        ])
        setChannels(chs)
        setUnread(un)
        setDirectory(dir)
        await refreshNotesAndAcks()
        if (chs.length > 0) setActiveId(prev => prev || chs[0].id)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được dữ liệu trao đổi.')
      } finally {
        setLoading(false)
      }
    })()
  }, [refreshNotesAndAcks])

  // ── Đổi kênh: nạp tin + reactions + đánh dấu đọc ───────────────────────────
  const loadMessages = useCallback(async (channelId: string) => {
    setLoadingMsgs(true)
    try {
      const { messages: msgs, hasMore: more } = await listChatMessages(channelId)
      if (activeIdRef.current !== channelId) return
      setMessages(msgs)
      setHasMore(more)
      setReactions(await listChatReactions(msgs.map(m => m.id)))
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
    if (activeId) {
      setReplyTo(null); setEditingMsg(null); setPendingFile(null)
      setSearchResults(null); setSearchTerm(''); setShowSearch(false)
      setPendingMentions(new Map())
      void loadMessages(activeId)
    }
  }, [activeId, loadMessages])

  // ── Realtime: tin nhắn + reactions của kênh đang mở ────────────────────────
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
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_reactions', filter: `channel_id=eq.${activeId}` },
        (payload) => {
          const r = payload.new as ChatReaction
          setReactions(prev =>
            prev.some(x => x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji)
              ? prev : [...prev, r])
        })
      .on('postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'chat_reactions', filter: `channel_id=eq.${activeId}` },
        (payload) => {
          const r = payload.old as Partial<ChatReaction>
          setReactions(prev => prev.filter(x =>
            !(x.message_id === r.message_id && x.user_id === r.user_id && x.emoji === r.emoji)))
        })
      .subscribe()
    return () => { void supabase.removeChannel(ch) }
  }, [activeId, userId, scrollToBottom])

  // ── Polling dự phòng 30s ───────────────────────────────────────────────────
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return
      const id = activeIdRef.current
      if (id) {
        void listChatMessages(id).then(async ({ messages: msgs }) => {
          if (activeIdRef.current !== id) return
          setMessages(prev => {
            const known = new Set(msgs.map(m => m.id))
            const older = prev.filter(m => !known.has(m.id) && (msgs.length === 0 || m.created_at < msgs[0].created_at))
            return [...older, ...msgs]
          })
          try { setReactions(await listChatReactions(msgs.map(m => m.id))) } catch { /* giữ cũ */ }
        }).catch(() => {})
      }
      void fetchUnreadCounts().then(un => {
        un.delete(activeIdRef.current)
        setUnread(un)
      }).catch(() => {})
    }, POLL_MS)
    return () => clearInterval(t)
  }, [])

  // ── Tìm kiếm (debounce 400ms) ──────────────────────────────────────────────
  useEffect(() => {
    if (!showSearch || searchTerm.trim().length < 2) { setSearchResults(null); return }
    const t = setTimeout(() => {
      setSearching(true)
      searchChatMessages(activeIdRef.current, searchTerm.trim())
        .then(setSearchResults)
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false))
    }, 400)
    return () => clearTimeout(t)
  }, [searchTerm, showSearch])

  // ── Gửi / sửa / gỡ tin ─────────────────────────────────────────────────────
  const onSend = async () => {
    const content = draft.trim()
    if (!activeId || sending) return

    // Chế độ SỬA tin
    if (editingMsg) {
      if (!content) return
      setSending(true); setError(null)
      try {
        await editChatMessage(editingMsg.id, content)
        setMessages(prev => prev.map(m =>
          m.id === editingMsg.id ? { ...m, content, edited_at: new Date().toISOString() } : m))
        setEditingMsg(null); setDraft('')
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không sửa được tin nhắn.')
      } finally {
        setSending(false)
      }
      return
    }

    if (!content && !pendingFile) return
    setSending(true); setError(null)
    try {
      // GĐ3 — chỉ tính mention còn hiện diện trong nội dung lúc gửi
      const mentions = [...pendingMentions.entries()]
        .filter(([, name]) => content.includes('@' + name))
        .map(([id]) => id)
      let msg: ChatMessage
      if (pendingFile) {
        const att = await uploadChatAttachment(activeId, pendingFile)
        msg = await sendChatMessageWithAttachment(activeId, content || `📎 ${att.name}`, att, replyTo?.id, mentions)
      } else {
        msg = await sendChatMessage(activeId, content, replyTo?.id, mentions)
      }
      setDraft(''); setReplyTo(null); setPendingFile(null); setPendingMentions(new Map())
      setMessages(prev => prev.some(m => m.id === msg.id) ? prev : [...prev, msg])
      scrollToBottom()
      notifyPush('chat_message', msg.id) // thông báo đẩy — fire-and-forget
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
      const extra = await listChatReactions(older.map(m => m.id))
      setReactions(prev => [...prev, ...extra])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được tin cũ hơn.')
    }
  }

  const onToggleReaction = async (m: ChatMessage, emoji: ReactionEmoji) => {
    const mine = (reactionsByMsg.get(m.id) ?? []).find(r => r.user_id === userId && r.emoji === emoji)
    try {
      if (mine) {
        setReactions(prev => prev.filter(r => !(r.message_id === m.id && r.user_id === userId && r.emoji === emoji)))
        await removeReaction(m.id, userId, emoji)
      } else {
        setReactions(prev => [...prev, {
          message_id: m.id, channel_id: m.channel_id, user_id: userId,
          user_name: profile?.employee?.ho_ten ?? null, emoji, created_at: new Date().toISOString(),
        }])
        await addReaction(m.id, emoji)
      }
    } catch { /* realtime/polling sẽ đồng bộ lại */ }
  }

  // ── Ghim ───────────────────────────────────────────────────────────────────
  const onDeleteNote = async (n: PinnedNote) => {
    if (!confirm(`Gỡ ghi chú "${n.title}"?`)) return
    try {
      await deletePinnedNote(n.id)
      setNotes(prev => prev.filter(x => x.id !== n.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không gỡ được ghi chú.')
    }
  }

  const onAckNote = async (n: PinnedNote) => {
    try {
      await ackNote(n.id)
      setAcks(prev => [...prev, {
        note_id: n.id, user_id: userId,
        user_name: profile?.employee?.ho_ten ?? profile?.user.cccd ?? null,
        ack_at: new Date().toISOString(),
      }])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không xác nhận được.')
    }
  }

  // GĐ3 — mở kênh nhắn riêng với một thành viên
  const onOpenDm = async (entry: DirectoryEntry) => {
    setShowDmPicker(false); setDmSearch('')
    try {
      const chId = await openDm(entry.user_id)
      setChannels(await listChatChannels())
      setActiveId(chId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không mở được cuộc trò chuyện.')
    }
  }

  /** GĐ3 — tô màu '@Tên' của những người thật sự được nhắc trong tin. */
  const renderMsgContent = (m: ChatMessage): React.ReactNode => {
    if (!m.mentions || m.mentions.length === 0) return m.content
    const myName = profile?.employee?.ho_ten ?? profile?.user.cccd ?? ''
    const names = m.mentions
      .map(id => id === userId ? myName : dirById.get(id)?.display_name)
      .filter((n): n is string => !!n)
    if (names.length === 0) return m.content
    const re = new RegExp(`@(${names.map(escRe).join('|')})`, 'g')
    const parts = m.content.split(re)
    return parts.map((part, i) =>
      i % 2 === 1
        ? <span key={i} className="rounded bg-primary/10 px-0.5 font-semibold text-primary">@{part}</span>
        : part,
    )
  }

  const canDeleteMsg = (m: ChatMessage): boolean => {
    if (m.deleted_at) return false
    if (isAdmin) return true
    return m.sender_id === userId && Date.now() - new Date(m.created_at).getTime() < DELETE_WINDOW_MS
  }
  const canEditMsg = (m: ChatMessage): boolean =>
    !m.deleted_at && m.sender_id === userId
    && Date.now() - new Date(m.created_at).getTime() < DELETE_WINDOW_MS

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
        {/* ── Kênh + Nhắn riêng ── */}
        <div className="rounded-lg border bg-card p-2 overflow-x-auto lg:overflow-y-auto">
          <div className="hidden lg:block px-2 pb-2 pt-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Kênh</div>
          <div className="flex gap-1 lg:flex-col">
            {channels.filter(c => c.type !== 'dm').map(c => {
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

          {/* GĐ3 — Nhắn riêng */}
          <div className="mt-2 hidden lg:flex items-center justify-between px-2 pb-1 pt-2 border-t">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Nhắn riêng</span>
            <button
              onClick={() => setShowDmPicker(true)}
              className="rounded p-0.5 text-muted-foreground hover:text-primary"
              title="Bắt đầu cuộc trò chuyện mới"
            >
              <UserPlus className="h-4 w-4" />
            </button>
          </div>
          <div className="flex gap-1 lg:flex-col">
            {/* Mobile: nút mở DM mới nằm cùng hàng chip */}
            <button
              onClick={() => setShowDmPicker(true)}
              className="lg:hidden flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4" /> Nhắn riêng
            </button>
            {channels.filter(c => c.type === 'dm').map(c => {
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
                  <MessageCircle className="h-4 w-4 flex-shrink-0" />
                  <span className="truncate">{channelLabel(c)}</span>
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
            {active?.type === 'dm'
              ? <MessageCircle className="h-4 w-4 text-muted-foreground" />
              : <Hash className="h-4 w-4 text-muted-foreground" />}
            <span className="text-sm font-semibold">{active ? channelLabel(active) : '—'}</span>
            {active?.type === 'general' && (
              <span className="hidden sm:inline text-xs text-muted-foreground">· mọi thành viên</span>
            )}
            {active?.type === 'dm' && (
              <span className="hidden sm:inline text-xs text-muted-foreground">· riêng tư giữa 2 người</span>
            )}
            <div className="ml-auto flex items-center gap-1">
              <Button
                variant="ghost" size="sm" className="h-7 px-2"
                onClick={() => { setShowSearch(s => !s); setSearchTerm(''); setSearchResults(null) }}
                title="Tìm kiếm trong kênh"
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => activeId && loadMessages(activeId)} disabled={loadingMsgs}>
                <RotateCw className={`h-3.5 w-3.5 ${loadingMsgs ? 'animate-spin' : ''}`} />
              </Button>
            </div>
          </div>

          {showSearch && (
            <div className="border-b bg-muted/30 px-4 py-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
                <Input
                  autoFocus
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Tìm trong kênh này (≥2 ký tự)…"
                  className="h-8 pl-8 text-sm"
                />
              </div>
              {searchResults !== null && (
                <div className="mt-2 max-h-48 overflow-y-auto rounded-md border bg-background">
                  {searching ? (
                    <div className="px-3 py-2 text-sm text-muted-foreground">Đang tìm…</div>
                  ) : searchResults.length === 0 ? (
                    <div className="px-3 py-2 text-sm text-muted-foreground">Không tìm thấy tin nhắn nào.</div>
                  ) : searchResults.map(r => (
                    <div key={r.id} className="border-b px-3 py-1.5 text-sm last:border-b-0">
                      <span className="font-medium">{r.sender_name ?? '—'}</span>
                      <span className="ml-2 text-[11px] text-muted-foreground">{fmtMsgTime(r.created_at)}</span>
                      <div className="truncate text-muted-foreground">{r.content}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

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
                const quoted = m.reply_to ? msgById.get(m.reply_to) : undefined
                const rs = reactionsByMsg.get(m.id) ?? []
                const byEmoji = new Map<ReactionEmoji, ChatReaction[]>()
                for (const r of rs) {
                  const arr = byEmoji.get(r.emoji) ?? []
                  arr.push(r)
                  byEmoji.set(r.emoji, arr)
                }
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
                        <div>
                          {m.reply_to && (
                            <div className="mb-0.5 flex items-center gap-1.5 rounded border-l-2 border-primary/50 bg-muted/40 px-2 py-1 text-xs text-muted-foreground">
                              <CornerUpLeft className="h-3 w-3 flex-shrink-0" />
                              {quoted && !quoted.deleted_at ? (
                                <span className="truncate">
                                  <span className="font-medium">{quoted.sender_name ?? '—'}:</span> {quoted.content}
                                </span>
                              ) : (
                                <span className="italic">Tin nhắn gốc không còn hiển thị</span>
                              )}
                            </div>
                          )}
                          <div className="flex items-start gap-2">
                            <div className="min-w-0">
                              <span className="whitespace-pre-wrap break-words text-sm">{renderMsgContent(m)}</span>
                              {m.edited_at && (
                                <span className="ml-1.5 text-[10px] text-muted-foreground">(đã sửa)</span>
                              )}
                              <AttachmentView m={m} />
                            </div>
                            {/* Hover actions */}
                            <div className="invisible ml-auto flex flex-shrink-0 items-center gap-1 group-hover:visible">
                              {REACTION_EMOJIS.map(e => (
                                <button
                                  key={e}
                                  onClick={() => onToggleReaction(m, e)}
                                  className="rounded p-0.5 text-sm leading-none opacity-70 hover:opacity-100 hover:scale-110"
                                  title={`Bày tỏ ${e}`}
                                >{e}</button>
                              ))}
                              <button
                                onClick={() => { setReplyTo(m); setEditingMsg(null) }}
                                className="text-muted-foreground hover:text-foreground"
                                title="Trả lời"
                              >
                                <CornerUpLeft className="h-3.5 w-3.5" />
                              </button>
                              {canEditMsg(m) && (
                                <button
                                  onClick={() => { setEditingMsg(m); setReplyTo(null); setDraft(m.content) }}
                                  className="text-muted-foreground hover:text-foreground"
                                  title="Sửa tin (trong 15 phút)"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDeleteMsg(m) && (
                                <button
                                  onClick={() => onDeleteMsg(m.id)}
                                  className="text-muted-foreground hover:text-destructive"
                                  title={isAdmin && m.sender_id !== userId ? 'Gỡ tin (quản trị)' : 'Gỡ tin của bạn (trong 15 phút)'}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          {/* Reactions hiển thị */}
                          {byEmoji.size > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {[...byEmoji.entries()].map(([e, arr]) => {
                                const iReacted = arr.some(r => r.user_id === userId)
                                return (
                                  <button
                                    key={e}
                                    onClick={() => onToggleReaction(m, e)}
                                    className={`rounded-full border px-1.5 py-0.5 text-xs leading-none transition-colors ${
                                      iReacted ? 'border-primary bg-primary/10' : 'bg-background hover:bg-accent'
                                    }`}
                                    title={arr.map(r => r.user_name ?? '—').join(', ')}
                                  >
                                    {e} {arr.length}
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Composer */}
          <div className="border-t p-3">
            {replyTo && (
              <div className="mb-2 flex items-center gap-2 rounded-md border-l-2 border-primary bg-muted/40 px-2.5 py-1.5 text-xs">
                <CornerUpLeft className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
                <span className="min-w-0 truncate">
                  Trả lời <span className="font-medium">{replyTo.sender_name ?? '—'}</span>: {replyTo.content}
                </span>
                <button onClick={() => setReplyTo(null)} className="ml-auto flex-shrink-0" aria-label="Huỷ trả lời">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {editingMsg && (
              <div className="mb-2 flex items-center gap-2 rounded-md border-l-2 border-amber-500 bg-amber-50 dark:bg-amber-950/30 px-2.5 py-1.5 text-xs">
                <Pencil className="h-3.5 w-3.5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
                <span>Đang sửa tin nhắn…</span>
                <button onClick={() => { setEditingMsg(null); setDraft('') }} className="ml-auto flex-shrink-0" aria-label="Huỷ sửa">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {pendingFile && (
              <div className="mb-2 flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
                {pendingFile.type.startsWith('image/')
                  ? <ImageIcon className="h-3.5 w-3.5 flex-shrink-0 text-primary" />
                  : <FileText className="h-3.5 w-3.5 flex-shrink-0 text-primary" />}
                <span className="min-w-0 truncate">{pendingFile.name}</span>
                <span className="text-muted-foreground">{fmtSize(pendingFile.size)}</span>
                <button onClick={() => setPendingFile(null)} className="ml-auto flex-shrink-0" aria-label="Bỏ file">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="flex items-end gap-2">
              {!editingMsg && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0]
                      if (f) {
                        if (f.size > ATTACHMENT_MAX_BYTES) {
                          setError(`File "${f.name}" vượt quá 5MB.`)
                        } else {
                          setPendingFile(f)
                        }
                      }
                      e.target.value = ''
                    }}
                  />
                  <Button
                    variant="outline" size="icon" className="flex-shrink-0"
                    onClick={() => fileRef.current?.click()}
                    disabled={!active || sending}
                    title="Đính kèm ảnh / tài liệu (tối đa 5MB)"
                  >
                    <Paperclip className="h-4 w-4" />
                  </Button>
                </>
              )}
              <div className="relative min-w-0 flex-1">
                {/* GĐ3 — dropdown @nhắc tên */}
                {mentionFragment !== null && mentionCandidates.length > 0 && !editingMsg && (
                  <div className="absolute bottom-full left-0 z-10 mb-1 w-64 rounded-md border bg-popover shadow-lg">
                    <div className="border-b px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Nhắc tên</div>
                    {mentionCandidates.map(d => (
                      <button
                        key={d.user_id}
                        onClick={() => {
                          setDraft(prev => prev.replace(/@([^\s@]*)$/, '@' + d.display_name + ' '))
                          setPendingMentions(prev => new Map(prev).set(d.user_id, d.display_name))
                        }}
                        className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-sm hover:bg-accent"
                      >
                        <span className="truncate font-medium">{d.display_name}</span>
                        {d.dept_name && <span className="flex-shrink-0 text-[11px] text-muted-foreground">{d.dept_name}</span>}
                      </button>
                    ))}
                  </div>
                )}
                <Textarea
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void onSend() }
                    if (e.key === 'Escape' && editingMsg) { setEditingMsg(null); setDraft('') }
                  }}
                  placeholder={
                    editingMsg ? 'Sửa nội dung… (Enter lưu, Esc huỷ)'
                    : active ? `Nhắn tin tới ${channelLabel(active)}… (@ để nhắc tên, Enter gửi)` : 'Chọn kênh…'
                  }
                  rows={2}
                  maxLength={4000}
                  className="min-h-0 resize-none"
                  disabled={!active || sending}
                />
              </div>
              <Button
                onClick={onSend}
                disabled={sending || (!draft.trim() && !pendingFile)}
                className="flex-shrink-0"
                title={editingMsg ? 'Lưu chỉnh sửa' : 'Gửi'}
              >
                {editingMsg ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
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
              {activeNotes.map(n => {
                const noteAcks = acksByNote.get(n.id) ?? []
                const iAcked = noteAcks.some(a => a.user_id === userId)
                const canManage = isAdmin || (isTP && n.scope === 'department' && n.department_id === myDept)
                return (
                  <div key={n.id} className="rounded-md border border-l-4 border-l-amber-500 bg-background p-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <Badge variant={CATEGORY_BADGE[n.category]} className="text-[10px]">
                        {NOTE_CATEGORY_LABEL[n.category]}
                      </Badge>
                      {canManage && (
                        <div className="flex gap-1">
                          <button onClick={() => setNoteDialog({ open: true, editing: n })}
                            className="text-muted-foreground hover:text-foreground" title="Sửa ghi chú">
                            <Pencil className="h-3.5 w-3.5" />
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
                    {n.require_ack && (
                      <div className="mt-2 flex items-center gap-2">
                        {iAcked ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-green-600 dark:text-green-400">
                            <Check className="h-3.5 w-3.5" /> Đã xác nhận
                          </span>
                        ) : (
                          <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => onAckNote(n)}>
                            <Check className="mr-1 h-3 w-3" /> Xác nhận đã đọc
                          </Button>
                        )}
                        <button
                          onClick={() => setAckListNote(n)}
                          className="text-[11px] text-primary hover:underline"
                        >
                          {noteAcks.length} người đã xác nhận
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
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
          onSaved={() => { setNoteDialog({ open: false, editing: null }); void refreshNotesAndAcks() }}
        />
      )}

      {/* GĐ3 — dialog chọn người để nhắn riêng */}
      {showDmPicker && (
        <Dialog open onOpenChange={(o) => { if (!o) { setShowDmPicker(false); setDmSearch('') } }}>
          <DialogContent onClose={() => { setShowDmPicker(false); setDmSearch('') }} className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <MessageCircle className="h-5 w-5 text-primary" /> Nhắn riêng
              </DialogTitle>
              <DialogDescription>Chọn thành viên để bắt đầu cuộc trò chuyện riêng tư.</DialogDescription>
            </DialogHeader>
            <Input
              autoFocus
              value={dmSearch}
              onChange={e => setDmSearch(e.target.value)}
              placeholder="Tìm theo tên…"
            />
            <div className="max-h-64 overflow-y-auto rounded-md border">
              {directory
                .filter(d => !dmSearch.trim() || d.display_name.toLowerCase().includes(dmSearch.trim().toLowerCase()))
                .map(d => (
                  <button
                    key={d.user_id}
                    onClick={() => onOpenDm(d)}
                    className="flex w-full items-center justify-between gap-2 border-b px-3 py-2 text-left text-sm last:border-b-0 hover:bg-accent"
                  >
                    <span className="truncate font-medium">{d.display_name}</span>
                    {d.dept_name && <span className="flex-shrink-0 text-xs text-muted-foreground">{d.dept_name}</span>}
                  </button>
                ))}
              {directory.length === 0 && (
                <div className="px-3 py-4 text-center text-sm text-muted-foreground">Không tải được danh bạ.</div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {ackListNote && (
        <Dialog open onOpenChange={(o) => { if (!o) setAckListNote(null) }}>
          <DialogContent onClose={() => setAckListNote(null)} className="max-w-sm">
            <DialogHeader>
              <DialogTitle className="text-base">Đã xác nhận đọc — {ackListNote.title}</DialogTitle>
            </DialogHeader>
            {(acksByNote.get(ackListNote.id) ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa có ai xác nhận.</p>
            ) : (
              <ul className="max-h-64 space-y-1 overflow-y-auto text-sm">
                {(acksByNote.get(ackListNote.id) ?? []).map(a => (
                  <li key={a.user_id} className="flex items-center justify-between gap-2 border-b py-1.5 last:border-b-0">
                    <span>{a.user_name ?? '—'}</span>
                    <span className="text-xs text-muted-foreground">{fmtMsgTime(a.ack_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
