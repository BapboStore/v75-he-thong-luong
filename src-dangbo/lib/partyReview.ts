/**
 * Module 9 — GĐ3 (Kiểm tra, Kiểm soát Kết quả, mig 058) + GĐ4 (Điều hành
 * Đảng ủy, Văn bản & Nghị quyết, mig 059): kiểu dữ liệu, hàm thuần (có test),
 * lớp gọi Supabase. Quyền thật do RLS/RPC phía máy chủ quyết định.
 */
import { supabase } from '@/lib/supabase'
import { fileExt, type AnnKind, type AnnStatus, type QuestionKind, type Submission, type SubmissionStatus, type TaskMode } from './party'

function fail(e: { message: string } | null): void {
  if (e) throw new Error(e.message)
}
const SUB_BUCKET = 'party-submissions'
const DOC_BUCKET = 'party-docs'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

// ===================================================================
// GĐ3
// ===================================================================
export type TrackStatus = 'not_submitted' | SubmissionStatus

export interface TrackingRow {
  announcement_id: string; title: string; deadline: string | null; ann_status: AnnStatus; task_mode: TaskMode
  member_id: string; full_name: string; party_code: string | null
  submission_id: string | null; status: TrackStatus; quiz_score: number | null; quiz_max: number | null
  file_count: number; is_late: boolean; submitted_at: string | null; reviewed_at: string | null
}

export interface ReviewQuestion {
  id: string; sort: number; kind: QuestionKind; prompt: string; options: string[]; correct_index: number | null; points: number
}

export interface SubmissionDetail {
  submission: Submission
  member: { full_name: string; party_code: string | null }
  announcement: {
    id: string; title: string; kind: AnnKind; task_mode: TaskMode; external_url: string | null
    allow_upload: boolean; deadline: string | null; status: AnnStatus
  }
  questions: ReviewQuestion[]
  files: { id: string; file_name: string; mime_type: string; size_bytes: number; created_at: string }[]
  reviews: { decision: SubmissionStatus; note: string | null; reviewer_name: string | null; created_at: string }[]
  can_review: boolean
}

export type PeriodType = 'month' | 'quarter' | 'year'
export const PERIOD_LABEL: Record<PeriodType, string> = { month: 'Tháng', quarter: 'Quý', year: 'Năm' }

export interface BranchStats {
  from: string; to: string; members: number
  announcements: {
    id: string; title: string; kind: AnnKind; deadline: string | null; published_at: string | null
    required: number; approved: number; pending: number; revision_needed: number; not_submitted: number
    avg_score_pct: number | null
  }[]
  totals: {
    announcements: number; required: number; approved: number; pending: number
    revision_needed: number; not_submitted: number; completion_rate: number | null
  }
}

export interface BranchReport {
  id: string; branch_id: string; period_type: PeriodType; period_start: string; period_end: string; period_label: string
  snapshot: BranchStats; note: string | null; status: 'submitted' | 'received'
  submitted_by_name: string | null; submitted_at: string; received_by_name: string | null; received_at: string | null
}

export const TRACK_LABEL: Record<TrackStatus, string> = {
  approved: 'Đạt', pending: 'Chờ kiểm tra', revision_needed: 'Yêu cầu bổ sung', not_submitted: 'Chưa nộp',
}

/**
 * Màu trạng thái — thứ tự CỐ ĐỊNH Đạt → Chờ → Bổ sung → Chưa nộp. Đã chạy bộ kiểm
 * tra bảng màu (dataviz): "Chưa nộp" cố ý xám trung tính; cặp xanh–vàng ở mức
 * cảnh báo CVD nên luôn kèm khe 2px, nhãn chữ, chú giải và bảng số.
 */
export const TRACK_ORDER: TrackStatus[] = ['approved', 'pending', 'revision_needed', 'not_submitted']
export const TRACK_COLOR: Record<TrackStatus, string> = {
  approved: '#16a34a', pending: '#f59e0b', revision_needed: '#9f1239', not_submitted: '#64748b',
}

export interface Kpi { members: number; required: number; approved: number; pending: number; revision_needed: number; not_submitted: number }

/** KPI từ bảng theo dõi; members truyền riêng (chi bộ có thể chưa có thông báo nào). */
export function kpiFromTracking(rows: Pick<TrackingRow, 'status'>[], members: number): Kpi {
  const k: Kpi = { members, required: rows.length, approved: 0, pending: 0, revision_needed: 0, not_submitted: 0 }
  for (const r of rows) k[r.status] += 1
  return k
}

export function completionRate(approved: number, required: number): number | null {
  return required > 0 ? Math.round((1000 * approved) / required) / 10 : null
}

