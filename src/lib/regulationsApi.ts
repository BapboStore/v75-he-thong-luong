/**
 * Quy trình quy chế — truy cập Supabase (migration 063). Bucket riêng tư
 * 'reg-docs', đường dẫn <folder_id>/<uuid>.<ext>; tên hiển thị ở reg_files.file_name.
 */
import { supabase } from '@/lib/supabase'
import type { Compartment, RegFile, RegFolder, RegVersion } from '@/lib/regulations'

const BUCKET = 'reg-docs'
export const REG_FILE_MAX_BYTES = 30 * 1024 * 1024

export interface RegData {
  folders: RegFolder[]
  versions: RegVersion[]
  files: RegFile[]
}

export async function loadRegData(): Promise<RegData> {
  const [f, v, fi] = await Promise.all([
    supabase.from('reg_folders').select('*').order('sort_order'),
    supabase.from('reg_versions').select('*').order('name'),
    supabase.from('reg_files').select('*').order('sort_order').order('uploaded_at'),
  ])
  if (f.error) throw f.error
  if (v.error) throw v.error
  if (fi.error) throw fi.error
  return { folders: f.data as RegFolder[], versions: v.data as RegVersion[], files: fi.data as RegFile[] }
}

export async function regCanEdit(): Promise<boolean> {
  const { data, error } = await supabase.rpc('reg_can_edit')
  if (error) return false
  return data === true
}

export type RegFolderInput = Partial<Omit<RegFolder, 'id' | 'created_at' | 'updated_at'>>

export async function createRegFolder(input: RegFolderInput): Promise<RegFolder> {
  const { data, error } = await supabase.from('reg_folders').insert(input).select('*').single()
  if (error) throw error
  return data as RegFolder
}

export async function updateRegFolder(id: string, patch: RegFolderInput): Promise<void> {
  const { error } = await supabase.from('reg_folders').update(patch).eq('id', id)
  if (error) throw error
}

async function removeObjects(paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) {
    await supabase.storage.from(BUCKET).remove(paths.slice(i, i + 100)).catch(() => { /* bỏ qua file đã mất */ })
  }
}

/** Xoá thư mục (không còn thư mục con) cùng toàn bộ file 3 ngăn. */
export async function deleteRegFolder(id: string, filePaths: string[]): Promise<void> {
  const { error } = await supabase.from('reg_folders').delete().eq('id', id)
  if (error) throw error
  await removeObjects(filePaths)
}

export async function createRegVersion(folder_id: string, name: string): Promise<RegVersion> {
  const { data, error } = await supabase.from('reg_versions').insert({ folder_id, name }).select('*').single()
  if (error) throw error
  return data as RegVersion
}

export async function updateRegVersion(id: string, patch: Partial<Pick<RegVersion, 'name' | 'info'>>): Promise<void> {
  const { error } = await supabase.from('reg_versions').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteRegVersion(id: string, filePaths: string[]): Promise<void> {
  const { error } = await supabase.from('reg_versions').delete().eq('id', id)
  if (error) throw error
  await removeObjects(filePaths)
}

export async function uploadRegFile(args: {
  folder_id: string
  compartment: Compartment
  version_id?: string | null
  file: File
  file_name: string
  sort_order: number
}): Promise<RegFile> {
  const { file } = args
  if (file.size > REG_FILE_MAX_BYTES) {
    throw new Error(`File "${file.name}" vượt quá 30MB (${(file.size / 1024 / 1024).toFixed(1)}MB).`)
  }
  const dot = file.name.lastIndexOf('.')
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) : ''
  const path = `${args.folder_id}/${crypto.randomUUID()}${ext ? '.' + ext : ''}`
  const { error: upErr } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false })
  if (upErr) throw upErr
  const { data, error } = await supabase.from('reg_files').insert({
    folder_id: args.folder_id,
    compartment: args.compartment,
    version_id: args.compartment === 2 ? args.version_id : null,
    file_name: args.file_name,
    storage_path: path,
    file_type: file.type || null,
    file_size: file.size,
    sort_order: args.sort_order,
  }).select('*').single()
  if (error) {
    await removeObjects([path])
    throw error
  }
  return data as RegFile
}

export async function updateRegFile(id: string, patch: Partial<Pick<RegFile, 'file_name' | 'sort_order'>>): Promise<void> {
  const { error } = await supabase.from('reg_files').update(patch).eq('id', id)
  if (error) throw error
}

export async function deleteRegFile(f: Pick<RegFile, 'id' | 'storage_path'>): Promise<void> {
  const { error } = await supabase.from('reg_files').delete().eq('id', f.id)
  if (error) throw error
  await removeObjects([f.storage_path])
}

export async function getRegFileUrl(path: string, downloadAs?: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, 3600, downloadAs ? { download: downloadAs } : undefined)
  if (error) throw error
  return data.signedUrl
}

/** "Ban hành văn bản mới thay thế" — trả về id thư mục con mới ở ngăn 02. */
export async function supersedeRegFolder(folderId: string): Promise<string> {
  const { data, error } = await supabase.rpc('reg_supersede', { p_folder: folderId })
  if (error) throw error
  return data as string
}

/** Xuất bảng tổng hợp ra Excel. */
export async function exportRegSummary(rows: Record<string, string>[], fileName: string): Promise<void> {
  const XLSX = await import('xlsx')
  const ws = XLSX.utils.json_to_sheet(rows)
  const keys = rows[0] ? Object.keys(rows[0]) : []
  ws['!cols'] = keys.map(k => ({ wch: Math.min(60, Math.max(k.length, ...rows.map(r => (r[k] ?? '').length)) + 2) }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Tong hop van ban')
  XLSX.writeFile(wb, fileName)
}
