/**
 * Module 9 — Chi bộ (GĐ1 nền + GĐ2 Tab 1): kiểu dữ liệu, hàm thuần (có test),
 * và lớp gọi Supabase. Quyền thật do RLS/RPC phía máy chủ quyết định
 * (migration 054–056); các kiểm tra ở đây chỉ để báo lỗi sớm cho người dùng.
 */
import { supabase } from '@/lib/supabase'

// ===================================================================
// Kiểu dữ liệu
// ===================================================================
export type PartyRole = 'cap_bo' | 'dang_uy_v75' | 'chi_uy'
export type PartyPosition = 'bi_thu' | 'pho_bi_thu' | 'chi_uy_vien' | 'dang_uy_vien'
export type MemberStatus = 'chinh_thuc' | 'du_bi'
export type AnnKind = 'thong_bao' | 'nghi_quyet' | 'chuyen_de' | 'hoat_dong'
export type TaskMode = 'none' | 'quiz' | 'external_url'
export type AnnStatus = 'draft' | 'published' | 'closed'
export type SubmissionStatus = 'pending' | 'approved' | 'revision_needed'
export type QuestionKind = 'single' | 'essay'

export interface PartyContextData {
  is_admin: boolean
  roles: { role: PartyRole; branch_id: string | null }[]
  member: { id: string; branch_id: string; full_name: string; party_code: string | null; status: MemberStatus } | null
}

export interface PartyBranch { id: string; code: string; name: string; sort: number; is_active: boolean }

export interface PartyMember {
  id: string; user_id: string; full_name: string; party_code: string | null; branch_id: string
  status: MemberStatus; joined_at: string | null; official_at: string | null; is_active: boolean
  note: string | null; deleted_at: string | null
}

export interface PartyRoleRow {
  id: string; user_id: string; role: PartyRole; branch_id: string | null; position: PartyPosition | null
  ho_ten: string | null; branch_name: string | null; created_at: string
}

export interface Announcement {
  id: string; branch_id: string; kind: AnnKind; title: string; content: string; deadline: string | null
  task_mode: TaskMode; external_url: string | null; allow_upload: boolean; status: AnnStatus
  created_by: string | null; created_by_name: string | null; published_at: string | null
  created_at: string; updated_at: string
}

/** Câu hỏi phía đảng viên — KHÔNG có đáp án. */
export interface QuizQuestion {
  id: string; announcement_id: string; sort: number; kind: QuestionKind; prompt: string; options: string[]; points: number
}

/** Câu hỏi khi soạn đề (có đáp án). */
export interface QuizDraftQuestion {
  kind: QuestionKind; prompt: string; options: string[]; correct_index: number | null; points: number
}

export interface Submission {
  id: string; announcement_id: string; member_id: string; user_id: string; branch_id: string
  quiz_answers: Record<string, number>; essay_answers: Record<string, string>
  quiz_score: number | null; quiz_max: number | null; external_done: boolean
  status: SubmissionStatus; is_late: boolean; submitted_at: string | null
  reviewer_note: string | null; reviewed_at: string | null
}

export interface SubmissionFile {
  id: string; submission_id: string; announcement_id: string; member_id: string
  storage_path: string; file_name: string; mime_type: string; size_bytes: number; created_at: string
}

export interface DirectoryUser {
  user_id: string; ho_ten: string; cccd_tail: string; department_name: string | null; member_id: string | null
}

