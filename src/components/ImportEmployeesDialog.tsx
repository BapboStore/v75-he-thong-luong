/**
 * V75 — Dialog import nhân viên hàng loạt từ Excel (v0.16.0).
 *
 * Luồng: Tải file mẫu → chọn file .xlsx → parse + validate client-side →
 * bảng preview từng dòng (Mới / Đã có / Lỗi) → chọn chế độ với CCCD đã có
 * (bỏ qua — mặc định — hoặc cập nhật đè) → Import các dòng hợp lệ.
 *
 * Thư viện xlsx được tải ĐỘNG qua import('@/lib/importEmployees') để không
 * phình bundle trang Nhân viên.
 */
import { useRef, useState } from 'react'
import { Download, FileSpreadsheet, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { importEmployeesBulk, listEmployeeCccds, type BulkImportResult } from '@/lib/api'
import type { Department, SalaryGrade } from '@/lib/types'
import type { ImportRowResult } from '@/lib/importEmployees'

interface Props {
  open: boolean
  onClose: () => void
  /** Gọi sau khi import thành công để trang cha reload danh sách. */
  onImported: () => void
  grades: SalaryGrade[]
  departments: Department[]
}

type Mode = 'skip' | 'update'

export function ImportEmployeesDialog({ open, onClose, onImported, grades, departments }: Props) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [rows, setRows] = useState<ImportRowResult[]>([])
  const [existingByCccd, setExistingByCccd] = useState<Map<string, string>>(new Map())
  const [mode, setMode] = useState<Mode>('skip')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<BulkImportResult | null>(null)

  const reset = () => {
    setFileName(null); setRows([]); setError(null); setResult(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  const closeAll = () => { reset(); onClose() }

  const onDownloadTemplate = async () => {
    setError(null)
    try {
      const { downloadEmployeeImportTemplate } = await import('@/lib/importEmployees')
      downloadEmployeeImportTemplate(grades, departments)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tạo được file mẫu.')
    }
  }

  const onPickFile = async (f: File | undefined) => {
    if (!f) return
    setBusy('Đang đọc file…'); setError(null); setResult(null); setRows([])
    try {
      const [{ parseEmployeeImportFile }, existing, buffer] = await Promise.all([
        import('@/lib/importEmployees'),
        listEmployeeCccds(),
        f.arrayBuffer(),
      ])
      const parsed = parseEmployeeImportFile(buffer, grades, departments, existing)
      setExistingByCccd(existing)
      setRows(parsed.rows)
      setFileName(f.name)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đọc được file Excel.')
      reset()
    } finally {
      setBusy(null)
    }
  }

  const validNew = rows.filter(r => r.payload && !r.existed)
  const validExisting = rows.filter(r => r.payload && r.existed)
  const invalid = rows.filter(r => !r.payload)
  const toWrite = mode === 'skip'
    ? validNew
    : [...validNew, ...validExisting]

  const onImport = async () => {
    if (toWrite.length === 0) return
    setBusy(`Đang ghi ${toWrite.length} dòng…`); setError(null)
    try {
      const res = await importEmployeesBulk(
        toWrite.map(r => r.payload!),
        mode,
        existingByCccd,
      )
      // mode 'skip': dòng existed đã bị loại trước khi gửi → cộng vào skipped
      if (mode === 'skip') res.skipped += validExisting.length
      setResult(res)
      onImported()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import thất bại.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) closeAll() }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" /> Nhập nhân viên từ Excel
          </DialogTitle>
          <DialogDescription>
            CCCD là khoá định danh; ngạch–bậc tham chiếu salary_grades (RULE-02).
            Tải file mẫu, điền dữ liệu rồi chọn file để kiểm tra trước khi ghi.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <Alert variant="destructive">
            <AlertTitle>Lỗi</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {result ? (
          <Alert>
            <AlertTitle>Import hoàn tất</AlertTitle>
            <AlertDescription>
              Thêm mới <b>{result.inserted}</b> · Cập nhật <b>{result.updated}</b> · Bỏ qua{' '}
              <b>{result.skipped}</b>{invalid.length > 0 ? <> · Dòng lỗi không ghi <b>{invalid.length}</b></> : null}.
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" onClick={onDownloadTemplate}>
                <Download className="h-4 w-4 mr-1" /> Tải file mẫu
              </Button>
              <Button type="button" onClick={() => fileRef.current?.click()} disabled={!!busy}>
                <Upload className="h-4 w-4 mr-1" /> Chọn file Excel
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={e => onPickFile(e.target.files?.[0])}
              />
              {fileName && <span className="text-sm text-muted-foreground">{fileName}</span>}
              {busy && <span className="text-sm text-primary">{busy}</span>}
            </div>

            {rows.length > 0 && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant="success">Mới: {validNew.length}</Badge>
                  <Badge variant="warning">CCCD đã có: {validExisting.length}</Badge>
                  <Badge variant={invalid.length > 0 ? 'destructive' : 'outline'}>Lỗi: {invalid.length}</Badge>
                </div>

                {validExisting.length > 0 && (
                  <div className="flex flex-wrap items-center gap-4 rounded-md border p-3 text-sm">
                    <span className="font-medium">Với {validExisting.length} CCCD đã tồn tại:</span>
                    <label className="flex items-center gap-1.5">
                      <input type="radio" checked={mode === 'skip'} onChange={() => setMode('skip')} />
                      Bỏ qua (an toàn)
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="radio" checked={mode === 'update'} onChange={() => setMode('update')} />
                      Cập nhật đè theo file
                    </label>
                  </div>
                )}

                <div className="max-h-72 overflow-y-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Dòng</TableHead>
                        <TableHead>CCCD</TableHead>
                        <TableHead>Họ tên</TableHead>
                        <TableHead>Kết quả kiểm tra</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map(r => (
                        <TableRow key={r.rowNumber}>
                          <TableCell>{r.rowNumber}</TableCell>
                          <TableCell className="font-mono text-xs">{r.cccd || '—'}</TableCell>
                          <TableCell>{r.ho_ten || '—'}</TableCell>
                          <TableCell>
                            {r.payload ? (
                              r.existed
                                ? <Badge variant="warning">Đã có — sẽ {mode === 'skip' ? 'bỏ qua' : 'cập nhật đè'}</Badge>
                                : <Badge variant="success">Hợp lệ — thêm mới</Badge>
                            ) : (
                              <span className="text-xs text-destructive">{r.errors.join(' ')}</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={closeAll}>
            {result ? 'Đóng' : 'Huỷ'}
          </Button>
          {!result && (
            <Button type="button" onClick={onImport} disabled={!!busy || toWrite.length === 0}>
              {busy ?? `Import ${toWrite.length} dòng hợp lệ`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
