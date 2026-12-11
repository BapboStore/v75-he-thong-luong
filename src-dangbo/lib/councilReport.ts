/**
 * Module 9 · GĐ6 — Báo cáo định kỳ toàn Đảng bộ (mig 061).
 * Dựng mô hình báo cáo từ số liệu party_overview (trực tiếp) hoặc từ snapshot
 * đã chốt, rồi xuất Excel (exceljs) / in-lưu PDF (printHtml của trình duyệt —
 * chữ tiếng Việt chuẩn, chọn/copy được). Cấp Bộ không truy cập hệ thống:
 * file xuất ra được gửi theo đường văn bản.
 */
import { supabase } from '@/lib/supabase'
import { escapeHtml, printHtml } from '@/lib/printDoc'
import { PARTY_ORG } from './site'
import { ANN_KIND_LABEL } from './party'
import { completionRate, type OverviewBranch, type PeriodType } from './partyReview'

function fail(e: { message: string } | null): void {
  if (e) throw new Error(e.message)
}

export interface BranchReportRef { branch_id: string; period_label: string; status: 'submitted' | 'received'; submitted_at: string; note: string | null }

export interface CouncilReport {
  id: string; period_type: PeriodType; period_start: string; period_end: string; period_label: string
  snapshot: { branches: OverviewBranch[]; branch_reports: BranchReportRef[] }
  note: string | null; finalized_by_name: string | null; finalized_at: string
}

export interface ReportModel {
  periodLabel: string; from: string; to: string; note: string
  totals: { branches: number; members: number; announcements: number; required: number; approved: number; pending: number; revision_needed: number; not_submitted: number; rate: number | null }
  byBranch: { name: string; members: number; announcements: number; required: number; approved: number; pending: number; revision_needed: number; not_submitted: number; rate: number | null; reported: string }[]
  byTask: { branch: string; title: string; kind: string; required: number; approved: number; pending: number; revision_needed: number; not_submitted: number; avg: number | null }[]
  finalized: { by: string | null; at: string } | null
}

/** Dựng báo cáo từ số liệu chi bộ + tình trạng báo cáo chi bộ của kỳ. */
export function buildReportModel(
  periodLabel: string, from: string, to: string, branches: OverviewBranch[], branchReports: BranchReportRef[], note: string,
  finalized: ReportModel['finalized'] = null,
): ReportModel {
  const t = { branches: branches.length, members: 0, announcements: 0, required: 0, approved: 0, pending: 0, revision_needed: 0, not_submitted: 0, rate: null as number | null }
  const byBranch: ReportModel['byBranch'] = []
  const byTask: ReportModel['byTask'] = []
  for (const b of branches) {
    const s = b.stats.totals
    t.members += b.stats.members; t.announcements += s.announcements; t.required += s.required
    t.approved += s.approved; t.pending += s.pending; t.revision_needed += s.revision_needed; t.not_submitted += s.not_submitted
    const rep = branchReports.find((r) => r.branch_id === b.branch_id)
    byBranch.push({
      name: b.name, members: b.stats.members, announcements: s.announcements, required: s.required, approved: s.approved,
      pending: s.pending, revision_needed: s.revision_needed, not_submitted: s.not_submitted,
      rate: completionRate(s.approved, s.required),
      reported: rep ? (rep.status === 'received' ? 'Đã gửi, Đảng ủy đã nhận' : 'Đã gửi, chờ xác nhận') : 'Chưa gửi',
    })
    for (const a of b.stats.announcements) {
      byTask.push({
        branch: b.name, title: a.title, kind: ANN_KIND_LABEL[a.kind] ?? a.kind, required: a.required, approved: a.approved,
        pending: a.pending, revision_needed: a.revision_needed, not_submitted: a.not_submitted,
        avg: a.avg_score_pct == null ? null : Number(a.avg_score_pct),
      })
    }
  }
  t.rate = completionRate(t.approved, t.required)
  return { periodLabel, from, to, note, totals: t, byBranch, byTask, finalized }
}

const pct = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('vi-VN')}%`)
const vnDate = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y}` }

export function reportFileBase(m: ReportModel): string {
  return `Bao_cao_Dang_bo_V75_${m.periodLabel.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '_')}`
}

