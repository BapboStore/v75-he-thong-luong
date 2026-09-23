/**
 * /mia-payment — Thanh toán Mia (Module 7, v0.29, migration 026).
 *
 * Số hoá 4 biểu mẫu giấy hiện dùng của Đội xe Mia thành 1 "đợt thanh
 * toán" gồm 3 bảng kê con (xăng dầu / phí cầu đường / lưu đêm) + tab
 * "Giấy đề nghị thanh toán" tự tổng hợp (không cho gõ tay số tiền được
 * lĩnh). Mỗi dòng bảng kê có nút đính kèm hoá đơn PDF/XML — xem
 * src/lib/invoiceExtract.ts để biết phương án bóc tách dữ liệu.
 *
 * - Mọi NV: tạo/sửa đợt khi còn nháp hoặc bị từ chối, nộp đợt, xem
 *   lịch sử đợt của mình.
 * - Trưởng phòng / admin_luong / admin_he_thong: tab "Chờ duyệt".
 * - admin_luong / admin_he_thong (Kế toán): tab "Chờ thanh toán" — đánh
 *   dấu đã trả sau khi đã chuyển khoản/chi tiền mặt ngoài hệ thống.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Banknote, Check, FileDown, FileSpreadsheet, FileText, Fuel, Loader2, Paperclip, Plus,
  Printer, Route, RotateCw, Send, Trash2, Upload, X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { useAuth } from '@/contexts/AuthContext'
import { fmtVND } from '@/lib/utils'
import { ORG } from '@/lib/org'
import { soTienBangChu } from '@/lib/vnWords'
import {
  exportFuelPdfWithInvoices, exportFuelWordWithInvoices, exportHtmlToWord, exportMiaElementToPdf, exportMiaExcelStyled,
  printFuelWithInvoices, printMiaElement, type InvoiceAppendixFile, type MiaExcelSpec,
} from '@/lib/miaExport'
import { extractInvoiceData, type ExtractedInvoiceData } from '@/lib/invoiceExtract'
import { aggregateVetcByMonth, parseVetcExport, type VetcMonthAggregate, type VetcParseResult } from '@/lib/vetcImport'
import {
  createMiaBatch, createMiaFuelItem, createMiaOvernightItem, createMiaTollItem,
  decideMiaBatch, deleteMiaBatch, deleteMiaFuelItem, deleteMiaInvoiceFile,
  deleteMiaOvernightItem, deleteMiaTollItem, fetchMiaBatchTotals, getMiaInvoiceUrl,
  listApprovedMiaBatches, listMiaFuelItems, listMiaInvoiceFiles, listMiaOvernightItems,
  listMiaTollItems, listMyMiaBatches, listPendingMiaBatches, markMiaBatchPaid,
  saveMiaInvoiceFile, submitMiaBatch, updateMiaBatch, updateMiaFuelItem,
  updateMiaOvernightItem, updateMiaTollItem, uploadMiaInvoiceFile,
  type MiaBatchInput, type MiaFuelItemInput, type MiaOvernightItemInput, type MiaTollItemInput,
} from '@/lib/api'
import {
  MIA_HINH_THUC_LABEL, MIA_STATUS_LABEL,
  type MiaBatchStatus, type MiaBatchTotals, type MiaFuelItem, type MiaHinhThucTT,
  type MiaInvoiceFile, type MiaInvoiceItemTable, type MiaOvernightItem,
  type MiaPaymentBatch, type MiaTollItem,
} from '@/lib/types'

function fmtDate(iso: string | null): string {
  if (!iso) return '—'
  return new Date(iso + 'T00:00:00').toLocaleDateString('vi-VN')
}

function StatusBadge({ status }: { status: MiaBatchStatus }) {
  const variant: 'secondary' | 'warning' | 'success' | 'destructive' = (
    status === 'draft' ? 'secondary' :
    status === 'pending' ? 'warning' :
    status === 'approved' ? 'success' :
    status === 'rejected' ? 'destructive' : 'success'
  )
  return <Badge variant={variant}>{MIA_STATUS_LABEL[status]}</Badge>
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function todayVn(): string {
  const d = new Date()
  return `Hà Nội, ngày ${d.getDate()} tháng ${d.getMonth() + 1} năm ${d.getFullYear()}`
}

/** Đọc nội dung 1 file hoá đơn đính kèm qua signed URL — dùng để gộp phụ lục PDF/In bảng kê Xăng dầu. */
async function fetchInvoiceBlob(storagePath: string): Promise<Blob> {
  const url = await getMiaInvoiceUrl(storagePath)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Không tải được file đính kèm (HTTP ${res.status}).`)
  return res.blob()
}

// ─── In bảng kê ra PDF — dùng chung khung xem trước cho cả 3 bảng kê ─────────

function PrintPreviewDialog({ title, fileName, orientation = 'landscape', onClose, onExportExcel, onExportWord, invoiceAppendix, children }: {
  title: string
  fileName: string
  orientation?: 'portrait' | 'landscape'
  onClose: () => void
  /** Tuỳ chọn — mỗi tab tự dựng dữ liệu Excel/Word riêng từ đúng số liệu đang có (không đọc lại DOM). */
  onExportExcel?: () => void
  /** Fuel truyền hàm async (gộp hoá đơn đính kèm vào Word) — các tab khác có thể trả về đồng bộ. */
  onExportWord?: () => void | Promise<void>
  /** CHỈ bảng kê Xăng dầu truyền vào — gộp thêm hoá đơn đính kèm làm phụ lục PDF/In (xem miaExport.ts). */
  invoiceAppendix?: { files: InvoiceAppendixFile[] }
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onExportPdf = async () => {
    if (!ref.current) return
    setBusy(true); setError(null)
    try {
      // Chụp qua bản sao không giới hạn khổ/cuộn của Dialog — xem giải thích trong miaExport.ts.
      if (invoiceAppendix) {
        await exportFuelPdfWithInvoices({
          source: ref.current, fileName, title, orientation,
          invoiceFiles: invoiceAppendix.files, fetchBlob: fetchInvoiceBlob,
        })
      } else {
        await exportMiaElementToPdf({ source: ref.current, fileName, title, orientation })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không xuất được PDF.')
    } finally {
      setBusy(false)
    }
  }

  const onPrint = async () => {
    if (!ref.current) return
    if (invoiceAppendix) {
      setBusy(true); setError(null)
      try {
        await printFuelWithInvoices(ref.current, orientation, invoiceAppendix.files, fetchInvoiceBlob)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không in được.')
      } finally {
        setBusy(false)
      }
    } else {
      printMiaElement(ref.current, orientation)
    }
  }

  const onExportWordClick = async () => {
    if (!onExportWord) return
    setBusy(true); setError(null)
    try {
      await onExportWord()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không xuất được Word.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-5xl">
        <DialogHeader className="print:hidden">
          <DialogTitle className="flex items-center gap-2"><Printer className="h-5 w-5 text-primary" /> {title}</DialogTitle>
          <DialogDescription>
            Xem trước bảng kê theo đúng mẫu giấy (khổ A4) — tải PDF/Word/Excel hoặc in trực tiếp.
            {invoiceAppendix && invoiceAppendix.files.length > 0 && (
              <> {'Tải PDF/Word/In sẽ gộp thêm '}{invoiceAppendix.files.length}{' hoá đơn đính kèm làm phụ lục.'}</>
            )}
          </DialogDescription>
        </DialogHeader>
        {error && <Alert variant="destructive" className="print:hidden"><AlertDescription>{error}</AlertDescription></Alert>}
        <div ref={ref} className="theme-light bg-white text-black p-4 rounded-md border overflow-x-auto">
          {children}
        </div>
        <DialogFooter className="print:hidden flex-wrap">
          <Button variant="outline" onClick={onClose}>Đóng</Button>
          {onExportExcel && (
            <Button variant="secondary" onClick={onExportExcel}><FileSpreadsheet className="mr-1.5 h-4 w-4" /> Tải Excel</Button>
          )}
          {onExportWord && (
            <Button variant="secondary" onClick={() => void onExportWordClick()} disabled={busy}><FileText className="mr-1.5 h-4 w-4" /> Tải Word</Button>
          )}
          <Button variant="secondary" onClick={() => void onPrint()} disabled={busy}><Printer className="mr-1.5 h-4 w-4" /> In</Button>
          <Button onClick={onExportPdf} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileDown className="mr-1.5 h-4 w-4" />}
            {busy ? 'Đang xuất…' : 'Tải PDF'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Khối tiêu đề đơn vị + mẫu số dùng chung cho 3 bảng kê in. */
function PrintLetterhead({ maSo, banHanh, doi }: { maSo?: string; banHanh?: string; doi: string | null }) {
  return (
    <div className="flex items-start justify-between mb-2 text-xs">
      <div>
        <div className="font-bold uppercase text-sm">{ORG.name}</div>
        <div className="uppercase">Đội {doi || 'Mia'}</div>
        <div>Mã đơn vị: 3005700</div>
      </div>
      {maSo && (
        <div className="text-right">
          <div className="font-semibold">{maSo}</div>
          {banHanh && <div className="max-w-[220px]">{banHanh}</div>}
        </div>
      )}
    </div>
  )
}

/** Khối thông tin lái xe/xe dùng chung. */
function PrintDriverInfo({ batch }: { batch: MiaPaymentBatch }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 mb-3 text-xs">
      <div>Họ và tên lái xe (người mua): <b>{batch.employee_name}</b></div>
      <div>Giấy đi đường số: {batch.gddd_so || '—'}</div>
      <div>Đội: {batch.doi || '—'}</div>
      <div>Mia đợt: {batch.mia_dot}</div>
      <div>Mác xe: {batch.mac_xe || '—'}</div>
      <div>Biển số: {batch.bien_so || '—'}</div>
    </div>
  )
}

/** Khối ký tên cuối bảng kê dùng chung. */
function PrintSignBlock({ name }: { name: string | null }) {
  return (
    <div className="flex justify-end mt-6 text-xs">
      <div className="text-center">
        <div>{todayVn()}</div>
        <div className="font-semibold mt-1">Lái xe</div>
        <div className="italic">(Ký, ghi rõ họ và tên)</div>
        <div className="mt-14 font-medium">{name}</div>
      </div>
    </div>
  )
}

const thPrint = 'border border-black p-1 bg-gray-100'
const tdPrint = 'border border-black p-1'

function FuelPrintContent({ batch, items }: { batch: MiaPaymentBatch; items: MiaFuelItem[] }) {
  const total = items.reduce((s, i) => s + Number(i.tong_cong || 0), 0)
  return (
    <div>
      <PrintLetterhead
        maSo="Mẫu số C24 - HD"
        banHanh="(Ban hành theo Thông tư 107/2017/TT-BTC ngày 10/10/2017 của Bộ trưởng Bộ Tài chính)"
        doi={batch.doi}
      />
      <div className="text-center font-bold text-base mb-0.5">BẢNG KÊ MUA HÀNG</div>
      <div className="text-center text-sm mb-0.5">Hoá đơn Xăng, Dầu phục vụ MIA</div>
      <div className="text-center text-xs mb-3">Từ ngày {fmtDate(batch.tu_ngay)} đến ngày {fmtDate(batch.den_ngay)}</div>
      <PrintDriverInfo batch={batch} />
      <table className="w-full border-collapse text-xs">
        <thead><tr>
          <th className={thPrint}>STT</th><th className={thPrint}>Số hoá đơn</th><th className={thPrint}>Ngày</th>
          <th className={thPrint}>Tên đơn vị bán</th><th className={thPrint}>Số lượng (lít)</th>
          <th className={thPrint}>Thuế GTGT</th><th className={thPrint}>Tổng cộng</th>
        </tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.id}>
              <td className={`${tdPrint} text-center`}>{i + 1}</td>
              <td className={tdPrint}>{it.so_hoa_don || ''}</td>
              <td className={tdPrint}>{fmtDate(it.ngay)}</td>
              <td className={tdPrint}>{it.don_vi_ban || ''}</td>
              <td className={`${tdPrint} text-right`}>{it.so_luong_lit ?? ''}</td>
              <td className={`${tdPrint} text-right`}>{it.thue_gtgt ? fmtVND(it.thue_gtgt) : ''}</td>
              <td className={`${tdPrint} text-right`}>{fmtVND(it.tong_cong)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className={`${tdPrint} text-center`} colSpan={6}>Tổng cộng</td>
            <td className={`${tdPrint} text-right`}>{fmtVND(total)}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-2 text-xs">Tổng số tiền (viết bằng chữ): <i>{soTienBangChu(total)}</i></div>
      <div className="text-xs">Kèm theo: {items.length} hoá đơn.</div>
      <PrintSignBlock name={batch.employee_name} />
    </div>
  )
}

function TollPrintContent({ batch, items }: { batch: MiaPaymentBatch; items: MiaTollItem[] }) {
  const total = items.reduce((s, i) => s + Number(i.tong_tien || 0), 0)
  const totalSlEtc = items.reduce((s, i) => s + Number(i.ve_etc_sl || 0), 0)
  const totalTienEtc = items.reduce((s, i) => s + Number(i.ve_etc_tien || 0), 0)
  const totalSlGiay = items.reduce((s, i) => s + Number(i.ve_giay_sl || 0), 0)
  const totalTienGiay = items.reduce((s, i) => s + Number(i.ve_giay_tien || 0), 0)
  return (
    <div>
      <PrintLetterhead doi={batch.doi} />
      <div className="text-center font-bold text-base mb-0.5">BẢNG KÊ PHÍ CẦU ĐƯỜNG</div>
      <div className="text-center text-xs mb-3">(từ {fmtDate(batch.tu_ngay)} đến {fmtDate(batch.den_ngay)})</div>
      <PrintDriverInfo batch={batch} />
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr>
            <th className={thPrint} rowSpan={2}>TT</th><th className={thPrint} rowSpan={2}>Số lệnh</th>
            <th className={thPrint} rowSpan={2}>Tháng thực hiện</th><th className={thPrint} rowSpan={2}>Tuyến đường hoạt động</th>
            <th className={thPrint} colSpan={2}>Vé ETC</th><th className={thPrint} colSpan={2}>Vé giấy</th>
            <th className={thPrint} rowSpan={2}>Tổng tiền (đồng)</th>
          </tr>
          <tr>
            <th className={thPrint}>Số lượng (vé)</th><th className={thPrint}>Số tiền (đồng)</th>
            <th className={thPrint}>Số lượng (vé)</th><th className={thPrint}>Số tiền (đồng)</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.id}>
              <td className={`${tdPrint} text-center`}>{i + 1}</td>
              <td className={tdPrint}>{it.so_lenh || ''}</td>
              <td className={tdPrint}>{it.thang_thuc_hien || ''}</td>
              <td className={tdPrint}>{it.tuyen_duong || ''}</td>
              <td className={`${tdPrint} text-right`}>{it.ve_etc_sl ?? ''}</td>
              <td className={`${tdPrint} text-right`}>{it.ve_etc_tien ? fmtVND(it.ve_etc_tien) : ''}</td>
              <td className={`${tdPrint} text-right`}>{it.ve_giay_sl ?? ''}</td>
              <td className={`${tdPrint} text-right`}>{it.ve_giay_tien ? fmtVND(it.ve_giay_tien) : ''}</td>
              <td className={`${tdPrint} text-right`}>{fmtVND(it.tong_tien)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className={`${tdPrint} text-center`} colSpan={4}>Tổng cộng</td>
            <td className={`${tdPrint} text-right`}>{totalSlEtc || ''}</td>
            <td className={`${tdPrint} text-right`}>{fmtVND(totalTienEtc)}</td>
            <td className={`${tdPrint} text-right`}>{totalSlGiay || ''}</td>
            <td className={`${tdPrint} text-right`}>{fmtVND(totalTienGiay)}</td>
            <td className={`${tdPrint} text-right`}>{fmtVND(total)}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-2 text-xs">Tổng số tiền (viết bằng chữ): <i>{soTienBangChu(total)}</i></div>
      <div className="text-xs">Kèm theo: {items.length} vé (hoá đơn).</div>
      <PrintSignBlock name={batch.employee_name} />
    </div>
  )
}

function OvernightPrintContent({ batch, items }: { batch: MiaPaymentBatch; items: MiaOvernightItem[] }) {
  const total = items.reduce((s, i) => s + Number(i.tong_tien || 0), 0)
  return (
    <div>
      <PrintLetterhead
        maSo="Mẫu số: C17-HD"
        banHanh="(Ban hành kèm theo thông tư 107/2017/TT-BTC ngày 10/10/2017 của Bộ trưởng Bộ Tài chính)"
        doi={batch.doi}
      />
      <div className="text-center font-bold text-base mb-0.5">BẢNG KÊ THANH TOÁN LƯU ĐÊM MIA ĐỢT {batch.mia_dot}</div>
      <div className="text-center text-xs mb-3">(từ {fmtDate(batch.tu_ngay)} đến {fmtDate(batch.den_ngay)})</div>
      <table className="w-full border-collapse text-xs">
        <thead><tr>
          <th className={thPrint}>TT</th><th className={thPrint}>Họ và tên lái xe</th><th className={thPrint}>GĐĐ số</th>
          <th className={thPrint}>Loại xe</th><th className={thPrint}>Biển số đăng ký</th><th className={thPrint}>Nơi công tác</th>
          <th className={thPrint}>Từ ngày</th><th className={thPrint}>Đến ngày</th><th className={thPrint}>Tổng số đêm</th>
          <th className={thPrint}>Phụ cấp lưu trú (đồng/đêm)</th><th className={thPrint}>Tổng số tiền (đồng)</th>
        </tr></thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={it.id}>
              <td className={`${tdPrint} text-center`}>{i + 1}</td>
              <td className={tdPrint}>{batch.employee_name}</td>
              <td className={tdPrint}>{batch.gddd_so || ''}</td>
              <td className={tdPrint}>{batch.mac_xe || ''}</td>
              <td className={tdPrint}>{batch.bien_so || ''}</td>
              <td className={tdPrint}>{it.noi_cong_tac || ''}</td>
              <td className={tdPrint}>{fmtDate(it.tu_ngay)}</td>
              <td className={tdPrint}>{fmtDate(it.den_ngay)}</td>
              <td className={`${tdPrint} text-right`}>{it.so_dem}</td>
              <td className={`${tdPrint} text-right`}>{fmtVND(it.phu_cap_dem)}</td>
              <td className={`${tdPrint} text-right`}>{fmtVND(it.tong_tien)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className={`${tdPrint} text-center`} colSpan={10}>Tổng cộng</td>
            <td className={`${tdPrint} text-right`}>{fmtVND(total)}</td>
          </tr>
        </tbody>
      </table>
      <div className="mt-2 text-xs">Tổng số tiền (viết bằng chữ): <i>{soTienBangChu(total)}</i></div>
      <PrintSignBlock name={batch.employee_name} />
    </div>
  )
}

// ─── Dựng dữ liệu Excel/Word từ cùng số liệu bảng kê (dùng chung nút Tải PDF/Word/Excel) ──

function wordSignBlock(name: string | null): string {
  return `<p>&nbsp;</p><table style="border:none;width:100%"><colgroup><col style="width:60%"><col style="width:40%"></colgroup><tr>
    <td style="border:none;width:60%"></td>
    <td style="border:none;text-align:center">${todayVn()}<br/><b>Lái xe</b><br/><i>(Ký, ghi rõ họ và tên)</i>
    <br/><br/><br/><br/>${name ?? ''}</td></tr></table>`
}

function wordDriverInfo(batch: MiaPaymentBatch): string {
  return `<p>Họ tên lái xe (người mua): <b>${batch.employee_name ?? ''}</b> — Giấy đi đường số: ${batch.gddd_so ?? ''}<br/>
    Đội: ${batch.doi ?? ''} — Mia đợt: ${batch.mia_dot}<br/>Mác xe: ${batch.mac_xe ?? ''} — Biển số: ${batch.bien_so ?? ''}</p>`
}

function fuelToExcel(batch: MiaPaymentBatch, items: MiaFuelItem[]): MiaExcelSpec {
  const total = items.reduce((s, i) => s + Number(i.tong_cong || 0), 0)
  return {
    doi: `${ORG.name}\nĐội ${batch.doi || 'Mia'}`,
    maSo: 'Mẫu số C24-HD',
    banHanh: 'Ban hành theo TT 107/2017/TT-BTC ngày 10/10/2017',
    title: 'BẢNG KÊ MUA HÀNG',
    subtitle: `Hoá đơn Xăng, Dầu phục vụ MIA — Từ ngày ${fmtDate(batch.tu_ngay)} đến ngày ${fmtDate(batch.den_ngay)}`,
    metaLines: [
      ['Họ tên lái xe (người mua)', batch.employee_name ?? ''], ['Giấy đi đường số', batch.gddd_so ?? ''],
      ['Đội', batch.doi ?? ''], ['Mia đợt', batch.mia_dot],
      ['Mác xe', batch.mac_xe ?? ''], ['Biển số', batch.bien_so ?? ''],
    ],
    columns: [
      { header: 'STT', key: 'stt', width: 6, align: 'center' },
      { header: 'Ngày', key: 'ngay', width: 12, align: 'center' },
      { header: 'Số hoá đơn', key: 'so', width: 14 },
      { header: 'Đơn vị bán', key: 'dvb', width: 34 },
      { header: 'Số lượng (lít)', key: 'sl', width: 13, numFmt: '#,##0.00' },
      { header: 'Thuế GTGT', key: 'thue', width: 14, numFmt: '#,##0' },
      { header: 'Tổng cộng', key: 'tong', width: 16, numFmt: '#,##0' },
    ],
    rows: items.map((it, i) => ({ stt: i + 1, ngay: fmtDate(it.ngay), so: it.so_hoa_don ?? '', dvb: it.don_vi_ban ?? '', sl: it.so_luong_lit ?? '', thue: it.thue_gtgt ?? 0, tong: it.tong_cong })),
    totalLabelKey: 'stt', totalValueKey: 'tong', totalValue: total,
    soTienBangChu: soTienBangChu(total),
    ghiChu: `Kèm theo: ${items.length} hoá đơn.`,
    nguoiKy: batch.employee_name ?? '',
  }
}

function fuelToWordHtml(batch: MiaPaymentBatch, items: MiaFuelItem[]): string {
  const total = items.reduce((s, i) => s + Number(i.tong_cong || 0), 0)
  const rows = items.map((it, i) => `<tr>
    <td style="text-align:center">${i + 1}</td><td>${it.ngay ? fmtDate(it.ngay) : ''}</td><td>${it.so_hoa_don ?? ''}</td>
    <td>${it.don_vi_ban ?? ''}</td><td style="text-align:right">${it.so_luong_lit ?? ''}</td>
    <td style="text-align:right">${it.thue_gtgt ? fmtVND(it.thue_gtgt) : ''}</td><td style="text-align:right">${fmtVND(it.tong_cong)}</td>
  </tr>`).join('')
  return `<p><b>${ORG.name}</b><br/>Đội ${batch.doi || 'Mia'}</p>
    <h2 style="text-align:center">BẢNG KÊ MUA HÀNG</h2>
    <p style="text-align:center">Hoá đơn Xăng, Dầu phục vụ MIA<br/>Từ ngày ${fmtDate(batch.tu_ngay)} đến ngày ${fmtDate(batch.den_ngay)}</p>
    ${wordDriverInfo(batch)}
    <table><colgroup><col style="width:6%"><col style="width:10%"><col style="width:12%"><col style="width:30%"><col style="width:12%"><col style="width:14%"><col style="width:16%"></colgroup>
    <thead><tr><th>STT</th><th>Ngày</th><th>Số hoá đơn</th><th>Đơn vị bán</th><th>Số lượng (lít)</th><th>Thuế GTGT</th><th>Tổng cộng</th></tr></thead>
    <tbody>${rows}<tr><td colspan="6" style="text-align:center"><b>Tổng cộng</b></td><td style="text-align:right"><b>${fmtVND(total)}</b></td></tr></tbody></table>
    <p>Tổng số tiền (viết bằng chữ): <i>${soTienBangChu(total)}</i><br/>Kèm theo: ${items.length} hoá đơn.</p>
    ${wordSignBlock(batch.employee_name)}`
}

function tollToExcel(batch: MiaPaymentBatch, items: MiaTollItem[]): MiaExcelSpec {
  const total = items.reduce((s, i) => s + Number(i.tong_tien || 0), 0)
  return {
    doi: `${ORG.name}\nĐội ${batch.doi || 'Mia'}`,
    title: 'BẢNG KÊ PHÍ CẦU ĐƯỜNG',
    subtitle: `(từ ${fmtDate(batch.tu_ngay)} đến ${fmtDate(batch.den_ngay)})`,
    metaLines: [
      ['Họ tên lái xe (người mua)', batch.employee_name ?? ''], ['Giấy đi đường số', batch.gddd_so ?? ''],
      ['Đội', batch.doi ?? ''], ['Mia đợt', batch.mia_dot],
      ['Mác xe', batch.mac_xe ?? ''], ['Biển số', batch.bien_so ?? ''],
    ],
    columns: [
      { header: 'STT', key: 'stt', width: 5, align: 'center' },
      { header: 'Tháng', key: 'thang', width: 8, align: 'center' },
      { header: 'Số lệnh', key: 'solenh', width: 12 },
      { header: 'Tuyến đường', key: 'tuyen', width: 26 },
      { header: 'SL vé ETC', key: 'etcSl', width: 10, numFmt: '#,##0' },
      { header: 'Tiền vé ETC', key: 'etcTien', width: 14, numFmt: '#,##0' },
      { header: 'SL vé giấy', key: 'giaySl', width: 10, numFmt: '#,##0' },
      { header: 'Tiền vé giấy', key: 'giayTien', width: 14, numFmt: '#,##0' },
      { header: 'Tổng tiền', key: 'tong', width: 16, numFmt: '#,##0' },
    ],
    rows: items.map((it, i) => ({
      stt: i + 1, thang: it.thang_thuc_hien ? `Tháng ${it.thang_thuc_hien}` : '', solenh: it.so_lenh ?? '', tuyen: it.tuyen_duong ?? '',
      etcSl: it.ve_etc_sl ?? 0, etcTien: it.ve_etc_tien ?? 0, giaySl: it.ve_giay_sl ?? 0, giayTien: it.ve_giay_tien ?? 0, tong: it.tong_tien,
    })),
    totalLabelKey: 'stt', totalValueKey: 'tong', totalValue: total,
    soTienBangChu: soTienBangChu(total),
    ghiChu: `Kèm theo: ${items.length} vé (hoá đơn).`,
    nguoiKy: batch.employee_name ?? '',
  }
}

function tollToWordHtml(batch: MiaPaymentBatch, items: MiaTollItem[]): string {
  const total = items.reduce((s, i) => s + Number(i.tong_tien || 0), 0)
  const rows = items.map((it, i) => `<tr>
    <td style="text-align:center">${i + 1}</td><td>${it.thang_thuc_hien ?? ''}</td><td>${it.so_lenh ?? ''}</td><td>${it.tuyen_duong ?? ''}</td>
    <td style="text-align:right">${it.ve_etc_sl ?? ''}</td><td style="text-align:right">${it.ve_etc_tien ? fmtVND(it.ve_etc_tien) : ''}</td>
    <td style="text-align:right">${it.ve_giay_sl ?? ''}</td><td style="text-align:right">${it.ve_giay_tien ? fmtVND(it.ve_giay_tien) : ''}</td>
    <td style="text-align:right">${fmtVND(it.tong_tien)}</td></tr>`).join('')
  return `<p><b>${ORG.name}</b><br/>Đội ${batch.doi || 'Mia'}</p>
    <h2 style="text-align:center">BẢNG KÊ PHÍ CẦU ĐƯỜNG</h2>
    <p style="text-align:center">(từ ${fmtDate(batch.tu_ngay)} đến ${fmtDate(batch.den_ngay)})</p>
    ${wordDriverInfo(batch)}
    <table><colgroup><col style="width:5%"><col style="width:7%"><col style="width:10%"><col style="width:20%"><col style="width:8%"><col style="width:12%"><col style="width:8%"><col style="width:12%"><col style="width:18%"></colgroup>
    <thead><tr><th>STT</th><th>Tháng</th><th>Số lệnh</th><th>Tuyến đường</th><th>SL ETC</th><th>Tiền ETC</th><th>SL giấy</th><th>Tiền giấy</th><th>Tổng tiền</th></tr></thead>
    <tbody>${rows}<tr><td colspan="8" style="text-align:center"><b>Tổng cộng</b></td><td style="text-align:right"><b>${fmtVND(total)}</b></td></tr></tbody></table>
    <p>Tổng số tiền (viết bằng chữ): <i>${soTienBangChu(total)}</i><br/>Kèm theo: ${items.length} vé (hoá đơn).</p>
    ${wordSignBlock(batch.employee_name)}`
}

function overnightToExcel(batch: MiaPaymentBatch, items: MiaOvernightItem[]): MiaExcelSpec {
  const total = items.reduce((s, i) => s + Number(i.tong_tien || 0), 0)
  return {
    doi: `${ORG.name}\nĐội ${batch.doi || 'Mia'}`,
    maSo: 'Mẫu số C17-HD',
    banHanh: 'Ban hành kèm theo TT 107/2017/TT-BTC ngày 10/10/2017',
    title: `BẢNG KÊ THANH TOÁN LƯU ĐÊM MIA ĐỢT ${batch.mia_dot}`,
    subtitle: `(từ ${fmtDate(batch.tu_ngay)} đến ${fmtDate(batch.den_ngay)})`,
    metaLines: [
      ['Họ tên lái xe', batch.employee_name ?? ''], ['Giấy đi đường số', batch.gddd_so ?? ''],
      ['Loại xe', batch.mac_xe ?? ''], ['Biển số', batch.bien_so ?? ''],
    ],
    columns: [
      { header: 'TT', key: 'stt', width: 5, align: 'center' },
      { header: 'Nơi công tác', key: 'noi', width: 26 },
      { header: 'Từ ngày', key: 'tu', width: 12, align: 'center' },
      { header: 'Đến ngày', key: 'den', width: 12, align: 'center' },
      { header: 'Số đêm', key: 'dem', width: 9, numFmt: '#,##0.0' },
      { header: 'Phụ cấp/đêm', key: 'phucap', width: 14, numFmt: '#,##0' },
      { header: 'Tổng tiền', key: 'tong', width: 16, numFmt: '#,##0' },
    ],
    rows: items.map((it, i) => ({ stt: i + 1, noi: it.noi_cong_tac ?? '', tu: fmtDate(it.tu_ngay), den: fmtDate(it.den_ngay), dem: it.so_dem, phucap: it.phu_cap_dem, tong: it.tong_tien })),
    totalLabelKey: 'stt', totalValueKey: 'tong', totalValue: total,
    soTienBangChu: soTienBangChu(total),
    nguoiKy: batch.employee_name ?? '',
  }
}

function overnightToWordHtml(batch: MiaPaymentBatch, items: MiaOvernightItem[]): string {
  const total = items.reduce((s, i) => s + Number(i.tong_tien || 0), 0)
  const rows = items.map((it, i) => `<tr>
    <td style="text-align:center">${i + 1}</td><td>${batch.employee_name ?? ''}</td><td>${batch.gddd_so ?? ''}</td>
    <td>${batch.mac_xe ?? ''}</td><td>${batch.bien_so ?? ''}</td><td>${it.noi_cong_tac ?? ''}</td>
    <td>${it.tu_ngay ? fmtDate(it.tu_ngay) : ''}</td><td>${it.den_ngay ? fmtDate(it.den_ngay) : ''}</td>
    <td style="text-align:right">${it.so_dem}</td><td style="text-align:right">${fmtVND(it.phu_cap_dem)}</td>
    <td style="text-align:right">${fmtVND(it.tong_tien)}</td></tr>`).join('')
  return `<p><b>${ORG.name}</b><br/>Đội ${batch.doi || 'Mia'}</p>
    <h2 style="text-align:center">BẢNG KÊ THANH TOÁN LƯU ĐÊM MIA ĐỢT ${batch.mia_dot}</h2>
    <p style="text-align:center">(từ ${fmtDate(batch.tu_ngay)} đến ${fmtDate(batch.den_ngay)})</p>
    <table><colgroup><col style="width:4%"><col style="width:12%"><col style="width:8%"><col style="width:8%"><col style="width:8%"><col style="width:16%"><col style="width:8%"><col style="width:8%"><col style="width:6%"><col style="width:10%"><col style="width:12%"></colgroup>
    <thead><tr><th>TT</th><th>Họ và tên lái xe</th><th>GĐĐ số</th><th>Loại xe</th><th>Biển số</th><th>Nơi công tác</th>
    <th>Từ ngày</th><th>Đến ngày</th><th>Số đêm</th><th>Phụ cấp/đêm</th><th>Tổng tiền</th></tr></thead>
    <tbody>${rows}<tr><td colspan="10" style="text-align:center"><b>Tổng cộng</b></td><td style="text-align:right"><b>${fmtVND(total)}</b></td></tr></tbody></table>
    <p>Tổng số tiền (viết bằng chữ): <i>${soTienBangChu(total)}</i></p>
    ${wordSignBlock(batch.employee_name)}`
}

// ─── Đính kèm hoá đơn (PDF/XML) — dùng chung cho mọi dòng kê + cả đợt ────────

function AttachmentsDialog({
  batchId, itemTable, itemId, title, editable, files, onClose, onChanged, onApplyExtracted,
}: {
  batchId: string
  itemTable: MiaInvoiceItemTable
  itemId: string | null
  title: string
  editable: boolean
  files: MiaInvoiceFile[]
  onClose: () => void
  onChanged: () => void
  /** Nếu có: dữ liệu bóc tách được từ file TỰ ĐỘNG điền vào dòng đang mở dialog này, không cần bấm thêm. */
  onApplyExtracted?: (data: ExtractedInvoiceData) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastExtracted, setLastExtracted] = useState<ExtractedInvoiceData | null>(null)

  const onPick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true); setError(null); setLastExtracted(null)
    try {
      const ext = file.name.toLowerCase().endsWith('.xml') || file.name.toLowerCase().endsWith('.pdf')
      if (!ext) throw new Error('Chỉ nhận file PDF hoặc XML.')
      const [uploaded, extracted] = await Promise.all([
        uploadMiaInvoiceFile(batchId, file),
        extractInvoiceData(file).catch(() => null),
      ])
      await saveMiaInvoiceFile(batchId, itemTable, itemId, uploaded, extracted as unknown as Record<string, unknown> | null)
      if (extracted && (extracted.so_hoa_don || extracted.tong_cong || extracted.don_vi_ban)) {
        setLastExtracted(extracted)
        onApplyExtracted?.(extracted) // tự động điền vào dòng — không cần NV bấm thêm
      }
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được file.')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const onDelete = async (f: MiaInvoiceFile) => {
    if (!confirm(`Xoá file "${f.file_name}"?`)) return
    try {
      await deleteMiaInvoiceFile(f.id, f.storage_path)
      onChanged()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không xoá được file.')
    }
  }

  const onDownload = async (f: MiaInvoiceFile) => {
    try {
      const url = await getMiaInvoiceUrl(f.storage_path)
      window.open(url, '_blank', 'noopener')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không mở được file.')
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Paperclip className="h-5 w-5 text-primary" /> Hoá đơn / chứng từ đính kèm
          </DialogTitle>
          <DialogDescription>{title} — nhận file PDF hoặc XML, tối đa 15MB/file.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

          {lastExtracted && (
            <Alert variant="default" className="bg-primary/5 border-primary/30">
              <AlertTitle className="text-sm">
                {onApplyExtracted ? 'Đã tự động điền vào dòng từ file' : 'Đã đọc được dữ liệu từ file'} {lastExtracted.source === 'xml' ? 'XML' : 'PDF'}
                {lastExtracted.confidence === 'low' ? ' (độ tin cậy thấp — vui lòng xem lại)' : ''}
              </AlertTitle>
              <AlertDescription className="text-xs space-y-1">
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                  {lastExtracted.so_hoa_don && <div>Số HĐ: <b>{lastExtracted.so_hoa_don}</b></div>}
                  {lastExtracted.ngay && <div>Ngày: <b>{fmtDate(lastExtracted.ngay)}</b></div>}
                  {lastExtracted.don_vi_ban && <div className="col-span-2">Đơn vị bán: <b>{lastExtracted.don_vi_ban}</b></div>}
                  {lastExtracted.so_luong != null && <div>Số lượng: <b>{lastExtracted.so_luong} lít</b></div>}
                  {lastExtracted.thue_gtgt != null && <div>Thuế GTGT: <b>{fmtVND(lastExtracted.thue_gtgt)}</b></div>}
                  {lastExtracted.tong_cong != null && <div className="col-span-2">Tổng cộng: <b>{fmtVND(lastExtracted.tong_cong)}</b></div>}
                </div>
              </AlertDescription>
            </Alert>
          )}

          <div className="max-h-64 overflow-y-auto rounded-md border divide-y">
            {files.length === 0 ? (
              <div className="p-4 text-center text-sm text-muted-foreground">Chưa có file đính kèm.</div>
            ) : files.map(f => (
              <div key={f.id} className="flex items-center gap-2 p-2.5 text-sm">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                <button className="flex-1 truncate text-left hover:underline" title={f.file_name} onClick={() => onDownload(f)}>
                  {f.file_name}
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">{f.file_size ? fmtBytes(f.file_size) : ''}</span>
                {editable && (
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive" onClick={() => onDelete(f)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))}
          </div>

          {editable && (
            <div>
              <input ref={inputRef} type="file" accept=".pdf,.xml" className="hidden" onChange={e => void onPick(e.target.files?.[0])} />
              <Button variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
                {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
                {busy ? 'Đang xử lý…' : 'Tải file PDF / XML'}
              </Button>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Đóng</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AttachButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-xs" onClick={onClick}>
      <Paperclip className="h-3.5 w-3.5" />
      {count > 0 ? count : ''}
    </Button>
  )
}

// ─── Tab: Bảng kê xăng dầu ───────────────────────────────────────────────────

function FuelRow({
  item, editable, files, onChanged, onDeleted,
}: {
  item: MiaFuelItem
  editable: boolean
  files: MiaInvoiceFile[]
  onChanged: () => void
  onDeleted: () => void
}) {
  const [row, setRow] = useState(item)
  const [showAtt, setShowAtt] = useState(false)
  const save = async (patch: Partial<MiaFuelItemInput>) => {
    try { await updateMiaFuelItem(item.id, patch) } catch { /* giữ giá trị đã nhập, thử lại khi blur lần sau */ }
  }
  // Controlled (không dùng defaultValue): bắt buộc để dữ liệu bóc tách từ hoá đơn
  // (điền chương trình, không phải NV gõ) hiện ra ngay trên input.
  const set = <K extends keyof MiaFuelItem>(k: K, v: MiaFuelItem[K]) => setRow(r => ({ ...r, [k]: v }))

  return (
    <>
    <TableRow>
      <TableCell><Input type="date" value={row.ngay ?? ''} disabled={!editable} className="h-8 w-36"
        onChange={e => set('ngay', e.target.value || null)} onBlur={() => void save({ ngay: row.ngay })} /></TableCell>
      <TableCell><Input value={row.so_hoa_don ?? ''} disabled={!editable} className="h-8 w-28" placeholder="Số HĐ"
        onChange={e => set('so_hoa_don', e.target.value)} onBlur={() => void save({ so_hoa_don: row.so_hoa_don || null })} /></TableCell>
      <TableCell><Input value={row.don_vi_ban ?? ''} disabled={!editable} className="h-8 min-w-[180px]" placeholder="Đơn vị bán"
        onChange={e => set('don_vi_ban', e.target.value)} onBlur={() => void save({ don_vi_ban: row.don_vi_ban || null })} /></TableCell>
      <TableCell><Input type="number" step="0.01" value={row.so_luong_lit ?? ''} disabled={!editable} className="h-8 w-24" placeholder="Lít"
        onChange={e => set('so_luong_lit', e.target.value === '' ? null : Number(e.target.value))}
        onBlur={() => void save({ so_luong_lit: row.so_luong_lit })} /></TableCell>
      <TableCell><Input type="number" step="1000" value={row.thue_gtgt ?? ''} disabled={!editable} className="h-8 w-28"
        onChange={e => set('thue_gtgt', e.target.value === '' ? null : Number(e.target.value))}
        onBlur={() => void save({ thue_gtgt: row.thue_gtgt })} /></TableCell>
      <TableCell><Input type="number" step="1000" value={row.tong_cong} disabled={!editable} className="h-8 w-32 font-medium"
        onChange={e => set('tong_cong', Number(e.target.value) || 0)}
        onBlur={() => void save({ tong_cong: row.tong_cong })} /></TableCell>
      <TableCell>
        <div className="flex items-center gap-0.5">
          <AttachButton count={files.length} onClick={() => setShowAtt(true)} />
          {editable && (
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-destructive" onClick={onDeleted}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </TableCell>
    </TableRow>
    {showAtt && (
      <AttachmentsDialog
        batchId={item.batch_id} itemTable="fuel" itemId={item.id}
        title={`Hoá đơn xăng dầu ${row.so_hoa_don ?? ''}`.trim()}
        editable={editable} files={files}
        onClose={() => setShowAtt(false)} onChanged={onChanged}
        onApplyExtracted={(d) => {
          const patch: Partial<MiaFuelItemInput> = {}
          if (d.so_hoa_don) { set('so_hoa_don', d.so_hoa_don); patch.so_hoa_don = d.so_hoa_don }
          if (d.ngay) { set('ngay', d.ngay); patch.ngay = d.ngay }
          if (d.don_vi_ban) { set('don_vi_ban', d.don_vi_ban); patch.don_vi_ban = d.don_vi_ban }
          if (d.so_luong != null) { set('so_luong_lit', d.so_luong); patch.so_luong_lit = d.so_luong }
          if (d.thue_gtgt != null) { set('thue_gtgt', d.thue_gtgt); patch.thue_gtgt = d.thue_gtgt }
          if (d.tong_cong != null) { set('tong_cong', d.tong_cong); patch.tong_cong = d.tong_cong }
          void save(patch)
        }}
      />
    )}
    </>
  )
}

function FuelTab({ batch, batchId, editable, items, files, onItemsChange, onFilesChange }: {
  batch: MiaPaymentBatch
  batchId: string
  editable: boolean
  items: MiaFuelItem[]
  files: MiaInvoiceFile[]
  onItemsChange: (items: MiaFuelItem[]) => void
  onFilesChange: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [showPrint, setShowPrint] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const total = useMemo(() => items.reduce((s, i) => s + Number(i.tong_cong || 0), 0), [items])

  const addRow = async () => {
    try {
      const created = await createMiaFuelItem({ batch_id: batchId, tong_cong: 0 })
      onItemsChange([created, ...items])
    } catch (e) { setError(e instanceof Error ? e.message : 'Không thêm được dòng.') }
  }
  const delRow = async (id: string) => {
    if (!confirm('Xoá dòng hoá đơn xăng dầu này?')) return
    try { await deleteMiaFuelItem(id); onItemsChange(items.filter(i => i.id !== id)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không xoá được dòng.') }
  }

  /** Tải hoá đơn lên → đọc dữ liệu → tạo luôn 1 dòng mới điền sẵn, đưa lên đầu bảng. */
  const onUploadInvoice = async (file: File | undefined) => {
    if (!file) return
    const ext = file.name.toLowerCase().endsWith('.xml') || file.name.toLowerCase().endsWith('.pdf')
    if (!ext) { setError('Chỉ nhận file PDF hoặc XML.'); return }
    setUploading(true); setError(null)
    try {
      const [uploaded, extracted] = await Promise.all([
        uploadMiaInvoiceFile(batchId, file),
        extractInvoiceData(file).catch(() => null),
      ])
      const created = await createMiaFuelItem({
        batch_id: batchId,
        so_hoa_don: extracted?.so_hoa_don ?? null,
        ngay: extracted?.ngay ?? null,
        don_vi_ban: extracted?.don_vi_ban ?? null,
        so_luong_lit: extracted?.so_luong ?? null,
        thue_gtgt: extracted?.thue_gtgt ?? null,
        tong_cong: extracted?.tong_cong ?? 0,
      })
      await saveMiaInvoiceFile(batchId, 'fuel', created.id, uploaded, extracted as unknown as Record<string, unknown> | null)
      onItemsChange([created, ...items])
      onFilesChange()
      if (!extracted?.so_hoa_don && !extracted?.tong_cong) {
        setError('Đã đính kèm file nhưng không đọc được số liệu tự động — vui lòng nhập tay dòng vừa thêm ở đầu bảng.')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được hoá đơn.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="space-y-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-wrap items-center gap-2">
        {editable && (
          <div>
            <input ref={inputRef} type="file" accept=".pdf,.xml" className="hidden" onChange={e => void onUploadInvoice(e.target.files?.[0])} />
            <Button size="sm" disabled={uploading} onClick={() => inputRef.current?.click()}>
              {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1.5 h-4 w-4" />}
              {uploading ? 'Đang đọc hoá đơn…' : 'Đính kèm hoá đơn (tự điền dòng mới)'}
            </Button>
          </div>
        )}
        <Button size="sm" variant="outline" onClick={() => setShowPrint(true)}>
          <Printer className="mr-1.5 h-4 w-4" /> In bảng kê
        </Button>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Ngày</TableHead><TableHead>Số hoá đơn</TableHead><TableHead>Đơn vị bán</TableHead>
              <TableHead>Số lượng (lít)</TableHead><TableHead>Thuế GTGT</TableHead><TableHead>Tổng cộng</TableHead>
              <TableHead>Đính kèm</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? <TableEmpty colSpan={7}>Chưa có hoá đơn xăng dầu nào.</TableEmpty> : items.map(it => (
              <FuelRow key={it.id} item={it} editable={editable}
                files={files.filter(f => f.item_table === 'fuel' && f.item_id === it.id)}
                onChanged={onFilesChange} onDeleted={() => void delRow(it.id)} />
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between">
        {editable ? (
          <Button variant="outline" size="sm" onClick={addRow}><Plus className="mr-1.5 h-4 w-4" /> Thêm dòng trống (nhập tay)</Button>
        ) : <span />}
        <div className="text-sm">Tổng tiền nhiên liệu: <span className="font-bold text-primary">{fmtVND(total)}</span></div>
      </div>
      {showPrint && (
        <PrintPreviewDialog title="Bảng kê xăng dầu" fileName={`BangKeXangDau_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`} onClose={() => setShowPrint(false)}
          onExportExcel={() => void exportMiaExcelStyled(`BangKeXangDau_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`, fuelToExcel(batch, items)).catch(e => alert(e instanceof Error ? e.message : 'Không xuất được Excel.'))}
          onExportWord={() => exportFuelWordWithInvoices({
            html: fuelToWordHtml(batch, items), title: 'Bảng kê xăng dầu',
            fileName: `BangKeXangDau_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`,
            invoiceFiles: files.filter(f => f.item_table === 'fuel'), fetchBlob: fetchInvoiceBlob,
          })}
          invoiceAppendix={{ files: files.filter(f => f.item_table === 'fuel') }}>
          <FuelPrintContent batch={batch} items={items} />
        </PrintPreviewDialog>
      )}
    </div>
  )
}

// ─── Tab: Bảng kê phí cầu đường ──────────────────────────────────────────────

function TollRow({ item, editable, files, onChanged, onDeleted }: {
  item: MiaTollItem
  editable: boolean
  files: MiaInvoiceFile[]
  onChanged: () => void
  onDeleted: () => void
}) {
  const [row, setRow] = useState(item)
  const [showAtt, setShowAtt] = useState(false)
  const save = async (patch: Partial<MiaTollItemInput>) => {
    try { const updated = await updateMiaTollItem(item.id, patch); setRow(updated) } catch { /* giữ giá trị đã nhập */ }
  }
  const set = <K extends keyof MiaTollItem>(k: K, v: MiaTollItem[K]) => setRow(r => ({ ...r, [k]: v }))
  return (
    <>
    <TableRow>
      <TableCell><Input value={row.thang_thuc_hien ?? ''} disabled={!editable} className="h-8 w-24" placeholder="Tháng"
        onChange={e => set('thang_thuc_hien', e.target.value)} onBlur={() => void save({ thang_thuc_hien: row.thang_thuc_hien || null })} /></TableCell>
      <TableCell><Input value={row.so_lenh ?? ''} disabled={!editable} className="h-8 w-24" placeholder="Số lệnh"
        onChange={e => set('so_lenh', e.target.value)} onBlur={() => void save({ so_lenh: row.so_lenh || null })} /></TableCell>
      <TableCell><Input value={row.tuyen_duong ?? ''} disabled={!editable} className="h-8 min-w-[160px]" placeholder="Tuyến đường"
        onChange={e => set('tuyen_duong', e.target.value)} onBlur={() => void save({ tuyen_duong: row.tuyen_duong || null })} /></TableCell>
      <TableCell><Input type="number" value={row.ve_etc_sl ?? ''} disabled={!editable} className="h-8 w-20" placeholder="SL vé"
        onChange={e => set('ve_etc_sl', e.target.value === '' ? null : Number(e.target.value))}
        onBlur={() => void save({ ve_etc_sl: row.ve_etc_sl })} /></TableCell>
      <TableCell><Input type="number" step="1000" value={row.ve_etc_tien ?? ''} disabled={!editable} className="h-8 w-28"
        onChange={e => set('ve_etc_tien', e.target.value === '' ? null : Number(e.target.value))}
        onBlur={() => void save({ ve_etc_tien: row.ve_etc_tien })} /></TableCell>
      <TableCell><Input type="number" value={row.ve_giay_sl ?? ''} disabled={!editable} className="h-8 w-20" placeholder="SL vé"
        onChange={e => set('ve_giay_sl', e.target.value === '' ? null : Number(e.target.value))}
        onBlur={() => void save({ ve_giay_sl: row.ve_giay_sl })} /></TableCell>
      <TableCell><Input type="number" step="1000" value={row.ve_giay_tien ?? ''} disabled={!editable} className="h-8 w-28"
        onChange={e => set('ve_giay_tien', e.target.value === '' ? null : Number(e.target.value))}
        onBlur={() => void save({ ve_giay_tien: row.ve_giay_tien })} /></TableCell>
      <TableCell className="font-medium">{fmtVND(row.tong_tien)}</TableCell>
      <TableCell>
        <div className="flex items-center gap-0.5">
          <AttachButton count={files.length} onClick={() => setShowAtt(true)} />
          {editable && (
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-destructive" onClick={onDeleted}><Trash2 className="h-3.5 w-3.5" /></Button>
          )}
        </div>
      </TableCell>
    </TableRow>
    {showAtt && (
      <AttachmentsDialog
        batchId={item.batch_id} itemTable="toll" itemId={item.id}
        title={`Chứng từ vé cầu đường ${row.so_lenh ?? ''}`.trim()}
        editable={editable} files={files}
        onClose={() => setShowAtt(false)} onChanged={onChanged}
        onApplyExtracted={(d) => {
          // Vé cầu đường không phải hoá đơn GTGT chuẩn nên map lỏng: tiền tổng
          // → vé giấy (khoản NV tự bỏ tiền mua), tháng suy từ ngày chứng từ,
          // tên đơn vị/số chứng từ ghi vào ghi chú để đối chiếu.
          const patch: Partial<MiaTollItemInput> = {}
          if (d.tong_cong != null) { set('ve_giay_tien', d.tong_cong); patch.ve_giay_tien = d.tong_cong }
          if (d.ngay) {
            const thang = String(Number(d.ngay.slice(5, 7)))
            set('thang_thuc_hien', thang); patch.thang_thuc_hien = thang
          }
          const note = [d.don_vi_ban, d.so_hoa_don ? `số ${d.so_hoa_don}` : null].filter(Boolean).join(' — ')
          if (note) { set('ghi_chu', note); patch.ghi_chu = note }
          void save(patch)
        }}
      />
    )}
    </>
  )
}

/** Chuẩn hoá biển số để so sánh (bỏ khoảng trắng/chấm/gạch, không phân biệt hoa thường). */
function normBienSo(s: string): string {
  return s.toUpperCase().replace(/[.\s-]/g, '')
}

/** Nhập vé cầu đường / phí gửi xe hàng loạt từ file xuất tài khoản giao thông (VETC/ePass) — gộp theo tháng. */
function VetcImportDialog({ batch, items, onClose, onImported }: {
  batch: MiaPaymentBatch
  items: MiaTollItem[]
  onClose: () => void
  onImported: (items: MiaTollItem[]) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [parsed, setParsed] = useState<VetcParseResult | null>(null)
  const [aggregate, setAggregate] = useState<VetcMonthAggregate[]>([])
  const [skipped, setSkipped] = useState(0)

  const onPick = async (file: File | undefined) => {
    if (!file) return
    setBusy(true); setError(null); setParsed(null)
    try {
      const buf = await file.arrayBuffer()
      const result = parseVetcExport(buf)
      const inRange = result.transactions.filter(t => t.ngay >= batch.tu_ngay && t.ngay <= batch.den_ngay)
      setSkipped(result.transactions.length - inRange.length)
      setParsed(result)
      setAggregate(aggregateVetcByMonth(inRange))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đọc được file.')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const bienSoMismatch = !!(batch.bien_so && parsed?.bienSoPhoBien && normBienSo(parsed.bienSoPhoBien) !== normBienSo(batch.bien_so))

  const onConfirm = async () => {
    if (!parsed) return
    const willOverwrite = aggregate.some(a => {
      const existing = items.find(i => i.thang_thuc_hien === a.thang)
      if (!existing) return false
      return parsed.kind === 'toll' ? Number(existing.ve_etc_tien || 0) > 0 : Number(existing.ve_giay_tien || 0) > 0
    })
    if (willOverwrite && !confirm('Một số tháng đã có dữ liệu ở cột tương ứng — nhập sẽ GHI ĐÈ giá trị cũ. Tiếp tục?')) return
    setBusy(true); setError(null)
    try {
      let current = [...items]
      for (const a of aggregate) {
        const existing = current.find(i => i.thang_thuc_hien === a.thang)
        if (existing) {
          const patch: Partial<MiaTollItemInput> = parsed.kind === 'toll'
            ? { ve_etc_sl: a.soLuong, ve_etc_tien: a.tongTien }
            : { ve_giay_sl: a.soLuong, ve_giay_tien: a.tongTien }
          const updated = await updateMiaTollItem(existing.id, patch)
          current = current.map(i => i.id === existing.id ? updated : i)
        } else {
          const created = await createMiaTollItem({
            batch_id: batch.id,
            thang_thuc_hien: a.thang,
            tuyen_duong: parsed.kind === 'toll' ? 'Cước đường bộ (nhập từ file VETC)' : 'Phí gửi xe (nhập từ file)',
            ...(parsed.kind === 'toll' ? { ve_etc_sl: a.soLuong, ve_etc_tien: a.tongTien } : { ve_giay_sl: a.soLuong, ve_giay_tien: a.tongTien }),
          })
          current = [...current, created]
        }
      }
      onImported(current)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không nhập được dữ liệu.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Upload className="h-5 w-5 text-primary" /> Nhập từ file VETC / dịch vụ gửi xe</DialogTitle>
          <DialogDescription>
            Nhận file "Danh sách hoá đơn" (cước đường bộ) hoặc "Lịch sử sử dụng dịch vụ khác — Dịch vụ gửi xe" xuất từ tài khoản giao thông (VETC/ePass) — gộp theo tháng vào đúng cột Vé ETC / Vé giấy.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <div>
            <input ref={inputRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={e => void onPick(e.target.files?.[0])} />
            <Button variant="outline" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
              {busy ? 'Đang đọc…' : 'Chọn file Excel'}
            </Button>
          </div>
          {parsed && (
            <>
              <Alert variant="default" className="bg-primary/5 border-primary/30">
                <AlertTitle className="text-sm">Nhận diện: {parsed.kindLabel}</AlertTitle>
                <AlertDescription className="text-xs space-y-0.5">
                  <div>{parsed.soDongTrongFile} dòng trong file, biển số phổ biến: {parsed.bienSoPhoBien ?? '—'}.</div>
                  {skipped > 0 && <div className="text-amber-600 dark:text-amber-400">Bỏ qua {skipped} dòng ngoài khoảng ngày của đợt ({fmtDate(batch.tu_ngay)} → {fmtDate(batch.den_ngay)}).</div>}
                  {bienSoMismatch && <div className="text-destructive">⚠ Biển số trong file khác biển số của đợt ({batch.bien_so}) — kiểm tra lại trước khi nhập.</div>}
                </AlertDescription>
              </Alert>
              <div className="rounded-md border overflow-hidden">
                <Table>
                  <TableHeader><TableRow><TableHead>Tháng</TableHead><TableHead>Số lượt</TableHead><TableHead>Tổng tiền</TableHead><TableHead>Đã có (sẽ ghi đè)</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {aggregate.length === 0 ? <TableEmpty colSpan={4}>Không có dòng nào trong khoảng ngày của đợt.</TableEmpty> : aggregate.map(a => {
                      const existing = items.find(i => i.thang_thuc_hien === a.thang)
                      const existingVal = existing ? (parsed.kind === 'toll' ? existing.ve_etc_tien : existing.ve_giay_tien) : null
                      return (
                        <TableRow key={a.thang}>
                          <TableCell>Tháng {a.thang}</TableCell>
                          <TableCell>{a.soLuong}</TableCell>
                          <TableCell>{fmtVND(a.tongTien)}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{existingVal ? fmtVND(existingVal) : '—'}</TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
          {parsed && aggregate.length > 0 && (
            <Button onClick={onConfirm} disabled={busy}>{busy ? 'Đang nhập…' : `Nhập vào bảng kê (${aggregate.length} tháng)`}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function TollTab({ batch, batchId, editable, items, files, onItemsChange, onFilesChange }: {
  batch: MiaPaymentBatch
  batchId: string
  editable: boolean
  items: MiaTollItem[]
  files: MiaInvoiceFile[]
  onItemsChange: (items: MiaTollItem[]) => void
  onFilesChange: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [showPrint, setShowPrint] = useState(false)
  const [showVetcImport, setShowVetcImport] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const total = useMemo(() => items.reduce((s, i) => s + Number(i.tong_tien || 0), 0), [items])

  const addRow = async () => {
    try { const created = await createMiaTollItem({ batch_id: batchId }); onItemsChange([created, ...items]) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không thêm được dòng.') }
  }
  const delRow = async (id: string) => {
    if (!confirm('Xoá dòng phí cầu đường này?')) return
    try { await deleteMiaTollItem(id); onItemsChange(items.filter(i => i.id !== id)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không xoá được dòng.') }
  }

  /** Đính kèm chứng từ (vé/biên lai) → đọc được gì thì tạo dòng mới điền sẵn, đưa lên đầu bảng. */
  const onUploadInvoice = async (file: File | undefined) => {
    if (!file) return
    const ext = file.name.toLowerCase().endsWith('.xml') || file.name.toLowerCase().endsWith('.pdf')
    if (!ext) { setError('Chỉ nhận file PDF hoặc XML.'); return }
    setUploading(true); setError(null)
    try {
      const [uploaded, extracted] = await Promise.all([
        uploadMiaInvoiceFile(batchId, file),
        extractInvoiceData(file).catch(() => null),
      ])
      const note = extracted ? [extracted.don_vi_ban, extracted.so_hoa_don ? `số ${extracted.so_hoa_don}` : null].filter(Boolean).join(' — ') : ''
      const created = await createMiaTollItem({
        batch_id: batchId,
        ve_giay_tien: extracted?.tong_cong ?? 0,
        thang_thuc_hien: extracted?.ngay ? String(Number(extracted.ngay.slice(5, 7))) : null,
        ghi_chu: note || null,
      })
      await saveMiaInvoiceFile(batchId, 'toll', created.id, uploaded, extracted as unknown as Record<string, unknown> | null)
      onItemsChange([created, ...items])
      onFilesChange()
      if (!extracted?.tong_cong) {
        setError('Đã đính kèm file nhưng không đọc được số liệu tự động — vui lòng nhập tay dòng vừa thêm ở đầu bảng.')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được chứng từ.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="space-y-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-wrap items-center gap-2">
        {editable && (
          <div>
            <input ref={inputRef} type="file" accept=".pdf,.xml" className="hidden" onChange={e => void onUploadInvoice(e.target.files?.[0])} />
            <Button size="sm" disabled={uploading} onClick={() => inputRef.current?.click()}>
              {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1.5 h-4 w-4" />}
              {uploading ? 'Đang đọc chứng từ…' : 'Đính kèm chứng từ (tự điền dòng mới)'}
            </Button>
          </div>
        )}
        {editable && (
          <Button size="sm" variant="outline" onClick={() => setShowVetcImport(true)}>
            <Upload className="mr-1.5 h-4 w-4" /> Nhập từ file VETC / gửi xe
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setShowPrint(true)}>
          <Printer className="mr-1.5 h-4 w-4" /> In bảng kê
        </Button>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tháng</TableHead><TableHead>Số lệnh</TableHead><TableHead>Tuyến đường</TableHead>
              <TableHead colSpan={2}>Vé ETC</TableHead><TableHead colSpan={2}>Vé giấy</TableHead>
              <TableHead>Tổng tiền</TableHead><TableHead>Đính kèm</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? <TableEmpty colSpan={9}>Chưa có dòng phí cầu đường nào.</TableEmpty> : items.map(it => (
              <TollRow key={it.id} item={it} editable={editable}
                files={files.filter(f => f.item_table === 'toll' && f.item_id === it.id)}
                onChanged={onFilesChange} onDeleted={() => void delRow(it.id)} />
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between">
        {editable ? (
          <Button variant="outline" size="sm" onClick={addRow}><Plus className="mr-1.5 h-4 w-4" /> Thêm dòng trống (nhập tay)</Button>
        ) : <span />}
        <div className="text-sm">Tổng tiền vé cầu đường: <span className="font-bold text-primary">{fmtVND(total)}</span></div>
      </div>
      {showPrint && (
        <PrintPreviewDialog title="Bảng kê phí cầu đường" fileName={`BangKeCauDuong_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`} onClose={() => setShowPrint(false)}
          onExportExcel={() => void exportMiaExcelStyled(`BangKeCauDuong_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`, tollToExcel(batch, items)).catch(e => alert(e instanceof Error ? e.message : 'Không xuất được Excel.'))}
          onExportWord={() => exportHtmlToWord(tollToWordHtml(batch, items), 'Bảng kê phí cầu đường', `BangKeCauDuong_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`)}>
          <TollPrintContent batch={batch} items={items} />
        </PrintPreviewDialog>
      )}
      {showVetcImport && (
        <VetcImportDialog batch={batch} items={items}
          onClose={() => setShowVetcImport(false)}
          onImported={(updated) => { onItemsChange(updated); setShowVetcImport(false) }} />
      )}
    </div>
  )
}

// ─── Tab: Bảng kê thanh toán lưu đêm ─────────────────────────────────────────

function OvernightRow({ item, editable, files, onChanged, onDeleted }: {
  item: MiaOvernightItem
  editable: boolean
  files: MiaInvoiceFile[]
  onChanged: () => void
  onDeleted: () => void
}) {
  const [row, setRow] = useState(item)
  const [showAtt, setShowAtt] = useState(false)
  const save = async (patch: Partial<MiaOvernightItemInput>) => {
    try { const updated = await updateMiaOvernightItem(item.id, patch); setRow(updated) } catch { /* giữ giá trị đã nhập */ }
  }
  const set = <K extends keyof MiaOvernightItem>(k: K, v: MiaOvernightItem[K]) => setRow(r => ({ ...r, [k]: v }))
  return (
    <>
    <TableRow>
      <TableCell><Input value={row.noi_cong_tac ?? ''} disabled={!editable} className="h-8 min-w-[180px]" placeholder="Nơi công tác"
        onChange={e => set('noi_cong_tac', e.target.value)} onBlur={() => void save({ noi_cong_tac: row.noi_cong_tac || null })} /></TableCell>
      <TableCell><Input type="date" value={row.tu_ngay ?? ''} disabled={!editable} className="h-8 w-36"
        onChange={e => set('tu_ngay', e.target.value || null)} onBlur={() => void save({ tu_ngay: row.tu_ngay })} /></TableCell>
      <TableCell><Input type="date" value={row.den_ngay ?? ''} disabled={!editable} className="h-8 w-36"
        onChange={e => set('den_ngay', e.target.value || null)} onBlur={() => void save({ den_ngay: row.den_ngay })} /></TableCell>
      <TableCell><Input type="number" step="0.5" value={row.so_dem} disabled={!editable} className="h-8 w-20"
        onChange={e => set('so_dem', Number(e.target.value) || 0)} onBlur={() => void save({ so_dem: row.so_dem })} /></TableCell>
      <TableCell><Input type="number" step="10000" value={row.phu_cap_dem} disabled={!editable} className="h-8 w-28"
        onChange={e => set('phu_cap_dem', Number(e.target.value) || 0)} onBlur={() => void save({ phu_cap_dem: row.phu_cap_dem })} /></TableCell>
      <TableCell className="font-medium">{fmtVND(row.tong_tien)}</TableCell>
      <TableCell>
        <div className="flex items-center gap-0.5">
          <AttachButton count={files.length} onClick={() => setShowAtt(true)} />
          {editable && (
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-destructive" onClick={onDeleted}><Trash2 className="h-3.5 w-3.5" /></Button>
          )}
        </div>
      </TableCell>
    </TableRow>
    {showAtt && (
      <AttachmentsDialog
        batchId={item.batch_id} itemTable="overnight" itemId={item.id}
        title={`Chứng từ lưu đêm ${row.noi_cong_tac ?? ''}`.trim()}
        editable={editable} files={files}
        onClose={() => setShowAtt(false)} onChanged={onChanged}
        onApplyExtracted={(d) => {
          // Hoá đơn lưu trú không quy về đúng cột "số đêm × phụ cấp/đêm" được
          // (tổng tiền hoá đơn khách sạn khác công thức phụ cấp khoán) nên chỉ
          // điền nơi công tác/ngày, số tiền hoá đơn ghi vào ghi chú để đối chiếu.
          const patch: Partial<MiaOvernightItemInput> = {}
          if (d.don_vi_ban) { set('noi_cong_tac', d.don_vi_ban); patch.noi_cong_tac = d.don_vi_ban }
          if (d.ngay) { set('tu_ngay', d.ngay); patch.tu_ngay = d.ngay }
          if (d.tong_cong != null) {
            const note = `Theo hoá đơn đính kèm: ${fmtVND(d.tong_cong)}`
            set('ghi_chu', note); patch.ghi_chu = note
          }
          void save(patch)
        }}
      />
    )}
    </>
  )
}

function OvernightTab({ batch, batchId, editable, items, files, onItemsChange, onFilesChange }: {
  batch: MiaPaymentBatch
  batchId: string
  editable: boolean
  items: MiaOvernightItem[]
  files: MiaInvoiceFile[]
  onItemsChange: (items: MiaOvernightItem[]) => void
  onFilesChange: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const [showPrint, setShowPrint] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const total = useMemo(() => items.reduce((s, i) => s + Number(i.tong_tien || 0), 0), [items])

  const addRow = async () => {
    try { const created = await createMiaOvernightItem({ batch_id: batchId }); onItemsChange([created, ...items]) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không thêm được dòng.') }
  }
  const delRow = async (id: string) => {
    if (!confirm('Xoá dòng lưu đêm này?')) return
    try { await deleteMiaOvernightItem(id); onItemsChange(items.filter(i => i.id !== id)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không xoá được dòng.') }
  }

  /** Đính kèm hoá đơn lưu trú → đọc được gì thì tạo dòng mới điền sẵn, đưa lên đầu bảng. */
  const onUploadInvoice = async (file: File | undefined) => {
    if (!file) return
    const ext = file.name.toLowerCase().endsWith('.xml') || file.name.toLowerCase().endsWith('.pdf')
    if (!ext) { setError('Chỉ nhận file PDF hoặc XML.'); return }
    setUploading(true); setError(null)
    try {
      const [uploaded, extracted] = await Promise.all([
        uploadMiaInvoiceFile(batchId, file),
        extractInvoiceData(file).catch(() => null),
      ])
      const created = await createMiaOvernightItem({
        batch_id: batchId,
        noi_cong_tac: extracted?.don_vi_ban ?? null,
        tu_ngay: extracted?.ngay ?? null,
        ghi_chu: extracted?.tong_cong != null ? `Theo hoá đơn đính kèm: ${fmtVND(extracted.tong_cong)}` : null,
      })
      await saveMiaInvoiceFile(batchId, 'overnight', created.id, uploaded, extracted as unknown as Record<string, unknown> | null)
      onItemsChange([created, ...items])
      onFilesChange()
      setError('Đã tạo dòng mới — số đêm và phụ cấp/đêm cần nhập tay (hoá đơn lưu trú không tự suy ra được 2 số này).')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được hoá đơn.')
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div className="space-y-3">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <div className="flex flex-wrap items-center gap-2">
        {editable && (
          <div>
            <input ref={inputRef} type="file" accept=".pdf,.xml" className="hidden" onChange={e => void onUploadInvoice(e.target.files?.[0])} />
            <Button size="sm" disabled={uploading} onClick={() => inputRef.current?.click()}>
              {uploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Paperclip className="mr-1.5 h-4 w-4" />}
              {uploading ? 'Đang đọc hoá đơn…' : 'Đính kèm hoá đơn (tự điền dòng mới)'}
            </Button>
          </div>
        )}
        <Button size="sm" variant="outline" onClick={() => setShowPrint(true)}>
          <Printer className="mr-1.5 h-4 w-4" /> In bảng kê
        </Button>
      </div>
      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Nơi công tác</TableHead><TableHead>Từ ngày</TableHead><TableHead>Đến ngày</TableHead>
              <TableHead>Số đêm</TableHead><TableHead>Phụ cấp/đêm</TableHead><TableHead>Tổng tiền</TableHead><TableHead>Đính kèm</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.length === 0 ? <TableEmpty colSpan={7}>Chưa có dòng lưu đêm nào.</TableEmpty> : items.map(it => (
              <OvernightRow key={it.id} item={it} editable={editable}
                files={files.filter(f => f.item_table === 'overnight' && f.item_id === it.id)}
                onChanged={onFilesChange} onDeleted={() => void delRow(it.id)} />
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between">
        {editable ? (
          <Button variant="outline" size="sm" onClick={addRow}><Plus className="mr-1.5 h-4 w-4" /> Thêm dòng trống (nhập tay)</Button>
        ) : <span />}
        <div className="text-sm">Tổng tiền lưu đêm: <span className="font-bold text-primary">{fmtVND(total)}</span></div>
      </div>
      {showPrint && (
        <PrintPreviewDialog title="Bảng kê thanh toán lưu đêm" fileName={`BangKeLuuDem_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`} onClose={() => setShowPrint(false)}
          onExportExcel={() => void exportMiaExcelStyled(`BangKeLuuDem_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`, overnightToExcel(batch, items)).catch(e => alert(e instanceof Error ? e.message : 'Không xuất được Excel.'))}
          onExportWord={() => exportHtmlToWord(overnightToWordHtml(batch, items), 'Bảng kê thanh toán lưu đêm', `BangKeLuuDem_MiaDot${batch.mia_dot}_${batch.employee_name ?? ''}`)}>
          <OvernightPrintContent batch={batch} items={items} />
        </PrintPreviewDialog>
      )}
    </div>
  )
}

// ─── Tab: Giấy đề nghị thanh toán (tổng hợp) ─────────────────────────────────

function SummaryTab({
  batch, editable, canApprove, canMarkPaid, onBatchChange, onSubmitted, onDecided, onPaid,
}: {
  batch: MiaPaymentBatch
  editable: boolean
  canApprove: boolean
  canMarkPaid: boolean
  onBatchChange: (b: MiaPaymentBatch) => void
  onSubmitted: () => void
  onDecided: () => void
  onPaid: () => void
}) {
  const [totals, setTotals] = useState<MiaBatchTotals | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [decide, setDecide] = useState<boolean | null>(null)
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try { setTotals(await fetchMiaBatchTotals(batch.id)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không tính được tổng số tiền.') }
    finally { setLoading(false) }
  }, [batch.id])
  useEffect(() => { void load() }, [load])

  const saveHeader = async (patch: Partial<MiaBatchInput>) => {
    try { const updated = await updateMiaBatch(batch.id, patch); onBatchChange(updated) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không lưu được thay đổi.') }
  }

  const onSubmit = async () => {
    setBusy(true); setError(null)
    try { await submitMiaBatch(batch.id); onSubmitted() }
    catch (e) { setError(e instanceof Error ? e.message : 'Không nộp được đợt.') }
    finally { setBusy(false) }
  }

  const onConfirmDecide = async () => {
    if (decide === null) return
    setBusy(true); setError(null)
    try { await decideMiaBatch(batch.id, decide, note.trim() || undefined); setDecide(null); setNote(''); onDecided() }
    catch (e) { setError(e instanceof Error ? e.message : 'Không xử lý được đợt.') }
    finally { setBusy(false) }
  }

  const onConfirmPaid = async () => {
    setBusy(true); setError(null)
    try { await markMiaBatchPaid(batch.id, note.trim() || undefined); onPaid() }
    catch (e) { setError(e instanceof Error ? e.message : 'Không đánh dấu được đã thanh toán.') }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <Card><CardContent className="pt-4 pb-4 space-y-3">
        <div className="text-sm font-semibold text-muted-foreground">Thông tin chung</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Người đề nghị thanh toán</Label>
            <Input value={batch.employee_name ?? ''} disabled className="h-9 bg-muted/40" /></div>
          <div className="space-y-1"><Label>Lý do</Label>
            <Input defaultValue={batch.ly_do ?? ''} disabled={!editable} className="h-9"
              onBlur={e => void saveHeader({ ly_do: e.target.value || null })} /></div>
        </div>
      </CardContent></Card>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-20 rounded-md" />)}
        </div>
      ) : totals && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Card><CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground mb-1">Tiền nhiên liệu</div>
            <div className="text-lg font-bold">{fmtVND(totals.tien_nhien_lieu)}</div>
          </CardContent></Card>
          <Card><CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground mb-1">Tiền lưu đêm</div>
            <div className="text-lg font-bold">{fmtVND(totals.tien_luu_dem)}</div>
          </CardContent></Card>
          <Card><CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground mb-1">Vé cầu đường (đã trừ trước)</div>
            <div className="text-lg font-bold text-amber-600 dark:text-amber-400">− {fmtVND(totals.tien_ve_cau)}</div>
          </CardContent></Card>
          <Card><CardContent className="pt-4 pb-4">
            <div className="text-xs text-muted-foreground mb-1">Số tiền được lĩnh</div>
            <div className="text-xl font-bold text-primary">{fmtVND(totals.so_tien_duoc_linh)}</div>
          </CardContent></Card>
        </div>
      )}

      <Card><CardContent className="pt-4 pb-4 space-y-3">
        <div className="text-sm font-semibold text-muted-foreground">Tạm ứng & hình thức thanh toán</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1"><Label>Số tiền đã tạm ứng</Label>
            <Input type="number" step="1000" defaultValue={batch.tam_ung_da_nhan} disabled={!editable} className="h-9"
              onBlur={e => void saveHeader({ tam_ung_da_nhan: Number(e.target.value) || 0 })} /></div>
          <div className="space-y-1"><Label>Hình thức thanh toán</Label>
            <Select defaultValue={batch.hinh_thuc_tt} disabled={!editable} className="h-9"
              onChange={e => void saveHeader({ hinh_thuc_tt: e.target.value as MiaHinhThucTT })}>
              {(Object.keys(MIA_HINH_THUC_LABEL) as MiaHinhThucTT[]).map(k => <option key={k} value={k}>{MIA_HINH_THUC_LABEL[k]}</option>)}
            </Select></div>
          <div className="space-y-1"><Label>Số tài khoản</Label>
            <Input defaultValue={batch.so_tai_khoan ?? ''} disabled={!editable} className="h-9"
              onBlur={e => void saveHeader({ so_tai_khoan: e.target.value || null })} /></div>
          <div className="space-y-1"><Label>Ngân hàng</Label>
            <Input defaultValue={batch.ten_ngan_hang ?? ''} disabled={!editable} className="h-9"
              onBlur={e => void saveHeader({ ten_ngan_hang: e.target.value || null })} /></div>
        </div>
        {totals && <div className="text-xs text-muted-foreground">Kèm theo {totals.so_hoa_don_kem} file hoá đơn / chứng từ.</div>}
      </CardContent></Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {editable && (batch.status === 'draft' || batch.status === 'rejected') && (
          <Button onClick={onSubmit} disabled={busy}>
            <Send className="mr-1.5 h-4 w-4" /> {busy ? 'Đang nộp…' : 'Nộp đợt để duyệt'}
          </Button>
        )}
        {canApprove && batch.status === 'pending' && (
          <>
            <Button variant="outline" className="text-destructive" disabled={busy} onClick={() => setDecide(false)}>
              <X className="mr-1.5 h-4 w-4" /> Từ chối
            </Button>
            <Button disabled={busy} onClick={() => setDecide(true)}>
              <Check className="mr-1.5 h-4 w-4" /> Duyệt
            </Button>
          </>
        )}
        {canMarkPaid && batch.status === 'approved' && (
          <Button disabled={busy} onClick={() => void onConfirmPaid()}>
            <Banknote className="mr-1.5 h-4 w-4" /> {busy ? 'Đang xử lý…' : 'Đánh dấu đã thanh toán'}
          </Button>
        )}
      </div>

      {decide !== null && (
        <Dialog open onOpenChange={(o) => { if (!o) setDecide(null) }}>
          <DialogContent onClose={() => setDecide(null)} className="max-w-md">
            <DialogHeader>
              <DialogTitle>{decide ? 'Duyệt đợt thanh toán' : 'Từ chối đợt thanh toán'}</DialogTitle>
              <DialogDescription>{batch.employee_name} · Mia đợt {batch.mia_dot} · {fmtDate(batch.tu_ngay)} → {fmtDate(batch.den_ngay)}</DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label>Ghi chú {decide ? '(tuỳ chọn)' : '— nên ghi lý do từ chối'}</Label>
              <Textarea rows={3} value={note} onChange={e => setNote(e.target.value)} maxLength={500} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setDecide(null)} disabled={busy}>Đóng</Button>
              <Button variant={decide ? 'default' : 'destructive'} onClick={onConfirmDecide} disabled={busy}>
                {busy ? 'Đang xử lý…' : decide ? 'Duyệt' : 'Từ chối'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

// ─── Chi tiết 1 đợt thanh toán ───────────────────────────────────────────────

type DetailTab = 'fuel' | 'toll' | 'overnight' | 'summary'

function BatchDetail({ batch: initialBatch, canApprove, canMarkPaid, onBack, onRefreshList }: {
  batch: MiaPaymentBatch
  canApprove: boolean
  canMarkPaid: boolean
  onBack: () => void
  onRefreshList: () => void
}) {
  const [batch, setBatch] = useState(initialBatch)
  const [tab, setTab] = useState<DetailTab>('fuel')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [fuelItems, setFuelItems] = useState<MiaFuelItem[]>([])
  const [tollItems, setTollItems] = useState<MiaTollItem[]>([])
  const [overnightItems, setOvernightItems] = useState<MiaOvernightItem[]>([])
  const [files, setFiles] = useState<MiaInvoiceFile[]>([])

  const editable = batch.status === 'draft' || batch.status === 'rejected'

  const loadAll = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [f, t, o, i] = await Promise.all([
        listMiaFuelItems(batch.id), listMiaTollItems(batch.id),
        listMiaOvernightItems(batch.id), listMiaInvoiceFiles(batch.id),
      ])
      setFuelItems(f); setTollItems(t); setOvernightItems(o); setFiles(i)
    } catch (e) { setError(e instanceof Error ? e.message : 'Không tải được dữ liệu đợt.') }
    finally { setLoading(false) }
  }, [batch.id])
  useEffect(() => { void loadAll() }, [loadAll])

  const tabs: { key: DetailTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'fuel', label: 'Xăng dầu', icon: Fuel },
    { key: 'toll', label: 'Cầu đường', icon: Route },
    { key: 'overnight', label: 'Lưu đêm', icon: Banknote },
    { key: 'summary', label: 'Giấy đề nghị TT', icon: FileText },
  ]

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" className="-ml-2 mb-1" onClick={onBack}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Danh sách đợt thanh toán
          </Button>
          <h1 className="text-xl font-bold">Mia đợt {batch.mia_dot} <StatusBadge status={batch.status} /></h1>
          <p className="text-sm text-muted-foreground">
            {batch.employee_name} · {batch.doi || '—'} · {batch.mac_xe || '—'} {batch.bien_so ? `· ${batch.bien_so}` : ''} · {fmtDate(batch.tu_ngay)} → {fmtDate(batch.den_ngay)}
          </p>
        </div>
      </div>

      {batch.decide_note && (
        <Alert variant={batch.status === 'rejected' ? 'destructive' : 'default'}>
          <AlertTitle>{batch.status === 'rejected' ? 'Lý do từ chối' : 'Ghi chú của người duyệt'}</AlertTitle>
          <AlertDescription>{batch.decide_note} — {batch.decided_by_name}</AlertDescription>
        </Alert>
      )}
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}

      <div className="flex flex-wrap gap-1 border-b">
        {tabs.map(t => {
          const Icon = t.icon
          return (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                tab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}>
              <Icon className="h-4 w-4" /> {t.label}
            </button>
          )
        })}
      </div>

      {loading ? (
        <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-10 w-full" />)}</div>
      ) : (
        <>
          {tab === 'fuel' && (
            <FuelTab batch={batch} batchId={batch.id} editable={editable} items={fuelItems} files={files}
              onItemsChange={setFuelItems} onFilesChange={() => void loadAll()} />
          )}
          {tab === 'toll' && (
            <TollTab batch={batch} batchId={batch.id} editable={editable} items={tollItems} files={files}
              onItemsChange={setTollItems} onFilesChange={() => void loadAll()} />
          )}
          {tab === 'overnight' && (
            <OvernightTab batch={batch} batchId={batch.id} editable={editable} items={overnightItems} files={files}
              onItemsChange={setOvernightItems} onFilesChange={() => void loadAll()} />
          )}
          {tab === 'summary' && (
            <SummaryTab
              batch={batch} editable={editable} canApprove={canApprove} canMarkPaid={canMarkPaid}
              onBatchChange={setBatch}
              onSubmitted={() => { setBatch(b => ({ ...b, status: 'pending' })); onRefreshList() }}
              onDecided={() => { onRefreshList(); onBack() }}
              onPaid={() => { onRefreshList(); onBack() }}
            />
          )}
        </>
      )}
    </div>
  )
}

// ─── Dialog tạo đợt mới ──────────────────────────────────────────────────────

function NewBatchDialog({ lastBatch, onClose, onCreated }: {
  lastBatch: MiaPaymentBatch | null
  onClose: () => void
  onCreated: (b: MiaPaymentBatch) => void
}) {
  const today = new Date().toISOString().slice(0, 10)
  const [miaDot, setMiaDot] = useState('')
  const [tuNgay, setTuNgay] = useState(today)
  const [denNgay, setDenNgay] = useState(today)
  const [doi, setDoi] = useState(lastBatch?.doi ?? '')
  const [macXe, setMacXe] = useState(lastBatch?.mac_xe ?? '')
  const [bienSo, setBienSo] = useState(lastBatch?.bien_so ?? '')
  const [gdddSo, setGdddSo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSave = async () => {
    if (!miaDot.trim()) { setError('Nhập số đợt Mia.'); return }
    if (denNgay < tuNgay) { setError('Khoảng ngày không hợp lệ.'); return }
    setBusy(true); setError(null)
    try {
      const created = await createMiaBatch({
        mia_dot: miaDot.trim(), tu_ngay: tuNgay, den_ngay: denNgay,
        doi: doi.trim() || null, mac_xe: macXe.trim() || null,
        bien_so: bienSo.trim() || null, gddd_so: gdddSo.trim() || null,
      })
      onCreated(created)
    } catch (e) { setError(e instanceof Error ? e.message : 'Không tạo được đợt thanh toán.') }
    finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent onClose={onClose} className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Plus className="h-5 w-5 text-primary" /> Tạo đợt thanh toán Mia mới</DialogTitle>
          <DialogDescription>Người đề nghị lấy theo tài khoản đang đăng nhập. Điền chi tiết bảng kê sau khi tạo.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label>Mia đợt số *</Label><Input value={miaDot} onChange={e => setMiaDot(e.target.value)} placeholder="VD: 164" /></div>
            <div className="space-y-1.5"><Label>Giấy đi đường số</Label><Input value={gdddSo} onChange={e => setGdddSo(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Từ ngày</Label><Input type="date" value={tuNgay} onChange={e => setTuNgay(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Đến ngày</Label><Input type="date" value={denNgay} min={tuNgay} onChange={e => setDenNgay(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Đội</Label><Input value={doi} onChange={e => setDoi(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Mác xe</Label><Input value={macXe} onChange={e => setMacXe(e.target.value)} /></div>
            <div className="space-y-1.5 col-span-2"><Label>Biển số</Label><Input value={bienSo} onChange={e => setBienSo(e.target.value)} /></div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Huỷ</Button>
          <Button onClick={onSave} disabled={busy}>{busy ? 'Đang tạo…' : 'Tạo đợt'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ─── Trang chính ─────────────────────────────────────────────────────────────

export default function MiaPaymentPage() {
  const { profile, hasRole } = useAuth()
  const employeeId = profile?.user.employee_id ?? null
  const canApprove = hasRole('truong_phong', 'admin_luong', 'admin_he_thong')
  const canMarkPaid = hasRole('admin_luong', 'admin_he_thong')

  const [listTab, setListTab] = useState<'mine' | 'approve' | 'paid'>('mine')
  const [mine, setMine] = useState<MiaPaymentBatch[]>([])
  const [pending, setPending] = useState<MiaPaymentBatch[]>([])
  const [approved, setApproved] = useState<MiaPaymentBatch[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [openBatch, setOpenBatch] = useState<MiaPaymentBatch | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const jobs: Promise<void>[] = []
      if (employeeId) jobs.push(listMyMiaBatches(employeeId).then(setMine))
      if (canApprove) jobs.push(listPendingMiaBatches().then(setPending))
      if (canMarkPaid) jobs.push(listApprovedMiaBatches().then(setApproved))
      await Promise.all(jobs)
    } catch (e) { setError(e instanceof Error ? e.message : 'Không tải được danh sách đợt thanh toán.') }
    finally { setLoading(false) }
  }, [employeeId, canApprove, canMarkPaid])
  useEffect(() => { void load() }, [load])

  const onDeleteBatch = async (b: MiaPaymentBatch) => {
    if (!confirm(`Xoá đợt Mia ${b.mia_dot} (nháp)? Không thể hoàn tác.`)) return
    try { await deleteMiaBatch(b.id); setMine(prev => prev.filter(x => x.id !== b.id)) }
    catch (e) { setError(e instanceof Error ? e.message : 'Không xoá được đợt.') }
  }

  if (!employeeId && !canApprove && !canMarkPaid) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-bold flex items-center gap-2"><Banknote className="h-6 w-6 text-primary" /> Thanh toán Mia</h1>
        <Alert variant="warning">
          <AlertTitle>Chưa liên kết hồ sơ nhân viên</AlertTitle>
          <AlertDescription>Tài khoản chưa liên kết hồ sơ nhân viên. Liên hệ quản trị hệ thống.</AlertDescription>
        </Alert>
      </div>
    )
  }

  if (openBatch) {
    return (
      <BatchDetail
        batch={openBatch} canApprove={canApprove} canMarkPaid={canMarkPaid}
        onBack={() => { setOpenBatch(null); void load() }}
        onRefreshList={() => void load()}
      />
    )
  }

  const renderRow = (b: MiaPaymentBatch, showEmployee: boolean) => (
    <TableRow key={b.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setOpenBatch(b)}>
      {showEmployee && <TableCell className="font-medium">{b.employee_name}</TableCell>}
      <TableCell>Đợt {b.mia_dot}</TableCell>
      <TableCell className="whitespace-nowrap text-sm">{fmtDate(b.tu_ngay)} → {fmtDate(b.den_ngay)}</TableCell>
      <TableCell className="text-sm text-muted-foreground">{b.mac_xe || '—'} {b.bien_so ? `· ${b.bien_so}` : ''}</TableCell>
      <TableCell><StatusBadge status={b.status} /></TableCell>
      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{new Date(b.created_at).toLocaleDateString('vi-VN')}</TableCell>
      <TableCell onClick={e => e.stopPropagation()}>
        {b.status === 'draft' && employeeId === b.employee_id && (
          <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10" onClick={() => void onDeleteBatch(b)}>
            <Trash2 className="mr-1 h-3.5 w-3.5" /> Xoá
          </Button>
        )}
      </TableCell>
    </TableRow>
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Banknote className="h-6 w-6 text-primary" /> Thanh toán Mia</h1>
          <p className="text-sm text-muted-foreground">
            Bảng kê xăng dầu · phí cầu đường · lưu đêm — tự tổng hợp thành Giấy đề nghị thanh toán.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RotateCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </Button>
          {employeeId && (
            <Button size="sm" onClick={() => setShowNew(true)}><Plus className="mr-1.5 h-4 w-4" /> Tạo đợt mới</Button>
          )}
        </div>
      </div>

      {error && <Alert variant="destructive"><AlertTitle>Lỗi</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}

      {(canApprove || canMarkPaid) && (
        <div className="flex gap-1 border-b">
          {([
            ...(employeeId ? [['mine', 'Đợt của tôi'] as const] : []),
            ...(canApprove ? [['approve', `Chờ duyệt${pending.length > 0 ? ` (${pending.length})` : ''}`] as const] : []),
            ...(canMarkPaid ? [['paid', `Chờ thanh toán${approved.length > 0 ? ` (${approved.length})` : ''}`] as const] : []),
          ]).map(([key, label]) => (
            <button key={key} onClick={() => setListTab(key)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                listTab === key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}>{label}</button>
          ))}
        </div>
      )}

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {listTab !== 'mine' && <TableHead>Lái xe</TableHead>}
              <TableHead>Đợt</TableHead><TableHead>Thời gian</TableHead><TableHead>Xe</TableHead>
              <TableHead>Trạng thái</TableHead><TableHead>Tạo lúc</TableHead><TableHead></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {listTab === 'mine' && (
              loading && mine.length === 0 ? <TableEmpty colSpan={6}>Đang tải…</TableEmpty>
              : mine.length === 0 ? <TableEmpty colSpan={6}>Bạn chưa có đợt thanh toán Mia nào.</TableEmpty>
              : mine.map(b => renderRow(b, false))
            )}
            {listTab === 'approve' && (
              loading && pending.length === 0 ? <TableEmpty colSpan={7}>Đang tải…</TableEmpty>
              : pending.length === 0 ? <TableEmpty colSpan={7}>Không có đợt nào chờ duyệt. 🎉</TableEmpty>
              : pending.map(b => renderRow(b, true))
            )}
            {listTab === 'paid' && (
              loading && approved.length === 0 ? <TableEmpty colSpan={7}>Đang tải…</TableEmpty>
              : approved.length === 0 ? <TableEmpty colSpan={7}>Không có đợt nào chờ thanh toán.</TableEmpty>
              : approved.map(b => renderRow(b, true))
            )}
          </TableBody>
        </Table>
      </div>

      {showNew && (
        <NewBatchDialog
          lastBatch={mine[0] ?? null}
          onClose={() => setShowNew(false)}
          onCreated={(b) => { setShowNew(false); setMine(prev => [b, ...prev]); setOpenBatch(b) }}
        />
      )}
    </div>
  )
}
