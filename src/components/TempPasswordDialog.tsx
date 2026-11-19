import { useState } from 'react'
import { Copy, KeyRound, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { printHtml } from '@/lib/printDoc'
import {
  buildPasswordSlipsHtml, passwordsAsText, PASSWORD_SLIPS_CSS, type IssuedPassword,
} from '@/lib/tempPasswordSlips'

/** Hiển thị MK tạm vừa cấp — CHỈ MỘT LẦN (hệ thống không lưu bản rõ). */
export function TempPasswordDialog({ rows, onClose }: { rows: IssuedPassword[] | null; onClose: () => void }) {
  const [done, setDone] = useState(false)
  const [copied, setCopied] = useState(false)
  const open = rows !== null && rows.length > 0

  const close = () => {
    if (!done && !confirm('Bạn CHƯA in hoặc sao chép mật khẩu. Đóng lại sẽ không xem lại được (phải cấp lại). Vẫn đóng?')) return
    setDone(false); setCopied(false); onClose()
  }
  const print = () => {
    if (!rows) return
    printHtml({ title: 'Phiếu cấp mật khẩu V75', body: buildPasswordSlipsHtml(rows), css: PASSWORD_SLIPS_CSS, margin: '8mm' })
    setDone(true)
  }
  const copy = async () => {
    if (!rows) return
    try { await navigator.clipboard.writeText(passwordsAsText(rows)); setCopied(true); setDone(true) } catch { /* trình duyệt chặn */ }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent onClose={close} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" /> Mật khẩu tạm đã cấp ({rows?.length ?? 0})
          </DialogTitle>
          <DialogDescription>
            Chỉ hiển thị <b>một lần</b>. In phiếu cắt rời giao tận tay, hoặc sao chép gửi riêng từng người.
            Lần đầu đăng nhập, người dùng bắt buộc đổi mật khẩu.
          </DialogDescription>
        </DialogHeader>
        <Alert variant="warning" className="py-2">
          <AlertDescription className="text-xs">
            Không gửi mật khẩu vào nhóm chat chung. Nếu lỡ đóng bảng này, chọn tài khoản đó và bấm cấp lại mật khẩu.
          </AlertDescription>
        </Alert>
        <div className="max-h-[50vh] overflow-auto rounded border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Họ tên</TableHead><TableHead>Phòng</TableHead><TableHead>CCCD</TableHead><TableHead>Mật khẩu tạm</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {(rows ?? []).map(r => (
                <TableRow key={r.user_id}>
                  <TableCell>{r.ho_ten ?? '—'}</TableCell>
                  <TableCell className="text-xs">{r.department ?? '—'}</TableCell>
                  <TableCell><code>{r.cccd}</code></TableCell>
                  <TableCell><code className="font-bold tracking-wider">{r.password}</code></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={copy}><Copy className="mr-1 h-4 w-4" />{copied ? 'Đã sao chép' : 'Sao chép'}</Button>
          <Button onClick={print}><Printer className="mr-1 h-4 w-4" />In phiếu</Button>
          <Button variant="secondary" onClick={close}>Đóng</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