// ---------- Excel ----------
export async function exportReportExcel(m: ReportModel): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Phần mềm lưu hành nội bộ V75'
  const bold = { bold: true }
  const border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } } as const

  const s1 = wb.addWorksheet('Tổng hợp')
  s1.columns = [{ width: 44 }, { width: 20 }]
  s1.addRow([PARTY_ORG.name.toUpperCase()]).font = bold
  s1.addRow([`BÁO CÁO KẾT QUẢ THỰC HIỆN NHIỆM VỤ — ${m.periodLabel.toUpperCase()}`]).font = { bold: true, size: 13 }
  s1.addRow([`Từ ${vnDate(m.from)} đến ${vnDate(m.to)}`])
  if (m.finalized) s1.addRow([`Số liệu đã chốt ngày ${new Date(m.finalized.at).toLocaleString('vi-VN')}${m.finalized.by ? ` (${m.finalized.by})` : ''}`])
  s1.addRow([])
  const rows: [string, string | number][] = [
    ['Số chi bộ trực thuộc', m.totals.branches], ['Số đảng viên', m.totals.members], ['Số nhiệm vụ đã triển khai', m.totals.announcements],
    ['Lượt yêu cầu thực hiện', m.totals.required], ['Đạt', m.totals.approved], ['Chờ kiểm tra', m.totals.pending],
    ['Yêu cầu bổ sung', m.totals.revision_needed], ['Chưa nộp', m.totals.not_submitted], ['Tỷ lệ hoàn thành', pct(m.totals.rate)],
  ]
  for (const r of rows) { const row = s1.addRow(r); row.eachCell((c) => { c.border = border }) }
  if (m.note) { s1.addRow([]); s1.addRow(['Đánh giá, nhận xét của Đảng ủy']).font = bold; s1.addRow([m.note]).alignment = { wrapText: true } }

  const s2 = wb.addWorksheet('Theo chi bộ')
  s2.columns = [{ header: 'Chi bộ', width: 40 }, { header: 'Đảng viên', width: 11 }, { header: 'Nhiệm vụ', width: 10 },
    { header: 'Lượt yêu cầu', width: 13 }, { header: 'Đạt', width: 8 }, { header: 'Chờ kiểm tra', width: 13 },
    { header: 'Yêu cầu bổ sung', width: 16 }, { header: 'Chưa nộp', width: 10 }, { header: 'Tỷ lệ HT', width: 10 }, { header: 'Báo cáo chi bộ', width: 26 }]
  for (const b of m.byBranch) s2.addRow([b.name, b.members, b.announcements, b.required, b.approved, b.pending, b.revision_needed, b.not_submitted, pct(b.rate), b.reported])
  s2.getRow(1).font = bold
  s2.eachRow((r) => r.eachCell((c) => { c.border = border }))

  const s3 = wb.addWorksheet('Theo nhiệm vụ')
  s3.columns = [{ header: 'Chi bộ', width: 34 }, { header: 'Nhiệm vụ', width: 48 }, { header: 'Loại', width: 18 },
    { header: 'Lượt yêu cầu', width: 13 }, { header: 'Đạt', width: 8 }, { header: 'Chờ kiểm tra', width: 13 },
    { header: 'Yêu cầu bổ sung', width: 16 }, { header: 'Chưa nộp', width: 10 }, { header: 'Điểm TB trắc nghiệm', width: 18 }]
  for (const t of m.byTask) s3.addRow([t.branch, t.title, t.kind, t.required, t.approved, t.pending, t.revision_needed, t.not_submitted, t.avg == null ? '—' : `${t.avg}%`])
  s3.getRow(1).font = bold
  s3.eachRow((r) => r.eachCell((c) => { c.border = border; c.alignment = { wrapText: true, vertical: 'top' } }))

  const buf = await wb.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url; a.download = `${reportFileBase(m)}.xlsx`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

