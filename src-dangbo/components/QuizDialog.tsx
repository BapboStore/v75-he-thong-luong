import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn, errorText } from '@/lib/utils'
import { Modal } from './Modal'
import { submitTask, unansweredCount, type Announcement, type QuizQuestion, type Submission } from '@dangbo/lib/party'

/** Đảng viên trả lời câu hỏi Nghị quyết: trắc nghiệm (máy chủ chấm) + tự luận. */
export function QuizDialog({
  open, onClose, ann, questions, submission, readOnly, onSubmitted,
}: {
  open: boolean
  onClose: () => void
  ann: Announcement
  questions: QuizQuestion[]
  submission: Submission | null
  readOnly: boolean
  onSubmitted: () => void
}) {
  const [quiz, setQuiz] = useState<Record<string, number>>({})
  const [essays, setEssays] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ score: number | null; max: number | null } | null>(null)

  // Chỉ nạp lại khi MỞ hộp thoại — sau khi nộp, danh sách tải lại (submission đổi)
  // nhưng vẫn phải giữ màn hình kết quả.
  useEffect(() => {
    if (!open) return
    setQuiz(submission?.quiz_answers ?? {}); setEssays(submission?.essay_answers ?? {})
    setError(null); setResult(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const missing = unansweredCount(questions, quiz, essays)

  const send = async () => {
    if (missing > 0) { setError(`Còn ${missing} câu chưa trả lời.`); return }
    setSaving(true); setError(null)
    try {
      const r = await submitTask(ann.id, quiz, essays, false)
      setResult({ score: r.score, max: r.max })
      onSubmitted()
    } catch (e) {
      setError(errorText(e, 'Gửi bài không thành công.'))
    } finally {
      setSaving(false)
    }
  }

  const footer = result ? (
    <Button onClick={onClose}>Đóng</Button>
  ) : readOnly ? (
    <Button variant="outline" onClick={onClose}>Đóng</Button>
  ) : (
    <>
      <span className="mr-auto self-center text-xs text-muted-foreground">
        {missing > 0 ? `Còn ${missing}/${questions.length} câu chưa trả lời` : 'Đã trả lời đủ'}
      </span>
      <Button variant="outline" onClick={onClose} disabled={saving}>Để sau</Button>
      <Button onClick={send} disabled={saving}>{saving ? 'Đang gửi…' : submission ? 'Gửi lại bài' : 'Nộp bài'}</Button>
    </>
  )

  return (
    <Modal open={open} onClose={onClose} size="lg" title={`Trả lời câu hỏi: ${ann.title}`} footer={footer}>
      {result ? (
        <div className="py-6 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-green-600" aria-hidden />
          <p className="mt-2 text-lg font-semibold">Đã nộp bài</p>
          {result.max != null && (
            <p className="mt-1 text-2xl font-bold text-party-red">{fmt(result.score)} / {fmt(result.max)} điểm trắc nghiệm</p>
          )}
          <p className="mt-2 text-sm text-muted-foreground">Phần tự luận và file minh chứng sẽ được Chi ủy kiểm tra.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {readOnly && (
            <p className="rounded-md bg-muted px-3 py-2 text-sm">Bài đã được xác nhận Đạt hoặc thông báo đã đóng — chỉ xem lại.</p>
          )}
          {submission?.quiz_max != null && (
            <p className="text-sm">Điểm trắc nghiệm lần nộp gần nhất: <b>{fmt(submission.quiz_score)} / {fmt(submission.quiz_max)}</b></p>
          )}
          {questions.map((q, i) => (
            <div key={q.id} className="rounded-lg border p-3">
              <p className="font-medium">
                <span className="text-party-red">Câu {i + 1}.</span> {q.prompt}
                <span className="ml-1 text-xs font-normal text-muted-foreground">({fmt(q.points)} điểm{q.kind === 'essay' ? ', tự luận' : ''})</span>
              </p>
              {q.kind === 'single' ? (
                <div className="mt-2 space-y-1.5" role="radiogroup">
                  {q.options.map((o, k) => (
                    <label key={k} className={cn('flex cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-sm',
                      quiz[q.id] === k ? 'border-party-red bg-red-50' : 'hover:bg-muted', readOnly && 'cursor-default')}>
                      <input type="radio" name={`q-${q.id}`} className="mt-0.5 h-4 w-4 accent-red-700" disabled={readOnly}
                        checked={quiz[q.id] === k} onChange={() => setQuiz((s) => ({ ...s, [q.id]: k }))} />
                      <span><b>{String.fromCharCode(65 + k)}.</b> {o}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <Textarea rows={5} className="mt-2" maxLength={10000} disabled={readOnly}
                  placeholder="Liên hệ thực tiễn bản thân, đơn vị…" value={essays[q.id] ?? ''}
                  onChange={(e) => setEssays((s) => ({ ...s, [q.id]: e.target.value }))} />
              )}
            </div>
          ))}
          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function fmt(n: number | null | undefined): string {
  return n == null ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 })
}
