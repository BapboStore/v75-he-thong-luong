/**
 * Thanh chốt bảng chấm công tháng (migration 065): đơn vị xác nhận + phòng TCHC
 * xác nhận. Có 1 bên xác nhận là lưới ngày bị khoá; đủ 2 bên mới tổng hợp/tính lương.
 */
import { useState } from 'react'
import { CheckCircle2, Circle, Lock, LockOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { confirmAttendanceClose, reopenAttendanceClose, type AttendanceMonthClose } from '@/lib/api'
import { cn, errorText } from '@/lib/utils'

const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' })

export function AttendanceCloseBar({ deptId, monthYear, close, role, userId, dirty, onChanged, onError }: {
  deptId: string; monthYear: string; close: AttendanceMonthClose | null
  role: string; userId: string | undefined; dirty: boolean
  onChanged: () => Promise<void> | void; onError: (m: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const isAdmin = role === 'admin_luong' || role === 'admin_he_thong'
  const unit = close?.unit_at ?? null
  const tchc = close?.tchc_at ?? null
  const mmyyyy = `${monthYear.slice(5)}/${monthYear.slice(0, 4)}`

  const run = async (f: () => Promise<void>) => {
    setBusy(true); onError(null)
    try { await f(); await onChanged() } catch (e) { onError(errorText(e, 'Không thực hiện được.')) } finally { setBusy(false) }
  }
  const confirmSide = (side: 'unit' | 'tchc') => {
    if (dirty) { onError('Còn ô chưa lưu — bấm Lưu trước khi xác nhận.'); return }
    let note: string | undefined
    if (side === 'unit' && isAdmin) {
      const v = window.prompt('Xác nhận thay đơn vị: ghi căn cứ (bản giấy đã ký, người ký, ngày ký)')
      if (!v?.trim()) return
      note = v.trim()
    } else if (!window.confirm(`Xác nhận bảng chấm công tháng ${mmyyyy} đã đúng? Sau khi xác nhận không sửa được nữa.`)) return
    run(() => confirmAttendanceClose(deptId, monthYear, side, note))
  }
  const reopen = () => {
    const v = window.prompt('Mở lại sẽ xoá xác nhận của cả hai bên. Lý do mở lại:')
    if (v?.trim()) run(() => reopenAttendanceClose(deptId, monthYear, v.trim()))
  }

  const side = (label: string, at: string | null) => (
    <span className={cn('inline-flex items-center gap-1.5', at ? 'text-green-700 dark:text-green-400' : 'text-muted-foreground')}>
      {at ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
      {label}: {at ? `đã xác nhận ${when(at)}` : 'chưa xác nhận'}
    </span>
  )
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border bg-card p-3 text-sm">
      <strong className="inline-flex items-center gap-1.5">
        {unit && tchc ? <Lock className="h-4 w-4 text-green-600" /> : <LockOpen className="h-4 w-4 text-amber-600" />}
        {unit && tchc ? `Đã chốt công ${mmyyyy}` : `Chưa chốt công ${mmyyyy}`}
      </strong>
      {side('Đơn vị', unit)}
      {side('Phòng TCHC', tchc)}
      {close?.unit_note && <span className="text-xs text-muted-foreground">Căn cứ: {close.unit_note}</span>}
      {!unit && !tchc && close?.reopen_reason && <span className="text-xs text-amber-700 dark:text-amber-400">Đã mở lại: {close.reopen_reason}</span>}
      <span className="ml-auto flex flex-wrap gap-2">
        {!unit && (role === 'truong_phong' || isAdmin) && (
          <Button size="sm" variant="outline" disabled={busy || (!!close?.tchc_by && close.tchc_by === userId)} onClick={() => confirmSide('unit')}>
            {isAdmin ? 'Xác nhận thay đơn vị' : 'Đơn vị xác nhận'}
          </Button>
        )}
        {!tchc && isAdmin && (
          <Button size="sm" disabled={busy || (!!close?.unit_by && close.unit_by === userId)} onClick={() => confirmSide('tchc')}
            title={close?.unit_by && close.unit_by === userId ? 'Hai bên phải do hai người khác nhau xác nhận' : undefined}>
            TCHC xác nhận
          </Button>
        )}
        {(unit || tchc) && isAdmin && <Button size="sm" variant="outline" disabled={busy} onClick={reopen}>Mở lại</Button>}
      </span>
    </div>
  )
}
