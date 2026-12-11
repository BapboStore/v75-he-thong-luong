import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, Megaphone, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { useAuth } from '@/contexts/AuthContext'
import { errorText } from '@/lib/utils'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { AnnouncementCard } from '@dangbo/components/AnnouncementCard'
import { AnnouncementEditor } from '@dangbo/components/AnnouncementEditor'
import { useParty } from '@dangbo/lib/PartyContext'
import {
  listAnnouncements, listFiles, listMySubmissions, listQuestions,
  type Announcement, type QuizQuestion, type Submission, type SubmissionFile,
} from '@dangbo/lib/party'

type Filter = 'all' | 'todo' | 'done'

/** Chi bộ · Tab 1 "Hoạt động & Thông tin Chi bộ". */
export default function ActivityPage() {
  const { session } = useAuth()
  const party = useParty()
  const uid = session?.user.id ?? ''

  // Chi bộ được xem: chi bộ mình sinh hoạt + chi bộ quản lý / admin xem tất
  const visibleBranches = useMemo(() => party.branches.filter((b) =>
    b.id === party.ctx?.member?.branch_id || party.canView(b.id)), [party])
  const [branchId, setBranchId] = useState('')
  useEffect(() => {
    if (branchId && visibleBranches.some((b) => b.id === branchId)) return
    setBranchId(party.ctx?.member?.branch_id ?? visibleBranches[0]?.id ?? '')
  }, [visibleBranches, branchId, party.ctx])

  const [anns, setAnns] = useState<Announcement[]>([])
  const [questions, setQuestions] = useState<QuizQuestion[]>([])
  const [subs, setSubs] = useState<Submission[]>([])
  const [files, setFiles] = useState<SubmissionFile[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>('all')
  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<Announcement | null>(null)

  const load = useCallback(async () => {
    if (!branchId) return
    setLoading(true); setError(null)
    try {
      const a = await listAnnouncements(branchId)
      const ids = a.map((x) => x.id)
      const [q, s] = await Promise.all([listQuestions(ids), listMySubmissions(uid, ids)])
      const f = await listFiles(s.map((x) => x.id))
      setAnns(a); setQuestions(q); setSubs(s); setFiles(f)
    } catch (e) {
      setError(errorText(e, 'Không tải được thông báo.'))
    } finally {
      setLoading(false)
    }
  }, [branchId, uid])

  useEffect(() => { void load() }, [load])

  const myMemberId = party.ctx?.member && party.ctx.member.branch_id === branchId ? party.ctx.member.id : null
  const canManage = branchId ? party.canManage(branchId) : false
  const subByAnn = useMemo(() => new Map(subs.map((s) => [s.announcement_id, s])), [subs])

  const shown = anns.filter((a) => {
    if (filter === 'all' || !myMemberId) return true
    const s = subByAnn.get(a.id)
    const hasTask = a.task_mode !== 'none' || a.allow_upload
    const done = s?.status === 'approved' || s?.status === 'pending'
    return filter === 'done' ? hasTask && done : hasTask && a.status === 'published' && !done
  })

  return (
    <InternalLayout>
      <div className="flex flex-wrap items-end gap-3 border-b-2 border-party-gold pb-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold text-party-red">Hoạt động & Thông tin Chi bộ</h1>
          <p className="text-sm text-muted-foreground">Thông báo triển khai nhiệm vụ, học tập Nghị quyết, hoạt động chuyên đề — mới nhất ở trên.</p>
        </div>
        {canManage && (
          <Button onClick={() => { setEditing(null); setEditorOpen(true) }}>
            <Plus className="mr-1 h-4 w-4" /> Đăng Thông báo / Hoạt động mới
          </Button>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {visibleBranches.length > 1 && (
          <Select aria-label="Chọn chi bộ" className="w-auto min-w-[16rem]" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
            {visibleBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        )}
        {visibleBranches.length === 1 && <span className="text-sm font-semibold">{visibleBranches[0].name}</span>}
        {myMemberId && (
          <div className="flex rounded-md border bg-white p-0.5 text-sm" role="tablist" aria-label="Lọc">
            {([['all', 'Tất cả'], ['todo', 'Cần thực hiện'], ['done', 'Đã nộp']] as [Filter, string][]).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}
                className={'rounded px-3 py-1 ' + (filter === v ? 'bg-party-red text-white' : 'hover:bg-muted')}>{l}</button>
            ))}
          </div>
        )}
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={'mr-1 h-4 w-4 ' + (loading ? 'animate-spin' : '')} /> Tải lại
        </Button>
      </div>

      {error && <p className="mt-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}

      <div className="mt-4 space-y-4">
        {!branchId && !party.loading && (
          <Empty text="Tài khoản chưa được ghi nhận là đảng viên của chi bộ nào. Liên hệ Đảng ủy hoặc quản trị hệ thống." />
        )}
        {loading && anns.length === 0 && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải…</div>
        )}
        {!loading && branchId && shown.length === 0 && (
          <Empty text={anns.length === 0 ? 'Chi bộ chưa có thông báo nào.' : 'Không có thông báo nào khớp bộ lọc.'} />
        )}
        {shown.map((a) => (
          <AnnouncementCard
            key={a.id}
            ann={a}
            questions={questions.filter((q) => q.announcement_id === a.id)}
            submission={subByAnn.get(a.id) ?? null}
            files={files.filter((f) => f.announcement_id === a.id)}
            memberId={myMemberId}
            canManage={canManage}
            onChanged={() => void load()}
            onEdit={() => { setEditing(a); setEditorOpen(true) }}
          />
        ))}
      </div>

      {canManage && (
        <AnnouncementEditor
          open={editorOpen}
          onClose={() => setEditorOpen(false)}
          branches={party.branches.filter((b) => party.canManage(b.id))}
          defaultBranchId={branchId}
          editing={editing}
          onSaved={() => void load()}
        />
      )}
    </InternalLayout>
  )
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-xl border bg-white p-8 text-center shadow-sm">
      <Megaphone className="mx-auto h-8 w-8 text-party-gold" aria-hidden />
      <p className="mt-2 text-sm text-muted-foreground">{text}</p>
    </div>
  )
}
