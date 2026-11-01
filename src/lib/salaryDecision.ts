/**
 * In quyết định nâng lương (v0.47) — MẪU TẠM.
 * ► User sẽ gửi mẫu quyết định chính thức (ghi nợ trong TOM_TAT_TOAN_BO_PHIEN.md);
 *   khi có mẫu chỉ cần sửa `buildSalaryDecisionHtml` — dữ liệu đã đủ.
 */
import { ORG, PRINT_HEADER } from '@/lib/org'
import { escapeHtml, printHtml } from '@/lib/printDoc'
import { LOAI_LABEL, fmtDate } from '@/lib/salaryHistory'
import type { EmployeeFull, EmployeeSalaryHistory } from '@/lib/types'

export interface SalaryDecisionData {
  emp: Pick<EmployeeFull, 'ho_ten' | 'gioi_tinh' | 'chuc_vu'>
  deptName: string
  row: EmployeeSalaryHistory
  prev: EmployeeSalaryHistory | null
  ngachName: (code: string | null) => string
  /** Hạn xét nâng lần sau (đã tính theo chu kỳ ngạch) */
  nextDate: string | null
}

const n2 = (n: number | null | undefined) => (n == null ? '…' : Number(n).toFixed(2).replace('.', ','))

const DECISION_CSS = `
  .doc { font-size: 14pt; line-height: 1.45; }
  .head { display: flex; justify-content: space-between; text-align: center; }
  .head > div { width: 48%; }
  .up { text-transform: uppercase; }
  .b { font-weight: bold; }
  .i { font-style: italic; }
  .rule { width: 35%; margin: 2px auto 0; border-top: 1px solid #000; }
  h1 { font-size: 14pt; text-align: center; margin: 28px 0 0; }
  .sub { text-align: center; font-weight: bold; }
  .who { text-align: center; font-weight: bold; text-transform: uppercase; margin: 18px 0 10px; }
  p { margin: 6px 0; text-align: justify; text-indent: 1cm; }
  .sign { display: flex; justify-content: space-between; margin-top: 24px; font-size: 12pt; }
  .sign .r { text-align: center; width: 45%; font-size: 14pt; }
  .draft { margin-top: 30px; font-size: 9pt; color: #777; text-align: center; font-style: italic; }
`

export function buildSalaryDecisionHtml(d: SalaryDecisionData): string {
  const { emp, row, prev } = d
  const xung = /n[uữ]/i.test(emp.gioi_tinh ?? '') ? 'bà' : 'ông'
  const loai = LOAI_LABEL[row.loai].toLowerCase()
  const isTnvk = row.loai === 'tnvk'
  const [y, m, dd] = (row.ngay_qd ?? '').split('-')
  const ngayQd = row.ngay_qd ? `ngày ${dd} tháng ${m} năm ${y}` : 'ngày …… tháng …… năm ……'
  const so = row.so_qd ? escapeHtml(row.so_qd) : '……/QĐ-V75'

  const dieu1 = isTnvk
    ? `Hưởng phụ cấp thâm niên vượt khung ${n2(row.tnvk_percent)}% đối với ${xung} <b>${escapeHtml(emp.ho_ten)}</b>,
       ${escapeHtml(emp.chuc_vu ?? '')} ${escapeHtml(d.deptName)}, ngạch ${escapeHtml(d.ngachName(row.ngach_code))}
       (mã ${escapeHtml(row.ngach_code ?? '')}), bậc ${row.bac ?? '…'}, hệ số ${n2(row.he_so)}, kể từ ngày ${fmtDate(row.ngay_huong)}.`
    : `Nâng bậc lương (${escapeHtml(loai)}) đối với ${xung} <b>${escapeHtml(emp.ho_ten)}</b>,
       ${escapeHtml(emp.chuc_vu ?? '')} ${escapeHtml(d.deptName)}:
       từ bậc ${prev?.bac ?? '…'}, hệ số ${n2(prev?.he_so)} ngạch ${escapeHtml(d.ngachName(prev?.ngach_code ?? null))}
       lên bậc ${row.bac ?? '…'}, hệ số ${n2(row.he_so)} ngạch ${escapeHtml(d.ngachName(row.ngach_code))}
       (mã ${escapeHtml(row.ngach_code ?? '')}), kể từ ngày ${fmtDate(row.ngay_huong)}.`
      + (d.nextDate ? ` Thời gian xét nâng bậc lương lần sau tính từ ngày ${fmtDate(row.ngay_huong)}.` : '')

  return `<div class="doc">
  <div class="head">
    <div><div class="up">${escapeHtml(PRINT_HEADER.parentName)}</div><div class="b up">${escapeHtml(ORG.name)}</div><div class="rule"></div>
      <div style="margin-top:6px">Số: ${so}</div></div>
    <div><div class="b">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div><div class="b">Độc lập - Tự do - Hạnh phúc</div><div class="rule"></div>
      <div class="i" style="margin-top:6px">${escapeHtml(PRINT_HEADER.place)}, ${ngayQd}</div></div>
  </div>
  <h1>QUYẾT ĐỊNH</h1>
  <div class="sub">Về việc ${isTnvk ? 'hưởng phụ cấp thâm niên vượt khung' : 'nâng bậc lương'} đối với ${xung} ${escapeHtml(emp.ho_ten)}</div>
  <div class="rule" style="width:20%"></div>
  <div class="who">GIÁM ĐỐC ${escapeHtml(ORG.name)}</div>
  <p class="i">Căn cứ ……………………………………………………………………………………;</p>
  <p class="i">Căn cứ ……………………………………………………………………………………;</p>
  <p class="i">Xét đề nghị của Trưởng phòng Tổ chức Hành chính,</p>
  <div class="who" style="text-transform:none">QUYẾT ĐỊNH:</div>
  <p><b>Điều 1.</b> ${dieu1}</p>
  <p><b>Điều 2.</b> Quyết định có hiệu lực kể từ ngày ký.${row.ghi_chu ? ' ' + escapeHtml(row.ghi_chu) : ''}</p>
  <p><b>Điều 3.</b> Trưởng phòng Tổ chức Hành chính, Trưởng phòng Kế toán Tài chính, các phòng ban liên quan và ${xung} ${escapeHtml(emp.ho_ten)} chịu trách nhiệm thi hành Quyết định này./.</p>
  <div class="sign">
    <div><b class="i">Nơi nhận:</b><br>- Như Điều 3;<br>- Lưu: VT, TCHC.</div>
    <div class="r"><b>GIÁM ĐỐC</b><br><br><br><br><br><b>${escapeHtml(PRINT_HEADER.directorName)}</b></div>
  </div>
  <div class="draft">Mẫu tạm của phần mềm — sẽ thay bằng mẫu quyết định chính thức của đơn vị.</div>
</div>`
}

export function printSalaryDecision(d: SalaryDecisionData): void {
  printHtml({ title: `QĐ nâng lương ${d.emp.ho_ten}`, body: buildSalaryDecisionHtml(d), css: DECISION_CSS, margin: '20mm 15mm 20mm 30mm' })
}