// ===================================================================
// Nhãn
// ===================================================================
export const ANN_KIND_LABEL: Record<AnnKind, string> = {
  thong_bao: 'Thông báo', nghi_quyet: 'Học tập Nghị quyết', chuyen_de: 'Chuyên đề', hoat_dong: 'Hoạt động',
}
export const ANN_STATUS_LABEL: Record<AnnStatus, string> = {
  draft: 'Bản nháp', published: 'Đang triển khai', closed: 'Đã đóng',
}
export const POSITION_LABEL: Record<PartyPosition, string> = {
  bi_thu: 'Bí thư', pho_bi_thu: 'Phó Bí thư', chi_uy_vien: 'Chi ủy viên', dang_uy_vien: 'Đảng ủy viên',
}
export const ROLE_LABEL: Record<PartyRole, string> = {
  dang_uy_v75: 'Đảng ủy V75', chi_uy: 'Cấp ủy chi bộ', cap_bo: 'Đảng ủy cấp Bộ',
}
export const MEMBER_STATUS_LABEL: Record<MemberStatus, string> = { chinh_thuc: 'Chính thức', du_bi: 'Dự bị' }

/** Trạng thái cá nhân của đảng viên với một thông báo. */
export type MyTaskState = 'not_submitted' | SubmissionStatus
export const MY_STATE_LABEL: Record<MyTaskState, string> = {
  not_submitted: 'Chưa nộp', pending: 'Chờ kiểm tra', approved: 'Đạt', revision_needed: 'Yêu cầu bổ sung',
}

// ===================================================================
// Hàm thuần
// ===================================================================
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const MAX_FILES_PER_SUBMISSION = 10

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const EXT_MIME: Record<string, string> = { pdf: 'application/pdf', docx: DOCX, jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' }
export const UPLOAD_ACCEPT = '.pdf,.docx,.jpg,.jpeg,.png'

export function fileExt(name: string): string {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.slice(i + 1).toLowerCase() : ''
}

/**
 * MIME theo đuôi file (trình duyệt đôi khi để trống type của .docx).
 * Null = không nhận. Máy chủ chỉ nhận đúng 4 loại; Storage kiểm lại allowed_mime_types.
 */
export function uploadMime(name: string): string | null {
  return EXT_MIME[fileExt(name)] ?? null
}

export function validateUploadFile(f: { name: string; size: number }): string | null {
  if (!uploadMime(f.name)) return `"${f.name}": chỉ nhận PDF, DOCX, JPG, PNG.`
  if (f.size <= 0) return `"${f.name}": file rỗng.`
  if (f.size > MAX_UPLOAD_BYTES) return `"${f.name}": quá 10 MB.`
  return null
}

/** Đường dẫn Storage: <thông báo>/<đảng viên>/<uuid>.<đuôi> — tên gốc lưu ở DB, không đưa vào đường dẫn. */
export function buildStoragePath(annId: string, memberId: string, fileName: string, uuid: string): string {
  const ext = fileExt(fileName) === 'jpeg' ? 'jpg' : fileExt(fileName)
  return `${annId}/${memberId}/${uuid}.${ext}`
}

export function isHttpsUrl(s: string): boolean {
  if (!/^https:\/\/\S+$/.test(s) || s.length > 1000) return false
  try { return new URL(s).protocol === 'https:' } catch { return false }
}

export type DeadlineTone = 'none' | 'ok' | 'soon' | 'overdue'
export function deadlineInfo(deadline: string | null, now: Date = new Date()): { tone: DeadlineTone; label: string } {
  if (!deadline) return { tone: 'none', label: 'Không đặt hạn' }
  const d = new Date(deadline)
  if (Number.isNaN(d.getTime())) return { tone: 'none', label: 'Không đặt hạn' }
  const txt = d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
  const ms = d.getTime() - now.getTime()
  if (ms < 0) return { tone: 'overdue', label: `Đã quá hạn (${txt})` }
  if (ms <= 48 * 3600_000) return { tone: 'soon', label: `Sắp hết hạn: ${txt}` }
  return { tone: 'ok', label: `Hạn: ${txt}` }
}

export function myTaskState(sub: Pick<Submission, 'status'> | null | undefined): MyTaskState {
  return sub ? sub.status : 'not_submitted'
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function validateQuizDraft(qs: QuizDraftQuestion[]): string | null {
  if (qs.length === 0) return 'Đề phải có ít nhất 1 câu hỏi.'
  if (qs.length > 100) return 'Tối đa 100 câu hỏi.'
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i]; const n = i + 1
    if (!q.prompt.trim()) return `Câu ${n}: chưa nhập nội dung câu hỏi.`
    if (q.prompt.length > 2000) return `Câu ${n}: nội dung quá 2.000 ký tự.`
    if (!(q.points > 0 && q.points <= 100)) return `Câu ${n}: điểm phải từ lớn hơn 0 đến 100.`
    if (q.kind === 'single') {
      const opts = q.options.map((o) => o.trim())
      if (opts.length < 2 || opts.length > 10) return `Câu ${n}: cần 2–10 phương án.`
      if (opts.some((o) => !o)) return `Câu ${n}: có phương án để trống.`
      if (q.correct_index == null || q.correct_index < 0 || q.correct_index >= opts.length) return `Câu ${n}: chưa chọn đáp án đúng.`
    }
  }
  return null
}

