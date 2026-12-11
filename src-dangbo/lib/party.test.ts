import { describe, expect, it } from 'vitest'
import {
  buildStoragePath, deadlineInfo, isHttpsUrl, myTaskState, unansweredCount, uploadMime,
  validateAnnouncement, validateQuizDraft, validateUploadFile,
  type AnnouncementInput, type QuizDraftQuestion, type QuizQuestion,
} from './party'

const MB = 1024 * 1024

describe('file nộp', () => {
  it('chỉ nhận pdf/docx/jpg/png theo đuôi', () => {
    expect(uploadMime('Bai thu hoach.PDF')).toBe('application/pdf')
    expect(uploadMime('cam-ket.docx')).toContain('wordprocessingml')
    expect(uploadMime('anh.jpeg')).toBe('image/jpeg')
    expect(uploadMime('virus.exe')).toBeNull()
    expect(uploadMime('cu.doc')).toBeNull()
    expect(uploadMime('khongduoi')).toBeNull()
  })
  it('giới hạn 10 MB, không nhận file rỗng', () => {
    expect(validateUploadFile({ name: 'a.pdf', size: 10 * MB })).toBeNull()
    expect(validateUploadFile({ name: 'a.pdf', size: 10 * MB + 1 })).toMatch(/10 MB/)
    expect(validateUploadFile({ name: 'a.pdf', size: 0 })).toMatch(/rỗng/)
    expect(validateUploadFile({ name: 'a.zip', size: 10 })).toMatch(/chỉ nhận/)
  })
  it('đường dẫn không chứa tên gốc', () => {
    expect(buildStoragePath('ann', 'mem', 'Bài thu hoạch ../../x.JPEG', 'u1')).toBe('ann/mem/u1.jpg')
    expect(buildStoragePath('ann', 'mem', 'a.pdf', 'u2')).toBe('ann/mem/u2.pdf')
  })
})

describe('link thực hiện', () => {
  it('chỉ https', () => {
    expect(isHttpsUrl('https://forms.gle/abc')).toBe(true)
    expect(isHttpsUrl('http://example.com')).toBe(false)
    expect(isHttpsUrl('javascript:alert(1)')).toBe(false)
    expect(isHttpsUrl('https://a b')).toBe(false)
  })
})

describe('hạn chót', () => {
  const now = new Date('2026-11-23T08:00:00+07:00')
  it('phân loại', () => {
    expect(deadlineInfo(null, now).tone).toBe('none')
    expect(deadlineInfo('2026-11-22T08:00:00+07:00', now).tone).toBe('overdue')
    expect(deadlineInfo('2026-11-24T08:00:00+07:00', now).tone).toBe('soon')
    expect(deadlineInfo('2026-12-30T08:00:00+07:00', now).tone).toBe('ok')
  })
})

describe('trạng thái cá nhân', () => {
  it('chưa có bài là Chưa nộp', () => {
    expect(myTaskState(null)).toBe('not_submitted')
    expect(myTaskState({ status: 'revision_needed' })).toBe('revision_needed')
  })
})

const single = (over: Partial<QuizDraftQuestion> = {}): QuizDraftQuestion =>
  ({ kind: 'single', prompt: 'Câu?', options: ['A', 'B'], correct_index: 0, points: 1, ...over })

describe('soạn đề', () => {
  it('hợp lệ', () => {
    expect(validateQuizDraft([single(), { kind: 'essay', prompt: 'Liên hệ', options: [], correct_index: null, points: 1 }])).toBeNull()
  })
  it('bắt lỗi', () => {
    expect(validateQuizDraft([])).toMatch(/ít nhất/)
    expect(validateQuizDraft([single({ prompt: ' ' })])).toMatch(/Câu 1/)
    expect(validateQuizDraft([single({ options: ['A'] })])).toMatch(/2–10/)
    expect(validateQuizDraft([single({ options: ['A', ' '] })])).toMatch(/trống/)
    expect(validateQuizDraft([single({ correct_index: null })])).toMatch(/đáp án/)
    expect(validateQuizDraft([single({ correct_index: 2 })])).toMatch(/đáp án/)
    expect(validateQuizDraft([single({ points: 0 })])).toMatch(/điểm/)
  })
})

describe('đăng thông báo', () => {
  const base: AnnouncementInput = {
    branch_id: 'b', kind: 'thong_bao', title: 'Tiêu đề', content: '', deadline: null,
    task_mode: 'none', external_url: null, allow_upload: true, status: 'published',
  }
  it('bắt buộc xác nhận bí mật nhà nước', () => {
    expect(validateAnnouncement(base, [], false)).toMatch(/Bí mật Nhà nước/)
    expect(validateAnnouncement(base, [], true)).toBeNull()
  })
  it('link phải https, quiz phải có đề', () => {
    expect(validateAnnouncement({ ...base, task_mode: 'external_url', external_url: 'http://x.vn' }, [], true)).toMatch(/https/)
    expect(validateAnnouncement({ ...base, task_mode: 'quiz' }, [], true)).toMatch(/ít nhất/)
    expect(validateAnnouncement({ ...base, title: '  ' }, [], true)).toMatch(/tiêu đề/)
  })
})

describe('đếm câu chưa làm', () => {
  const qs: QuizQuestion[] = [
    { id: 'q1', announcement_id: 'a', sort: 0, kind: 'single', prompt: '', options: ['a', 'b'], points: 1 },
    { id: 'q2', announcement_id: 'a', sort: 1, kind: 'essay', prompt: '', options: [], points: 1 },
  ]
  it('đếm đúng', () => {
    expect(unansweredCount(qs, {}, {})).toBe(2)
    expect(unansweredCount(qs, { q1: 0 }, { q2: '  ' })).toBe(1)
    expect(unansweredCount(qs, { q1: 1 }, { q2: 'ok' })).toBe(0)
  })
})
