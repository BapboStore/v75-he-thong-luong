import { useEffect, useState } from 'react'
import { AlertCircle, ListChecks, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select } from '@/components/ui/select'
import { cn, errorText } from '@/lib/utils'
import { Modal } from './Modal'
import { SecretWarning } from './SecretWarning'
import {
  ANN_KIND_LABEL, createAnnouncement, quizForEdit, updateAnnouncement, validateAnnouncement,
  type AnnKind, type Announcement, type AnnouncementInput, type AnnStatus, type PartyBranch,
  type QuizDraftQuestion, type TaskMode,
} from '@dangbo/lib/party'

function toLocalInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

const newSingle = (): QuizDraftQuestion => ({ kind: 'single', prompt: '', options: ['', '', '', ''], correct_index: null, points: 1 })
const newEssay = (): QuizDraftQuestion => ({ kind: 'essay', prompt: '', options: [], correct_index: null, points: 1 })

/** Soạn / sửa Thông báo – Hoạt động của chi bộ (cấp ủy). */
export function AnnouncementEditor({
  open, onClose, branches, defaultBranchId, editing, onSaved,
}: {
  open: boolean
  onClose: () => void
  branches: PartyBranch[]
  defaultBranchId: string
  editing: Announcement | null
  onSaved: () => void
}) {
  const [form, setForm] = useState<AnnouncementInput>(() => blank(defaultBranchId))
  const [deadlineLocal, setDeadlineLocal] = useState('')
  const [quiz, setQuiz] = useState<QuizDraftQuestion[]>([])
  const [quizDirty, setQuizDirty] = useState(false)
  const [quizLoading, setQuizLoading] = useState(false)
  const [secretAck, setSecretAck] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null); setSecretAck(Boolean(editing)); setQuizDirty(false)
    if (editing) {
      setForm({
        branch_id: editing.branch_id, kind: editing.kind, title: editing.title, content: editing.content,
        deadline: editing.deadline, task_mode: editing.task_mode, external_url: editing.external_url,
        allow_upload: editing.allow_upload, status: editing.status,
      })
      setDeadlineLocal(toLocalInput(editing.deadline))
      setQuiz([])
      if (editing.task_mode === 'quiz') {
        setQuizLoading(true)
        quizForEdit(editing.id).then(setQuiz).catch((e) => setError(errorText(e, 'Không tải được đề.')))
          .finally(() => setQuizLoading(false))
      }
    } else {
      setForm(blank(defaultBranchId)); setDeadlineLocal(''); setQuiz([newSingle()])
    }
  }, [open, editing, defaultBranchId])

  const set = <K extends keyof AnnouncementInput>(k: K, v: AnnouncementInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const setQ = (i: number, patch: Partial<QuizDraftQuestion>) => {
    setQuizDirty(true)
    setQuiz((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)))
  }

  const save = async (status: AnnStatus) => {
    const input: AnnouncementInput = {
      ...form, status,
      deadline: deadlineLocal ? new Date(deadlineLocal).toISOString() : null,
      external_url: form.task_mode === 'external_url' ? (form.external_url ?? '').trim() : null,
    }
    const err = validateAnnouncement(input, quiz, secretAck)
    if (err) { setError(err); return }
    setSaving(true); setError(null)
    try {
      if (editing) {
        const quizChanged = input.task_mode === 'quiz' && (quizDirty || editing.task_mode !== 'quiz')
        await updateAnnouncement(editing.id, input, quizChanged ? quiz : null)
      } else {
        await createAnnouncement(input, quiz)
      }
      onSaved(); onClose()
    } catch (e) {
      setError(errorText(e, 'Lưu không thành công.'))
    } finally {
      setSaving(false)
    }
  }

  const footer = (
    <>
      <Button variant="outline" onClick={onClose} disabled={saving}>Huỷ</Button>
      {(!editing || editing.status === 'draft') && (
        <Button variant="secondary" onClick={() => save('draft')} disabled={saving}>Lưu nháp</Button>
      )}
      <Button onClick={() => save(editing && editing.status !== 'draft' ? editing.status : 'published')} disabled={saving}>
        {saving ? 'Đang lưu…' : editing && editing.status !== 'draft' ? 'Lưu thay đổi' : 'Đăng'}
      </Button>
    </>
  )

  return (
    <Modal open={open} onClose={onClose} size="xl" footer={footer}
      title={editing ? 'Sửa Thông báo / Hoạt động' : '+ Đăng Thông báo / Hoạt động mới'}>
      <div className="space-y-4">
        <SecretWarning />
        {error && (
          <div className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="ann-title">Tiêu đề *</Label>
            <Input id="ann-title" value={form.title} maxLength={300} onChange={(e) => set('title', e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ann-kind">Loại</Label>
            <Select id="ann-kind" value={form.kind} onChange={(e) => set('kind', e.target.value as AnnKind)}>
              {(Object.keys(ANN_KIND_LABEL) as AnnKind[]).map((k) => <option key={k} value={k}>{ANN_KIND_LABEL[k]}</option>)}
            </Select>
          </div>
          {branches.length > 1 && (
            <div className="space-y-1">
              <Label htmlFor="ann-branch">Chi bộ</Label>
              <Select id="ann-branch" value={form.branch_id} onChange={(e) => set('branch_id', e.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="ann-deadline">Hạn chót</Label>
            <Input id="ann-deadline" type="datetime-local" value={deadlineLocal} onChange={(e) => setDeadlineLocal(e.target.value)} />
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor="ann-content">Nội dung</Label>
          <Textarea id="ann-content" rows={6} value={form.content} maxLength={20000}
            onChange={(e) => set('content', e.target.value)} placeholder="Nội dung triển khai, yêu cầu, tài liệu tham khảo…" />
        </div>

        {/* Bước 1 */}
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold text-party-red">Bước 1 – Đường link thực hiện nhiệm vụ</legend>
          <div className="flex flex-wrap gap-2">
            {([['none', 'Không có'], ['quiz', 'Câu hỏi Nghị quyết (trắc nghiệm + tự luận)'], ['external_url', 'Link biểu mẫu bên ngoài']] as [TaskMode, string][]).map(([v, l]) => (
              <label key={v} className={cn('cursor-pointer rounded-md border px-3 py-1.5 text-sm',
                form.task_mode === v ? 'border-party-red bg-red-50 font-semibold text-party-red' : 'hover:bg-muted')}>
                <input type="radio" name="task-mode" className="sr-only" checked={form.task_mode === v}
                  onChange={() => { set('task_mode', v); if (v === 'quiz' && quiz.length === 0) { setQuiz([newSingle()]); setQuizDirty(true) } }} />
                {l}
              </label>
            ))}
          </div>

          {form.task_mode === 'external_url' && (
            <div className="mt-3 space-y-1">
              <Label htmlFor="ann-url">Đường link (https://…)</Label>
              <Input id="ann-url" type="url" placeholder="https://forms.gle/…" value={form.external_url ?? ''}
                onChange={(e) => set('external_url', e.target.value)} />
            </div>
          )}

          {form.task_mode === 'quiz' && (
            <div className="mt-3 space-y-3">
              {quizLoading && <p className="text-sm text-muted-foreground">Đang tải đề…</p>}
              {editing && editing.task_mode === 'quiz' && (
                <p className="text-xs text-muted-foreground">Khi đã có đảng viên làm bài, máy chủ sẽ không cho sửa đề nữa (tránh lệch điểm).</p>
              )}
              {quiz.map((q, i) => (
                <div key={i} className="rounded-md border bg-party-bg p-3">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">Câu {i + 1} · {q.kind === 'single' ? 'Trắc nghiệm' : 'Tự luận'}</span>
                    <label className="ml-auto flex items-center gap-1 text-xs">
                      Điểm
                      <Input type="number" min={0.5} max={100} step={0.5} className="h-8 w-20" value={q.points}
                        onChange={(e) => setQ(i, { points: Number(e.target.value) })} />
                    </label>
                    <button type="button" className="rounded p-1 text-red-700 hover:bg-red-50" aria-label={`Xoá câu ${i + 1}`}
                      onClick={() => { setQuizDirty(true); setQuiz((qs) => qs.filter((_, j) => j !== i)) }}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <Textarea rows={2} className="mt-2 bg-white" placeholder="Nội dung câu hỏi" value={q.prompt}
                    onChange={(e) => setQ(i, { prompt: e.target.value })} />
                  {q.kind === 'single' && (
                    <div className="mt-2 space-y-1.5">
                      {q.options.map((o, k) => (
                        <div key={k} className="flex items-center gap-2">
                          <input type="radio" name={`correct-${i}`} checked={q.correct_index === k}
                            onChange={() => setQ(i, { correct_index: k })} aria-label={`Đáp án đúng là phương án ${k + 1}`}
                            className="h-4 w-4 accent-green-700" />
                          <Input className="h-8 bg-white" placeholder={`Phương án ${String.fromCharCode(65 + k)}`} value={o}
                            onChange={(e) => setQ(i, { options: q.options.map((x, z) => (z === k ? e.target.value : x)) })} />
                          {q.options.length > 2 && (
                            <button type="button" className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Bỏ phương án"
                              onClick={() => setQ(i, {
                                options: q.options.filter((_, z) => z !== k),
                                correct_index: q.correct_index === k ? null : q.correct_index != null && q.correct_index > k ? q.correct_index - 1 : q.correct_index,
                              })}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      <div className="flex items-center gap-3 text-xs text-muted-foreground">
                        {q.options.length < 10 && (
                          <button type="button" className="text-party-red hover:underline" onClick={() => setQ(i, { options: [...q.options, ''] })}>
                            + Thêm phương án
                          </button>
                        )}
                        <span>Chấm vào nút tròn để chọn đáp án đúng (đảng viên không xem được).</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => { setQuizDirty(true); setQuiz((qs) => [...qs, newSingle()]) }}>
                  <ListChecks className="mr-1 h-4 w-4" /> Thêm câu trắc nghiệm
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => { setQuizDirty(true); setQuiz((qs) => [...qs, newEssay()]) }}>
                  <Plus className="mr-1 h-4 w-4" /> Thêm câu tự luận (liên hệ thực tiễn)
                </Button>
              </div>
            </div>
          )}
        </fieldset>

        {/* Bước 2 */}
        <fieldset className="rounded-lg border p-3">
          <legend className="px-1 text-sm font-semibold text-party-red">Bước 2 – Khung Upfile hoàn thành</legend>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-red-700" checked={form.allow_upload}
              onChange={(e) => set('allow_upload', e.target.checked)} />
            Yêu cầu đảng viên nộp file (bài thu hoạch, bản cam kết, minh chứng — PDF, DOCX, JPG, PNG, tối đa 10 MB)
          </label>
        </fieldset>

        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-red-700" checked={secretAck} onChange={(e) => setSecretAck(e.target.checked)} />
          <span>Tôi xác nhận nội dung và tài liệu đính kèm <b>không</b> thuộc danh mục Bí mật Nhà nước.</span>
        </label>
      </div>
    </Modal>
  )
}

function blank(branchId: string): AnnouncementInput {
  return {
    branch_id: branchId, kind: 'thong_bao', title: '', content: '', deadline: null,
    task_mode: 'none', external_url: null, allow_upload: true, status: 'published',
  }
}