export interface AnnouncementInput {
  branch_id: string; kind: AnnKind; title: string; content: string; deadline: string | null
  task_mode: TaskMode; external_url: string | null; allow_upload: boolean; status: AnnStatus
}

export function validateAnnouncement(a: AnnouncementInput, quiz: QuizDraftQuestion[], secretAck: boolean): string | null {
  if (!secretAck) return 'Phải xác nhận nội dung không thuộc danh mục Bí mật Nhà nước.'
  if (!a.branch_id) return 'Chưa chọn chi bộ.'
  if (!a.title.trim()) return 'Chưa nhập tiêu đề.'
  if (a.title.trim().length > 300) return 'Tiêu đề quá 300 ký tự.'
  if (a.content.length > 20000) return 'Nội dung quá 20.000 ký tự.'
  if (a.task_mode === 'external_url' && !isHttpsUrl(a.external_url ?? '')) return 'Đường link thực hiện phải bắt đầu bằng https://'
  if (a.task_mode === 'quiz') return validateQuizDraft(quiz)
  return null
}

/** Mảng đáp án trắc nghiệm còn thiếu (để nhắc trước khi gửi). */
export function unansweredCount(questions: QuizQuestion[], quiz: Record<string, number>, essays: Record<string, string>): number {
  return questions.filter((q) => (q.kind === 'single' ? quiz[q.id] === undefined : !(essays[q.id] ?? '').trim())).length
}

// ===================================================================
// Gọi Supabase
// ===================================================================
function fail(e: { message: string } | null): void {
  if (e) throw new Error(e.message)
}

export async function fetchPartyContext(): Promise<PartyContextData | null> {
  const { data, error } = await supabase.rpc('party_my_context')
  fail(error)
  return (data as PartyContextData | null) ?? null
}

export async function listBranches(): Promise<PartyBranch[]> {
  const { data, error } = await supabase.from('party_branches').select('id, code, name, sort, is_active').order('sort')
  fail(error)
  return (data ?? []) as PartyBranch[]
}

export async function saveBranch(b: { id?: string; code: string; name: string; sort: number; is_active: boolean }) {
  const row = { code: b.code.trim().toUpperCase(), name: b.name.trim(), sort: b.sort, is_active: b.is_active }
  const { error } = b.id
    ? await supabase.from('party_branches').update(row).eq('id', b.id)
    : await supabase.from('party_branches').insert(row)
  fail(error)
}

export async function listAnnouncements(branchId: string): Promise<Announcement[]> {
  const { data, error } = await supabase
    .from('party_announcements')
    .select('id, branch_id, kind, title, content, deadline, task_mode, external_url, allow_upload, status, created_by, created_by_name, published_at, created_at, updated_at')
    .eq('branch_id', branchId)
    .order('created_at', { ascending: false })
    .limit(200)
  fail(error)
  return (data ?? []) as Announcement[]
}

export async function listQuestions(annIds: string[]): Promise<QuizQuestion[]> {
  if (annIds.length === 0) return []
  const { data, error } = await supabase
    .from('party_quiz_questions')
    .select('id, announcement_id, sort, kind, prompt, options, points') // KHÔNG chọn correct_index (bị chặn)
    .in('announcement_id', annIds)
    .order('sort')
  fail(error)
  return (data ?? []) as QuizQuestion[]
}

