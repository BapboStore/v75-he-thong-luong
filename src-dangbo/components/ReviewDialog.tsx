import { useEffect, useState } from 'react'
import { CheckCircle2, Download, Eye, FileText, Loader2, MessageSquareWarning, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn, errorText } from '@/lib/utils'
import { Modal } from './Modal'
import { WatermarkViewer } from './WatermarkViewer'
import { StatusBadge } from './StatusBadge'
import { fmtBytes, openSubmissionFile } from '@dangbo/lib/party'
import {
  fetchSubmissionDetail, fetchSubmissionFileBlob, reviewSubmission, type SubmissionDetail,
} from '@dangbo/lib/partyReview'
import { useViewerWatermark } from '@dangbo/lib/viewer'

const fmt = (n: number | null | undefined) => (n == null ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: 2 }))

/** "Xem & Kiểm tra" bài của một đảng viên (Tab 2). */
export function ReviewDialog({ submissionId, onClose, onReviewed }: {
  submissionId: string | null
  onClose: () => void
  onReviewed: () => void
}) {
  const [d, setD] = useState<SubmissionDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [viewing, setViewing] = useState<{ id: string; name: string; mime: string; mark: string } | null>(null)
  const mark = useViewerWatermark()

  useEffect(() => {
    if (!submissionId) return
    setD(null); setError(null); setNote('')
    fetchSubmissionDetail(submissionId)
      .then((x) => { setD(x); setNote(x.submission.reviewer_note ?? '') })
      .catch((e) => setError(errorText(e, 'Không tải được bài làm.')))
  }, [submissionId])

  const decide = async (decision: 'approved' | 'revision_needed') => {
    if (!submissionId) return
    if (decision === 'revision_needed' && !note.trim()) { setError('Ghi rõ nội dung cần bổ sung trước khi yêu cầu bổ sung.'); return }
    setSaving(true); setError(null)
    try { await reviewSubmission(submissionId, decision, note); onReviewed(); onClose() }
    catch (e) { setError(errorText(e, 'Không lưu được kết quả kiểm tra.')) }
    finally { setSaving(false) }
  }

  const s = d?.submission
  const footer = d?.can_review ? (
    <>
      <Button variant="outline" onClick={onClose} disabled={saving}>Đóng</Button>
      <Button variant="outline" className="border-red-700 text-red-800 hover:bg-red-50" disabled={saving} onClick={() => decide('revision_needed')}>
        <MessageSquareWarning className="mr-1 h-4 w-4" /> Yêu cầu bổ sung
      </Button>
      <Button className="bg-green-700 text-white hover:bg-green-800" disabled={saving} onClick={() => decide('approved')}>
        <CheckCircle2 className="mr-1 h-4 w-4" /> Xác nhận Đạt
      </Button>
    </>
  ) : <Button variant="outline" onClick={onClose}>Đóng</Button>

  return (
    <>
      <Modal open={Boolean(submissionId)} onClose={onClose} size="xl" footer={footer}
        title={d ? `${d.member.full_name}${d.member.party_code ? ` (${d.member.party_code})` : ''} — ${d.announcement.title}` : 'Xem & Kiểm tra'}>
        {!d && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải bài làm…</p>}
        {error && <p className="mb-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
        {d && s && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <StatusBadge status={s.status} />
              <span>Nộp lúc {s.submitted_at ? new Date(s.submitted_at).toLocaleString('vi-VN') : '—'}</span>
              {s.is_late && <span className="font-semibold text-red-700">· Nộp muộn</span>}
              {s.quiz_max != null && <span className="ml-auto font-semibold">Trắc nghiệm: {fmt(s.quiz_score)} / {fmt(s.quiz_max)} điểm</span>}
            </div>

            {d.announcement.task_mode === 'quiz' && (
              <section>
                <h3 className="mb-2 text-sm font-bold text-party-red">Phần trả lời câu hỏi Nghị quyết</h3>
                <ol className="space-y-3">
                  {d.questions.map((q, i) => {
                    const ans = s.quiz_answers?.[q.id]
                    return (
                      <li key={q.id} className="rounded-lg border p-3">
                        <p className="font-medium"><span className="text-party-red">Câu {i + 1}.</span> {q.prompt}
                          <span className="ml-1 text-xs font-normal text-muted-foreground">({fmt(q.points)} điểm)</span></p>
                        {q.kind === 'single' ? (
                          <ul className="mt-2 space-y-1 text-sm">
                            {q.options.map((o, k) => {
                              const chosen = ans === k; const right = q.correct_index === k
                              return (
                                <li key={k} className={cn('flex items-start gap-2 rounded px-2 py-1',
                                  right && 'bg-green-50', chosen && !right && 'bg-red-50')}>
                                  {chosen ? (right ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-label="Chọn đúng" />
                                    : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-label="Chọn sai" />)
                                    : <span className="w-4 shrink-0" />}
                                  <span><b>{String.fromCharCode(65 + k)}.</b> {o}{right && <span className="ml-1 text-xs font-semibold text-green-800">(đáp án đúng)</span>}</span>
                                </li>
                              )
                            })}
                          </ul>
                        ) : (
                          <p className="mt-2 whitespace-pre-wrap rounded bg-party-bg p-3 text-sm">{s.essay_answers?.[q.id] || <i className="text-muted-foreground">(chưa trả lời)</i>}</p>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </section>
            )}

            {d.announcement.task_mode === 'external_url' && (
              <p className="text-sm">Nhiệm vụ qua link ngoài: {s.external_done ? <b className="text-green-700">đảng viên đã xác nhận hoàn thành</b> : <b>chưa xác nhận</b>}
                {d.announcement.external_url && <> · <a className="text-party-red underline" href={d.announcement.external_url} target="_blank" rel="noopener noreferrer">mở link để đối chiếu</a></>}
              </p>
            )}

            {d.announcement.allow_upload && (
              <section>
                <h3 className="mb-2 text-sm font-bold text-party-red">Tệp đã nộp ({d.files.length})</h3>
                {d.files.length === 0 ? <p className="text-sm text-muted-foreground">Chưa nộp file.</p> : (
                  <ul className="divide-y rounded-md border">
                    {d.files.map((f) => (
                      <li key={f.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                        <FileText className="h-4 w-4 shrink-0 text-party-red" aria-hidden />
                        <span className="min-w-0 flex-1 truncate" title={f.file_name}>{f.file_name}</span>
                        <span className="hidden text-xs text-muted-foreground sm:inline">{fmtBytes(Number(f.size_bytes))}</span>
                        <Button size="sm" variant="outline" onClick={() => setViewing({ id: f.id, name: f.file_name, mime: f.mime_type, mark: mark() })}>
                          <Eye className="mr-1 h-4 w-4" /> Xem (dấu chìm)
                        </Button>
                        <button type="button" className="rounded p-1.5 hover:bg-muted" title="Tải về (có ghi nhật ký)" aria-label={`Tải ${f.file_name}`}
                          onClick={() => openSubmissionFile(f.id, 'download').catch((e) => setError(errorText(e, 'Không tải được file.')))}>
                          <Download className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {d.reviews.length > 0 && (
              <section>
                <h3 className="mb-1 text-sm font-bold text-party-red">Lịch sử kiểm tra</h3>
                <ul className="space-y-1 text-sm">
                  {d.reviews.map((r, i) => (
                    <li key={i}><StatusBadge status={r.decision} /> · {r.reviewer_name ?? '—'} · {new Date(r.created_at).toLocaleString('vi-VN')}
                      {r.note && <span className="text-muted-foreground"> — {r.note}</span>}</li>
                  ))}
                </ul>
              </section>
            )}

            {d.can_review ? (
              <div className="space-y-1">
                <label htmlFor="review-note" className="text-sm font-semibold">Nhận xét của Chi ủy</label>
                <Textarea id="review-note" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder="Bắt buộc khi yêu cầu bổ sung — ghi rõ nội dung cần bổ sung." />
              </div>
            ) : (
              <p className="rounded-md bg-muted px-3 py-2 text-sm">Chế độ chỉ xem — chỉ cấp ủy chi bộ hoặc Đảng ủy được kết luận.</p>
            )}
          </div>
        )}
      </Modal>
      {viewing && (
        <WatermarkViewer fileName={viewing.name} mime={viewing.mime} viewerText={viewing.mark}
          loadBlob={() => fetchSubmissionFileBlob(viewing.id)} onClose={() => setViewing(null)} />
      )}
    </>
  )
}