// ---------- In / Lưu PDF (thể thức văn bản Đảng) ----------
export function reportHtml(m: ReportModel, today: Date = new Date()): string {
  const e = escapeHtml
  const th = (cols: string[]) => `<tr>${cols.map((c) => `<th>${e(c)}</th>`).join('')}</tr>`
  const branchRows = m.byBranch.map((b, i) => `<tr><td class="c">${i + 1}</td><td>${e(b.name)}</td><td class="r">${b.members}</td><td class="r">${b.announcements}</td><td class="r">${b.required}</td><td class="r">${b.approved}</td><td class="r">${b.pending}</td><td class="r">${b.revision_needed}</td><td class="r">${b.not_submitted}</td><td class="r"><b>${e(pct(b.rate))}</b></td><td>${e(b.reported)}</td></tr>`).join('')
  const taskRows = m.byTask.length === 0 ? '<tr><td colspan="9" class="c"><i>Không có nhiệm vụ nào trong kỳ.</i></td></tr>'
    : m.byTask.map((t, i) => `<tr><td class="c">${i + 1}</td><td>${e(t.branch)}</td><td>${e(t.title)}</td><td class="r">${t.required}</td><td class="r">${t.approved}</td><td class="r">${t.pending}</td><td class="r">${t.revision_needed}</td><td class="r">${t.not_submitted}</td><td class="r">${t.avg == null ? '—' : `${t.avg}%`}</td></tr>`).join('')
  return `
<table class="head"><tr>
  <td class="c"><div>${e(PARTY_ORG.name.toUpperCase())}</div><div><b>ĐẢNG ỦY</b></div><div>*</div><div>Số: &nbsp; &nbsp; &nbsp; -BC/ĐU</div></td>
  <td class="c"><div><b><u>ĐẢNG CỘNG SẢN VIỆT NAM</u></b></div><div style="height:6mm"></div>
    <div><i>Hà Nội, ngày ${today.getDate()} tháng ${today.getMonth() + 1} năm ${today.getFullYear()}</i></div></td>
</tr></table>
<h1>BÁO CÁO</h1>
<h2>Kết quả thực hiện nhiệm vụ học tập, quán triệt Nghị quyết và công tác Đảng<br>${e(m.periodLabel)} (từ ${vnDate(m.from)} đến ${vnDate(m.to)})</h2>
${m.finalized ? `<p class="muted c">Số liệu đã chốt ngày ${e(new Date(m.finalized.at).toLocaleString('vi-VN'))}</p>` : '<p class="muted c">Số liệu tạm tính tại thời điểm in (chưa chốt)</p>'}
<h3>I. KẾT QUẢ CHUNG</h3>
<p>Toàn Đảng bộ có <b>${m.totals.branches}</b> chi bộ trực thuộc với <b>${m.totals.members}</b> đảng viên. Trong kỳ, các chi bộ đã triển khai <b>${m.totals.announcements}</b> nhiệm vụ,
tổng cộng <b>${m.totals.required}</b> lượt yêu cầu đảng viên thực hiện; kết quả: <b>${m.totals.approved}</b> lượt Đạt, ${m.totals.pending} lượt chờ kiểm tra,
${m.totals.revision_needed} lượt phải bổ sung, ${m.totals.not_submitted} lượt chưa nộp. Tỷ lệ hoàn thành: <b>${e(pct(m.totals.rate))}</b>.</p>
<h3>II. KẾT QUẢ THEO CHI BỘ</h3>
<table class="grid">${th(['TT', 'Chi bộ', 'Đảng viên', 'Nhiệm vụ', 'Lượt YC', 'Đạt', 'Chờ KT', 'Bổ sung', 'Chưa nộp', 'Tỷ lệ HT', 'Báo cáo chi bộ'])}${branchRows}</table>
<h3>III. KẾT QUẢ THEO TỪNG NHIỆM VỤ</h3>
<table class="grid">${th(['TT', 'Chi bộ', 'Nhiệm vụ', 'Lượt YC', 'Đạt', 'Chờ KT', 'Bổ sung', 'Chưa nộp', 'Điểm TB'])}${taskRows}</table>
<h3>IV. ĐÁNH GIÁ, NHẬN XÉT</h3>
<p class="pre">${m.note ? e(m.note) : '<i>(Đảng ủy bổ sung đánh giá trước khi ký ban hành.)</i>'}</p>
<table class="foot"><tr>
  <td><b><i>Nơi nhận:</i></b><br>- Đảng ủy cấp trên,<br>- Các chi bộ trực thuộc,<br>- Lưu Văn phòng Đảng ủy.</td>
  <td class="c"><b>T/M ĐẢNG ỦY</b><br><b>BÍ THƯ</b><div style="height:22mm"></div></td>
</tr></table>`
}

const REPORT_CSS = `
  body { font-size: 13pt; line-height: 1.35; }
  .c { text-align: center; } .r { text-align: right; } .muted { color: #555; font-size: 11pt; } .pre { white-space: pre-wrap; }
  table.head, table.foot { width: 100%; } table.head td, table.foot td { width: 50%; vertical-align: top; font-size: 12pt; }
  h1 { text-align: center; font-size: 15pt; margin: 8mm 0 1mm; } h2 { text-align: center; font-size: 13pt; margin: 0 0 3mm; font-weight: bold; }
  h3 { font-size: 13pt; margin: 5mm 0 2mm; }
  table.grid { width: 100%; font-size: 10.5pt; } table.grid th, table.grid td { border: 1px solid #000; padding: 2px 4px; vertical-align: top; }
  table.grid th { background: #eee; } table.foot { margin-top: 8mm; }
`

export function printReport(m: ReportModel): void {
  printHtml({ title: reportFileBase(m), body: reportHtml(m), css: REPORT_CSS, margin: '15mm 15mm 15mm 25mm' })
}

// ---------- Chốt số liệu ----------
export async function listCouncilReports(): Promise<CouncilReport[]> {
  const { data, error } = await supabase.from('party_council_reports').select('*').order('period_start', { ascending: false }).limit(100)
  fail(error)
  return (data ?? []) as CouncilReport[]
}

export async function finalizeCouncilReport(type: PeriodType, date: string, note: string): Promise<void> {
  const { error } = await supabase.rpc('party_council_report_finalize', { p_type: type, p_date: date, p_note: note })
  fail(error)
}

export async function listBranchReportsOfPeriod(type: PeriodType, from: string): Promise<BranchReportRef[]> {
  const { data, error } = await supabase.from('party_branch_reports')
    .select('branch_id, period_label, status, submitted_at, note').eq('period_type', type).eq('period_start', from)
  fail(error)
  return (data ?? []) as BranchReportRef[]
}
