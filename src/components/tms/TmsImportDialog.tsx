/**
 * TMS — Dialog nhập Excel (xe / bằng lái) — v0.43.
 * Bước: tải mẫu → chọn file → xem dòng hợp lệ/lỗi → nhập. Lỗi DB từng dòng
 * (trùng biển số, sai đội…) không dừng cả lô.
 */
import { useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import type { ParsedRow } from '@/lib/tmsImport'
import { errorText } from '@/lib/utils'

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description: string
  onDownloadTemplate: () => Promise<void>
  parseFile: (file: File) => Promise<ParsedRow[]>
  apply: (payloads: Record<string, unknown>[]) => Promise<{ ok: number; errors: { code: string; message: string }[] }>
  onDone: () => void
}

export function TmsImportDialog(p: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [rows, setRows] = useState<ParsedRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ ok: number; errors: { code: string; message: string }[] } | null>(null)

  const reset = () => { setRows(null); setResult(null); setError(null); if (fileRef.current) fileRef.current.value = '' }
  const close = () => { reset(); p.onOpenChange(false) }

  const onFile = async (f: File | undefined) => {
    if (!f) return
    setBusy(true); setError(null); setResult(null)
    try { setRows(await p.parseFile(f)) } catch (e) { setError(errorText(e, 'Không đọc được file.')) }
    finally { setBusy(false) }
  }

  const valid = rows?.filter(r => r.payload) ?? []
  const invalid = rows?.filter(r => !r.payload) ?? []

  const onApply = async () => {
    setBusy(true); setError(null)
    try {
      const res = await p.apply(valid.map(r => r.payload!))
      setResult(res)
      p.onDone()
    } catch (e) { setError(errorText(e, 'Nhập thất bại.')) }
    finally { setBusy(false) }
  }

  return (
    <Dialog open={p.open} onOpenChange={o => { if (!o) close() }}>
      <DialogContent onClose={close}>
        <DialogHeader>
          <DialogTitle>{p.title}</DialogTitle>
          <DialogDescription>{p.description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy}
              onClick={() => p.onDownloadTemplate().catch(e => setError(errorText(e, 'Không tạo được file mẫu.')))}>
              <Download className="mr-1 h-4 w-4" /> Tải file mẫu
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload className="mr-1 h-4 w-4" /> Chọn file Excel
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden"
              onChange={e => onFile(e.target.files?.[0])} />
          </div>

          {rows && !result && (
            <div className="space-y-2 text-sm">
              <div className="flex gap-2">
                <Badge variant="success">{valid.length} dòng hợp lệ</Badge>
                {invalid.length > 0 && <Badge variant="destructive">{invalid.length} dòng lỗi</Badge>}
              </div>
              {invalid.length > 0 && (
                <ul className="max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-destructive">
                  {invalid.map(r => <li key={r.rowNumber}>Dòng {r.rowNumber} ({r.code || '?'}): {r.errors.join('; ')}</li>)}
                </ul>
              )}
            </div>
          )}

          {result && (
            <div className="space-y-2 text-sm">
              <Badge variant="success">Đã lưu {result.ok} dòng</Badge>
              {result.errors.length > 0 && (
                <ul className="max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-destructive">
                  {result.errors.map((e, i) => <li key={i}>{e.code}: {e.message}</li>)}
                </ul>
              )}
            </div>
          )}

          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>Đóng</Button>
          {rows && !result && (
            <Button disabled={busy || valid.length === 0} onClick={onApply}>
              {busy ? 'Đang nhập…' : `Nhập ${valid.length} dòng`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