export async function listMySubmissions(userId: string, annIds: string[]): Promise<Submission[]> {
  if (annIds.length === 0) return []
  const { data, error } = await supabase.from('party_submissions').select('*').eq('user_id', userId).in('announcement_id', annIds)
  fail(error)
  return (data ?? []) as Submission[]
}

export async function listFiles(submissionIds: string[]): Promise<SubmissionFile[]> {
  if (submissionIds.length === 0) return []
  const { data, error } = await supabase
    .from('party_submission_files')
    .select('id, submission_id, announcement_id, member_id, storage_path, file_name, mime_type, size_bytes, created_at')
    .in('submission_id', submissionIds)
    .order('created_at')
  fail(error)
  return (data ?? []) as SubmissionFile[]
}

export async function createAnnouncement(a: AnnouncementInput, quiz: QuizDraftQuestion[]): Promise<string> {
  // Lưu nháp trước → soạn đề → mới chuyển trạng thái (máy chủ chặn đăng bài trắc nghiệm chưa có đề)
  const { data, error } = await supabase
    .from('party_announcements')
    .insert({ ...a, status: 'draft', secret_ack: true })
    .select('id')
    .single()
  fail(error)
  const id = (data as { id: string }).id
  if (a.task_mode === 'quiz') await saveQuiz(id, quiz)
  if (a.status !== 'draft') await setAnnouncementStatus(id, a.status)
  return id
}

export async function updateAnnouncement(id: string, a: AnnouncementInput, quiz: QuizDraftQuestion[] | null): Promise<void> {
  const { status, ...rest } = a
  const { error } = await supabase.from('party_announcements').update(rest).eq('id', id)
  fail(error)
  if (a.task_mode === 'quiz' && quiz) await saveQuiz(id, quiz)
  await setAnnouncementStatus(id, status)
}

export async function setAnnouncementStatus(id: string, status: AnnStatus): Promise<void> {
  const { error } = await supabase.from('party_announcements').update({ status }).eq('id', id)
  fail(error)
}

export async function deleteAnnouncement(id: string): Promise<void> {
  const { error } = await supabase.rpc('party_announcement_delete', { p_ann: id })
  fail(error)
}

export async function saveQuiz(annId: string, quiz: QuizDraftQuestion[]): Promise<void> {
  const payload = quiz.map((q) => ({
    kind: q.kind, prompt: q.prompt.trim(), points: q.points,
    options: q.kind === 'single' ? q.options.map((o) => o.trim()) : [],
    correct_index: q.kind === 'single' ? q.correct_index : null,
  }))
  const { error } = await supabase.rpc('party_quiz_save', { p_ann: annId, p_questions: payload })
  fail(error)
}

export async function quizForEdit(annId: string): Promise<QuizDraftQuestion[]> {
  const { data, error } = await supabase.rpc('party_quiz_for_edit', { p_ann: annId })
  fail(error)
  return ((data ?? []) as (QuizDraftQuestion & { sort: number })[])
    .sort((x, y) => x.sort - y.sort)
    .map((q) => ({ kind: q.kind, prompt: q.prompt, options: q.options ?? [], correct_index: q.correct_index, points: Number(q.points) }))
}

export async function submitTask(annId: string, quiz: Record<string, number>, essays: Record<string, string>, externalDone: boolean) {
  const { data, error } = await supabase.rpc('party_submit', {
    p_ann: annId, p_quiz: quiz, p_essays: essays, p_external_done: externalDone,
  })
  fail(error)
  return data as { score: number | null; max: number | null; status: SubmissionStatus; is_late: boolean }
}

const BUCKET = 'party-submissions'