/** Kỳ báo cáo (khớp party__period phía máy chủ). Ngày dạng YYYY-MM-DD theo giờ địa phương. */
export function periodRange(type: PeriodType, d: Date): { from: string; to: string; label: string } {
  const y = d.getFullYear(); const m = d.getMonth()
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  if (type === 'month') return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)), label: `Tháng ${String(m + 1).padStart(2, '0')}/${y}` }
  if (type === 'quarter') {
    const q = Math.floor(m / 3)
    return { from: iso(new Date(y, q * 3, 1)), to: iso(new Date(y, q * 3 + 3, 0)), label: `Quý ${['I', 'II', 'III', 'IV'][q]}/${y}` }
  }
  return { from: iso(new Date(y, 0, 1)), to: iso(new Date(y, 11, 31)), label: `Năm ${y}` }
}

/** Ngày theo GIỜ ĐỊA PHƯƠNG dạng YYYY-MM-DD (toISOString là giờ UTC → lệch ngày lúc 0h–7h sáng ở Việt Nam). */
export function localDateIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Tháng hiện tại theo giờ địa phương dạng YYYY-MM (giá trị cho <input type="month">). */
export function localMonthIso(d: Date = new Date()): string {
  return localDateIso(d).slice(0, 7)
}

/** Nội dung watermark: người ĐANG XEM + mã đảng viên + thời điểm. */
export function watermarkText(viewerName: string, partyCode: string | null, at: Date = new Date()): string {
  const t = at.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
  return `${viewerName.trim() || 'Người xem'} · ${partyCode ? `Mã ĐV ${partyCode}` : 'Không có mã ĐV'} · ${t}`
}

export async function fetchTracking(branchId: string, annId: string | null): Promise<TrackingRow[]> {
  const { data, error } = await supabase.rpc('party_branch_tracking', { p_branch: branchId, p_ann: annId })
  fail(error)
  return ((data ?? []) as TrackingRow[]).map((r) => ({ ...r, file_count: Number(r.file_count) }))
}

export async function countBranchMembers(branchId: string): Promise<number> {
  const { count, error } = await supabase.from('party_members').select('id', { count: 'exact', head: true })
    .eq('branch_id', branchId).is('deleted_at', null).eq('is_active', true)
  fail(error)
  return count ?? 0
}

export async function fetchSubmissionDetail(subId: string): Promise<SubmissionDetail> {
  const { data, error } = await supabase.rpc('party_submission_detail', { p_sub: subId })
  fail(error)
  return data as SubmissionDetail
}

export async function reviewSubmission(subId: string, decision: 'approved' | 'revision_needed', note: string): Promise<void> {
  const { error } = await supabase.rpc('party_review', { p_sub: subId, p_decision: decision, p_note: note })
  fail(error)
}

async function signedBlob(bucket: string, path: string): Promise<Blob> {
  const s = await supabase.storage.from(bucket).createSignedUrl(path, 60)
  if (s.error || !s.data) throw new Error(s.error?.message ?? 'Không tạo được link xem file')
  const res = await fetch(s.data.signedUrl)
  if (!res.ok) throw new Error(`Không tải được file (${res.status})`)
  return res.blob()
}

/** File nộp: máy chủ kiểm quyền + ghi nhật ký "view", trả nội dung để vẽ có watermark. */
export async function fetchSubmissionFileBlob(fileId: string): Promise<Blob> {
  const { data, error } = await supabase.rpc('party_file_open', { p_file: fileId, p_action: 'view' })
  fail(error)
  return signedBlob(SUB_BUCKET, String(data))
}

export async function listBranchReports(branchId: string | null): Promise<BranchReport[]> {
  let q = supabase.from('party_branch_reports').select('*').order('submitted_at', { ascending: false }).limit(100)
  if (branchId) q = q.eq('branch_id', branchId)
  const { data, error } = await q
  fail(error)
  return (data ?? []) as BranchReport[]
}

export async function submitBranchReport(branchId: string, type: PeriodType, date: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('party_branch_report_submit', { p_branch: branchId, p_type: type, p_date: date, p_note: note })
  fail(error)
}

export async function receiveBranchReport(id: string): Promise<void> {
  const { error } = await supabase.rpc('party_branch_report_receive', { p_id: id })
  fail(error)
}

// ===================================================================
// GĐ4
// ===================================================================
export interface OverviewBranch {
  branch_id: string; code: string; name: string; stats: BranchStats
  last_report: { id: string; period_label: string; status: 'submitted' | 'received'; submitted_at: string } | null
}

export async function fetchOverview(from: string, to: string): Promise<OverviewBranch[]> {
  const { data, error } = await supabase.rpc('party_overview', { p_from: from, p_to: to })
  fail(error)
  return (data ?? []) as OverviewBranch[]
}

export type DocType = 'nghi_quyet' | 'chi_thi' | 'ket_luan' | 'huong_dan' | 'ke_hoach' | 'thong_bao' | 'khac'
export const DOC_TYPE_LABEL: Record<DocType, string> = {
  nghi_quyet: 'Nghị quyết', chi_thi: 'Chỉ thị', ket_luan: 'Kết luận', huong_dan: 'Hướng dẫn',
  ke_hoach: 'Kế hoạch', thong_bao: 'Thông báo', khac: 'Khác',
}

