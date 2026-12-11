/**
 * Module 9 · GĐ5 — Tin công khai của Cổng Đảng bộ (mig 060).
 * Người chưa đăng nhập đọc qua 2 RPC party_public_feed / party_public_post
 * (chỉ tin đã đăng). Soạn/duyệt qua bảng party_public_posts (RLS + trigger).
 * Nội dung là VĂN BẢN THUẦN — hiển thị bằng text React (không render HTML).
 */
import { supabase } from '@/lib/supabase'
import { fileExt } from './party'

function fail(e: { message: string } | null): void {
  if (e) throw new Error(e.message)
}
const BUCKET = 'party-public'

export type PublicCategorySlug = 'tin-hoat-dong' | 'hoc-tap-lam-theo-bac' | 'guong-dien-hinh' | 'cong-tac-trien-khai'
export type PublicStatus = 'draft' | 'pending' | 'published' | 'rejected' | 'hidden'

export const PUBLIC_STATUS_LABEL: Record<PublicStatus, string> = {
  draft: 'Bản nháp', pending: 'Chờ Đảng ủy duyệt', published: 'Đã đăng', rejected: 'Bị trả lại', hidden: 'Đã gỡ',
}

export interface FeedItem {
  id: string; category: PublicCategorySlug; title: string; summary: string | null
  cover_path: string | null; is_featured: boolean; published_at: string
}

export interface PublicPost extends Omit<FeedItem, 'is_featured'> { content: string; branch_name: string | null }

export interface StaffPost {
  id: string; category: PublicCategorySlug; title: string; summary: string | null; content: string
  cover_path: string | null; is_featured: boolean; status: PublicStatus; review_note: string | null
  author_id: string | null; author_name: string | null; approved_by_name: string | null
  published_at: string | null; created_at: string; updated_at: string
}

export interface PublicPostInput {
  category: PublicCategorySlug; title: string; summary: string; content: string
}

export const MAX_COVER_BYTES = 5 * 1024 * 1024
export const COVER_ACCEPT = '.jpg,.jpeg,.png,.webp'

export function coverUrl(path: string | null | undefined): string | null {
  if (!path) return null
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

export function validateCover(f: { name: string; size: number }): string | null {
  const ext = fileExt(f.name)
  if (!['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return 'Ảnh bìa chỉ nhận JPG, PNG, WEBP.'
  if (f.size <= 0) return 'File ảnh rỗng.'
  if (f.size > MAX_COVER_BYTES) return 'Ảnh bìa quá 5 MB.'
  return null
}

export function validatePublicPost(p: PublicPostInput, secretAck: boolean): string | null {
  if (!secretAck) return 'Phải xác nhận nội dung không thuộc danh mục Bí mật Nhà nước.'
  if (!p.title.trim()) return 'Chưa nhập tiêu đề.'
  if (p.title.trim().length > 300) return 'Tiêu đề quá 300 ký tự.'
  if (p.summary.length > 1000) return 'Tóm tắt quá 1.000 ký tự.'
  if (!p.content.trim()) return 'Chưa nhập nội dung.'
  if (p.content.length > 50000) return 'Nội dung quá 50.000 ký tự.'
  return null
}

/** Đoạn trích ngắn cho thẻ tin (khi không có tóm tắt). */
export function excerpt(s: string | null | undefined, max = 180): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '')}…`
}

export function fmtDateVN(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

// ---------- Đọc công khai ----------
export async function fetchFeed(category: PublicCategorySlug | null, limit = 12, offset = 0): Promise<FeedItem[]> {
  const { data, error } = await supabase.rpc('party_public_feed', { p_category: category, p_limit: limit, p_offset: offset })
  fail(error)
  return (data ?? []) as FeedItem[]
}

export async function fetchPublicPost(id: string): Promise<PublicPost | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data, error } = await supabase.rpc('party_public_post', { p_id: id })
  fail(error)
  return (data as PublicPost | null) ?? null
}

// ---------- Soạn / duyệt (nội bộ) ----------
export async function listStaffPosts(): Promise<StaffPost[]> {
  const { data, error } = await supabase
    .from('party_public_posts')
    .select('id, category, title, summary, content, cover_path, is_featured, status, review_note, author_id, author_name, approved_by_name, published_at, created_at, updated_at')
    .order('updated_at', { ascending: false })
    .limit(300)
  fail(error)
  return (data ?? []) as StaffPost[]
}

async function uploadCover(file: File): Promise<string> {
  const err = validateCover(file)
  if (err) throw new Error(err)
  const ext = fileExt(file.name) === 'jpeg' ? 'jpg' : fileExt(file.name)
  const path = `covers/${crypto.randomUUID()}.${ext}`
  const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
  const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false })
  if (up.error) throw new Error(up.error.message)
  return path
}

export async function savePublicPost(id: string | null, p: PublicPostInput, status: PublicStatus, cover: File | null, prevCover: string | null = null): Promise<void> {
  const row: Record<string, unknown> = {
    category: p.category, title: p.title.trim(), summary: p.summary.trim() || null, content: p.content, status,
  }
  if (cover) row.cover_path = await uploadCover(cover)
  const { error } = id
    ? await supabase.from('party_public_posts').update(row).eq('id', id)
    : await supabase.from('party_public_posts').insert({ ...row, secret_ack: true })
  if (error) {
    if (row.cover_path) await supabase.storage.from(BUCKET).remove([String(row.cover_path)]).catch(() => undefined)
    throw new Error(error.message)
  }
  // Ảnh bìa cũ ở bucket CÔNG KHAI: gỡ để link cũ không còn xem được (policy chỉ cho Đảng ủy xoá; cấp ủy bỏ qua lỗi)
  if (row.cover_path && prevCover && prevCover !== row.cover_path) {
    await supabase.storage.from(BUCKET).remove([prevCover]).catch(() => undefined)
  }
}

/** Đảng ủy: duyệt đăng / trả lại / gỡ / nổi bật. */
export async function moderatePost(id: string, patch: { status?: PublicStatus; review_note?: string | null; is_featured?: boolean }): Promise<void> {
  const { error } = await supabase.from('party_public_posts').update(patch).eq('id', id)
  fail(error)
}

export async function deletePublicPost(id: string): Promise<void> {
  const { error } = await supabase.rpc('party_public_post_delete', { p_id: id })
  fail(error)
}