export async function uploadSubmissionFile(annId: string, memberId: string, file: File, secretAck: boolean): Promise<void> {
  const err = validateUploadFile(file)
  if (err) throw new Error(err)
  if (!secretAck) throw new Error('Phải xác nhận tài liệu không thuộc danh mục Bí mật Nhà nước.')
  const mime = uploadMime(file.name)!
  const path = buildStoragePath(annId, memberId, file.name, crypto.randomUUID())
  const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false })
  if (up.error) throw new Error(up.error.message)
  const { error } = await supabase.rpc('party_file_add', {
    p_ann: annId, p_path: path, p_name: file.name, p_mime: mime, p_size: file.size, p_secret_ack: secretAck,
  })
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]).catch(() => undefined)
    throw new Error(error.message)
  }
}

export async function removeSubmissionFile(fileId: string): Promise<void> {
  const { data, error } = await supabase.rpc('party_file_remove', { p_file: fileId })
  fail(error)
  if (typeof data === 'string') await supabase.storage.from(BUCKET).remove([data]).catch(() => undefined)
}

/** Kiểm quyền + ghi nhật ký ở máy chủ, rồi mở bằng link ký hạn 60 giây. */
export async function openSubmissionFile(fileId: string, action: 'view' | 'download' = 'view'): Promise<void> {
  const win = window.open('', '_blank') // mở ngay trong cử chỉ bấm để không bị chặn popup
  try {
    const { data, error } = await supabase.rpc('party_file_open', { p_file: fileId, p_action: action })
    fail(error)
    const signed = await supabase.storage.from(BUCKET).createSignedUrl(String(data), 60, action === 'download' ? { download: true } : undefined)
    if (signed.error || !signed.data) throw new Error(signed.error?.message ?? 'Không tạo được link xem file')
    if (win) win.location.href = signed.data.signedUrl
    else window.location.href = signed.data.signedUrl
  } catch (e) {
    win?.close()
    throw e
  }
}

// ---------- Quản trị (admin + Đảng ủy) ----------
export async function listMembers(): Promise<PartyMember[]> {
  const { data, error } = await supabase
    .from('party_members')
    .select('id, user_id, full_name, party_code, branch_id, status, joined_at, official_at, is_active, note, deleted_at')
    .is('deleted_at', null)
    .order('full_name')
  fail(error)
  return (data ?? []) as PartyMember[]
}

export async function userDirectory(q: string): Promise<DirectoryUser[]> {
  const { data, error } = await supabase.rpc('party_user_directory', { p_q: q })
  fail(error)
  return (data ?? []) as DirectoryUser[]
}

export async function addMember(m: { user_id: string; branch_id: string; party_code: string; status: MemberStatus; joined_at: string | null }) {
  const { error } = await supabase.from('party_members').insert({
    user_id: m.user_id, full_name: '', branch_id: m.branch_id,
    party_code: m.party_code.trim() || null, status: m.status, joined_at: m.joined_at || null,
  })
  fail(error)
}

export async function updateMember(id: string, patch: Partial<Pick<PartyMember, 'branch_id' | 'party_code' | 'status' | 'joined_at' | 'official_at' | 'is_active' | 'note'>>) {
  const { error } = await supabase.from('party_members').update(patch).eq('id', id)
  fail(error)
}

export async function removeMember(id: string) {
  const { error } = await supabase.from('party_members').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  fail(error)
}

export async function listRoles(): Promise<PartyRoleRow[]> {
  const { data, error } = await supabase.rpc('party_roles_list')
  fail(error)
  return (data ?? []) as PartyRoleRow[]
}

export async function addRole(r: { user_id: string; role: PartyRole; branch_id: string | null; position: PartyPosition | null }) {
  const { error } = await supabase.from('party_roles').insert({
    user_id: r.user_id, role: r.role, branch_id: r.role === 'chi_uy' ? r.branch_id : null, position: r.position,
  })
  fail(error)
}

export async function revokeRole(id: string) {
  const { error } = await supabase.from('party_roles').update({ deleted_at: new Date().toISOString() }).eq('id', id)
  fail(error)
}