export interface PartyDocument {
  id: string; doc_type: DocType; doc_number: string | null; title: string; summary: string | null
  issued_date: string | null; signer: string | null; target_all: boolean; target_branch_ids: string[]
  storage_path: string | null; file_name: string | null; mime_type: string | null; size_bytes: number | null
  status: 'draft' | 'published'; created_by_name: string | null; published_at: string | null; created_at: string
}

export interface DocumentInput {
  doc_type: DocType; doc_number: string; title: string; summary: string; issued_date: string | null; signer: string
  target_all: boolean; target_branch_ids: string[]; status: 'draft' | 'published'
}

export const DOC_ACCEPT = '.pdf,.docx'
export const MAX_DOC_BYTES = 20 * 1024 * 1024

export function validateDocumentFile(f: { name: string; size: number }): string | null {
  const ext = fileExt(f.name)
  if (ext !== 'pdf' && ext !== 'docx') return `"${f.name}": văn bản chỉ nhận PDF hoặc DOCX.`
  if (f.size <= 0) return `"${f.name}": file rỗng.`
  if (f.size > MAX_DOC_BYTES) return `"${f.name}": quá 20 MB.`
  return null
}

export function validateDocument(d: DocumentInput, hasFile: boolean, secretAck: boolean): string | null {
  if (!secretAck) return 'Phải xác nhận văn bản không thuộc danh mục Bí mật Nhà nước.'
  if (!d.title.trim()) return 'Chưa nhập trích yếu / tên văn bản.'
  if (d.title.trim().length > 500) return 'Trích yếu quá 500 ký tự.'
  if (!d.target_all && d.target_branch_ids.length === 0) return 'Chưa chọn chi bộ nhận văn bản.'
  if (d.status === 'published' && !hasFile) return 'Chưa đính kèm file văn bản.'
  return null
}

export async function listDocuments(): Promise<PartyDocument[]> {
  const { data, error } = await supabase
    .from('party_documents')
    .select('id, doc_type, doc_number, title, summary, issued_date, signer, target_all, target_branch_ids, storage_path, file_name, mime_type, size_bytes, status, created_by_name, published_at, created_at')
    .order('issued_date', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(300)
  fail(error)
  return (data ?? []) as PartyDocument[]
}

export async function saveDocument(id: string | null, d: DocumentInput, file: File | null, prevPath: string | null = null): Promise<void> {
  let fileCols: Record<string, unknown> = {}
  let uploaded: string | null = null
  if (file) {
    const err = validateDocumentFile(file)
    if (err) throw new Error(err)
    const ext = fileExt(file.name)
    const mime = ext === 'pdf' ? 'application/pdf' : DOCX
    uploaded = `docs/${crypto.randomUUID()}.${ext}`
    const up = await supabase.storage.from(DOC_BUCKET).upload(uploaded, file, { contentType: mime, upsert: false })
    if (up.error) throw new Error(up.error.message)
    fileCols = { storage_path: uploaded, file_name: file.name, mime_type: mime, size_bytes: file.size }
  }
  const row = {
    doc_type: d.doc_type, doc_number: d.doc_number.trim() || null, title: d.title.trim(), summary: d.summary.trim() || null,
    issued_date: d.issued_date || null, signer: d.signer.trim() || null, target_all: d.target_all,
    target_branch_ids: d.target_all ? [] : d.target_branch_ids, status: d.status, ...fileCols,
  }
  const { error } = id
    ? await supabase.from('party_documents').update(row).eq('id', id)
    : await supabase.from('party_documents').insert({ ...row, secret_ack: true })
  if (error) {
    if (uploaded) await supabase.storage.from(DOC_BUCKET).remove([uploaded]).catch(() => undefined)
    throw new Error(error.message)
  }
  // Đã thay file → xoá file cũ (không còn văn bản nào trỏ tới; policy chỉ cho Đảng ủy xoá file mồ côi)
  if (uploaded && prevPath && prevPath !== uploaded) {
    await supabase.storage.from(DOC_BUCKET).remove([prevPath]).catch(() => undefined)
  }
}

export async function deleteDocument(id: string): Promise<void> {
  const { error } = await supabase.rpc('party_document_delete', { p_doc: id })
  fail(error)
}

/** Mở văn bản: máy chủ kiểm quyền + ghi "đã đọc", trả nội dung để vẽ có watermark. */
export async function fetchDocumentBlob(id: string): Promise<Blob> {
  const { data, error } = await supabase.rpc('party_document_open', { p_doc: id })
  fail(error)
  return signedBlob(DOC_BUCKET, String(data))
}

export interface DocReadStat { user_id: string; full_name: string; branch_name: string; first_read_at: string | null; read_count: number | null }

export async function documentReadStats(id: string): Promise<DocReadStat[]> {
  const { data, error } = await supabase.rpc('party_document_read_stats', { p_doc: id })
  fail(error)
  return (data ?? []) as DocReadStat[]
}
