import { useState } from 'react'
import {
  CalendarClock, CheckCircle2, ExternalLink, FilePenLine, Lock, LockOpen, MessageSquareWarning, PencilLine, Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn, errorText } from '@/lib/utils'
import { QuizDialog } from './QuizDialog'
import { UploadZone } from './UploadZone'
import {
  ANN_KIND_LABEL, ANN_STATUS_LABEL, MY_STATE_LABEL, deadlineInfo, deleteAnnouncement, myTaskState,
  setAnnouncementStatus, submitTask,
  type Announcement, type MyTaskState, type QuizQuestion, type Submission, type SubmissionFile,
} from '@dangbo/lib/party'

const STATE_CLS: Record<MyTaskState, string> = {
  not_submitted: 'bg-slate-100 text-slate-700 border-slate-300',
  pending: 'bg-amber-50 text-amber-800 border-amber-300',
  approved: 'bg-green-50 text-green-800 border-green-300',
  revision_needed: 'bg-red-50 text-red-800 border-red-300',
}
const DEADLINE_CLS = { none: 'text-muted-foreground', ok: 'text-slate-700', soon: 'text-amber-700 font-semibold', overdue: 'text-red-700 font-semibold' }

export function AnnouncementCard({
  ann, questions, submission, files, memberId, canManage, onChanged, onEdit,
}: {
  ann: Announcement
  questions: QuizQuestion[]
  submission: Submission | null
  files: SubmissionFile[]
  /** id đảng viên của người xem nếu thuộc chi bộ này (để làm bài) */
  memberId: string | null
  canManage: boolean
  onChanged: () => void
  onEdit: () => void
}) {
  const [quizOpen, setQuizOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const state = myTaskState(submission)
  const dl = deadlineInfo(ann.deadline)
  const locked = ann.status !== 'published' || state === 'approved'
  const isParticipant = Boolean(memberId) && ann.status !== 'draft'
  const hasTask = ann.task_mode !== 'none' || ann.allow_upload
  const longContent = ann.content.length > 600

  const act = async (fn: () => Promise<unknown>, fallback: string) => {
    setBusy(true); setError(null)
    try { await fn(); onChanged() } catch (e) { setError(errorText(e, fallback)) } finally { setBusy(false) }
  }

  return (
    <article className={cn('rounded-xl border bg-white shadow-sm', ann.status === 'draft' && 'border-dashed')}>
      <header className="border-b border-l-4 border-l-party-red px-4 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded bg-party-red px-2 py-0.5 font-semibold text-white">{ANN_KIND_LABEL[ann.kind]}</span>
          {ann.status !== 'published' && (
            <span className={cn('rounded border px-2 py-0.5 font-medium',
              ann.status === 'draft' ? 'border-slate-300 bg-slate-50' : 'border-slate-400 bg-slate-200')}>{ANN_STATUS_LABEL[ann.status]}</span>
          )}
          <span className={cn('inline-flex items-center gap-1', DEADLINE_CLS[dl.tone])}>
            <CalendarClock className="h-3.5 w-3.5" aria-hidden /> {dl.label}
          </span>
          {isParticipant && hasTask && (
            <span className={cn('ml-auto rounded-full border px-2.5 py-0.5 font-semibold', STATE_CLS[state])}>
              {MY_STATE_LABEL[state]}{submission?.is_late && state !== 'not_submitted' ? ' · nộp muộn' : ''}
            </span>
          )}
        </div>
        <h3 className="mt-1.5 text-lg font-bold leading-snug">{ann.title}</h3>
        <p className="text-xs text-muted-foreground">
          {ann.created_by_name ?? 'Cấp ủy'} · {new Date(ann.published_at ?? ann.created_at).toLocaleString('vi-VN')}
        </p>
      </header>

      <div className="space-y-4 px-4 py-3">
        {ann.content && (
          <div>
            <p className={cn('whitespace-pre-wrap text-sm leading-relaxed', longContent && !expanded && 'line-clamp-6')}>{ann.content}</p>
            {longContent && (
              <button type="button" className="mt-1 text-xs font-medium text-party-red hover:underline" onClick={() => setExpanded((v) => !v)}>
                {expanded ? 'Thu gọn' : 'Xem toàn bộ nội dung'}
              </button>
            )}
          </div>
        )}

        {submission?.status === 'revision_needed' && submission.reviewer_note && (
          <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
            <MessageSquareWarning className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span><b>Chi ủy yêu cầu bổ sung:</b> {submission.reviewer_note}</span>
          </div>
        )}
        {submission?.status === 'approved' && (
          <div className="flex items-start gap-2 rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span><b>Chi ủy đã xác nhận Đạt.</b>{submission.reviewer_note ? ` ${submission.reviewer_note}` : ''}</span>
          </div>
        )}

        {ann.task_mode !== 'none' && (
          <section className="rounded-lg bg-party-bg p-3">
            <h4 className="text-sm font-semibold text-party-red">Bước 1 – Thực hiện nhiệm vụ</h4>
            {ann.task_mode === 'quiz' ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <p className="text-sm text-muted-foreground">
                  {questions.length} câu hỏi ({questions.filter((q) => q.kind === 'single').length} trắc nghiệm,{' '}
                  {questions.filter((q) => q.kind === 'essay').length} tự luận)
                </p>
                {submission?.quiz_max != null && (
                  <span className="rounded bg-white px-2 py-0.5 text-sm font-semibold">
                    Điểm: {Number(submission.quiz_score).toLocaleString('vi-VN')}/{Number(submission.quiz_max).toLocaleString('vi-VN')}
                  </span>
                )}
                {isParticipant && (
                  <Button size="sm" className="ml-auto" onClick={() => setQuizOpen(true)}>
                    <FilePenLine className="mr-1 h-4 w-4" />
                    {locked ? 'Xem lại bài làm' : submission?.submitted_at && Object.keys(submission.quiz_answers ?? {}).length ? 'Làm lại / sửa bài' : 'Trả lời câu hỏi'}
                  </Button>
                )}
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <a href={ann.external_url ?? '#'} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-party-red px-3 py-1.5 text-sm font-medium text-party-red hover:bg-red-50">
                  <ExternalLink className="h-4 w-4" /> Mở đường link thực hiện
                </a>
                {isParticipant && !locked && !submission?.external_done && (
                  <Button size="sm" variant="outline" disabled={busy}
                    onClick={() => act(() => submitTask(ann.id, {}, {}, true), 'Không ghi nhận được.')}>
                    Tôi đã hoàn thành
                  </Button>
                )}
                {submission?.external_done && <span className="text-sm font-medium text-green-700">✓ Đã xác nhận hoàn thành</span>}
              </div>
            )}
          </section>
        )}

        {ann.allow_upload && (isParticipant || files.length > 0) && (
          <section className="rounded-lg bg-party-bg p-3">
            <h4 className="mb-2 text-sm font-semibold text-party-red">Bước 2 – Nộp file hoàn thành</h4>
            {memberId ? (
              <UploadZone annId={ann.id} memberId={memberId} files={files} disabled={locked} onChanged={onChanged} />
            ) : null}
          </section>
        )}

        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}

        {canManage && (
          <div className="flex flex-wrap gap-2 border-t pt-3">
            <Button size="sm" variant="outline" onClick={onEdit}><PencilLine className="mr-1 h-4 w-4" /> Sửa</Button>
            {ann.status === 'published' && (
              <Button size="sm" variant="outline" disabled={busy}
                onClick={() => window.confirm('Đóng thông báo? Đảng viên sẽ không nộp/sửa bài được nữa.') &&
                  act(() => setAnnouncementStatus(ann.id, 'closed'), 'Không đóng được.')}>
                <Lock className="mr-1 h-4 w-4" /> Đóng nhận bài
              </Button>
            )}
            {ann.status === 'closed' && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => setAnnouncementStatus(ann.id, 'published'), 'Không mở lại được.')}>
                <LockOpen className="mr-1 h-4 w-4" /> Mở lại
              </Button>
            )}
            <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50" disabled={busy}
              onClick={() => window.confirm(`Xoá thông báo "${ann.title}"?`) && act(() => deleteAnnouncement(ann.id), 'Không xoá được.')}>
              <Trash2 className="mr-1 h-4 w-4" /> Xoá
            </Button>
          </div>
        )}
      </div>

      {ann.task_mode === 'quiz' && isParticipant && (
        <QuizDialog open={quizOpen} onClose={() => setQuizOpen(false)} ann={ann} questions={questions}
          submission={submission} readOnly={locked} onSubmitted={onChanged} />
      )}
    </article>
  )
}
