/**
 * V75 — Bóc tách dữ liệu hoá đơn điện tử (XML) / hoá đơn PDF cho module
 * Thanh toán Mia (Module 7, v0.29).
 *
 * PHƯƠNG ÁN:
 *  - XML (ưu tiên, chính xác nhất): hoá đơn điện tử hợp lệ theo Nghị định
 *    123/2020 & Thông tư 78/2021 luôn có file XML gốc kèm theo bản thể
 *    hiện PDF khi tải từ phần mềm phát hành hoặc cổng tra cứu của Tổng
 *    cục Thuế (hoadondientu.gdt.gov.vn). Đây là DỮ LIỆU CÓ CẤU TRÚC —
 *    đọc thẳng bằng DOMParser, không cần OCR/đoán. Mỗi nhà cung cấp phần
 *    mềm hoá đơn (Viettel, MISA, VNPT, BKAV, Petrolimex...) đặt tên thẻ
 *    hơi khác nhau nên ta dò theo DANH SÁCH TÊN THẺ ỨNG VIÊN (localName,
 *    không phân biệt hoa/thường, không quan tâm namespace) thay vì 1 tên
 *    cố định — bao trùm được đa số hoá đơn thực tế mà không cần biết
 *    trước nhà cung cấp.
 *  - PDF (dự phòng, độ tin cậy thấp hơn): dùng pdfjs-dist đọc lớp text
 *    (chỉ hoạt động với PDF hoá đơn điện tử gốc có text, KHÔNG hoạt động
 *    với ảnh scan hoá đơn giấy — loại đó cần OCR, ngoài phạm vi bản này).
 *    Sau khi có toàn bộ text, dò theo REGEX các nhãn tiếng Việt thường
 *    gặp trên hoá đơn ("Số hoá đơn", "Ký hiệu", "Ngày lập", "Đơn vị bán
 *    hàng" / "Người bán", "Mã số thuế", "Tổng cộng tiền thanh toán"...).
 *    Vì mỗi phần mềm trình bày PDF khác nhau, kết quả PDF LUÔN được đánh
 *    dấu confidence 'low' và bắt buộc người dùng xác nhận trước khi lưu
 *    vào bảng kê — không bao giờ tự động ghi đè.
 *
 * Cả hai đường đều trả về cùng 1 shape ExtractedInvoiceData để UI dùng
 * chung 1 form xác nhận, không cần biết nguồn là XML hay PDF.
 */

export interface ExtractedInvoiceData {
  source: 'xml' | 'pdf'
  /** 'high' = XML đọc đúng thẻ chuẩn; 'low' = PDF dò bằng regex, cần NV xác nhận kỹ. */
  confidence: 'high' | 'low'
  so_hoa_don: string | null
  ky_hieu: string | null
  /** ISO yyyy-mm-dd, hoặc null nếu không dò được ngày hợp lệ. */
  ngay: string | null
  don_vi_ban: string | null
  mst_ban: string | null
  so_luong: number | null
  thue_gtgt: number | null
  tong_cong: number | null
  /** Vài dòng text gốc quanh chỗ tìm thấy — giúp NV đối chiếu nhanh khi nghi ngờ. */
  raw_snippet: string | null
}

const EMPTY: Omit<ExtractedInvoiceData, 'source' | 'confidence'> = {
  so_hoa_don: null, ky_hieu: null, ngay: null, don_vi_ban: null, mst_ban: null,
  so_luong: null, thue_gtgt: null, tong_cong: null, raw_snippet: null,
}

/** Điểm vào chính — tự chọn nhánh XML/PDF theo phần mở rộng + MIME. */
export async function extractInvoiceData(file: File): Promise<ExtractedInvoiceData> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.xml') || file.type.includes('xml')) {
    return extractFromXml(file)
  }
  if (name.endsWith('.pdf') || file.type.includes('pdf')) {
    return extractFromPdf(file)
  }
  return { source: 'pdf', confidence: 'low', ...EMPTY }
}

// =============================================================
// XML — hoá đơn điện tử chuẩn (độ tin cậy cao)
// =============================================================

/** Tên thẻ ứng viên cho từng trường, gom theo các chuẩn phần mềm HĐĐT phổ biến ở VN. */
const XML_TAGS = {
  so_hoa_don: ['shdon', 'sohoadon', 'sohdon', 'shdon_hdon'],
  ky_hieu: ['khhdon', 'khieu', 'kyhieu', 'khmshdon'],
  ngay: ['nlap', 'ngaylap', 'tdlap', 'ngayhdon'],
  don_vi_ban: ['tennban', 'tennguoiban', 'ten'],
  mst_ban: ['mstnban', 'mst'],
  tong_cong: ['tgtttbso', 'tongtienthanhtoan', 'tongtien', 'tgtttbchu'],
  thue_gtgt: ['tgtthue', 'tienthuegtgt', 'thuegtgt'],
} as const

/** Tên thẻ SỐ LƯỢNG / ĐƠN VỊ TÍNH của từng dòng hàng — dùng riêng để dò ra số lít xăng dầu (xem {@link findFuelSoLuongXml}). */
const XML_QTY_TAGS = ['sluong', 'soluong', 'soluongsp']
const XML_UNIT_TAGS = ['dvtinh', 'donvitinh']

function findTagText(root: Element, candidates: readonly string[]): string | null {
  const all = root.getElementsByTagName('*')
  for (const cand of candidates) {
    for (let i = 0; i < all.length; i++) {
      const el = all[i]
      if (el.localName?.toLowerCase() === cand && el.children.length === 0) {
        const t = el.textContent?.trim()
        if (t) return t
      }
    }
  }
  return null
}

/**
 * Số lượng (lít) hoá đơn xăng dầu từ XML — KHÔNG thể chỉ lấy thẻ SLuong đầu
 * tiên như các trường khác vì hoá đơn có thể có NHIỀU dòng hàng khác đơn vị
 * tính (vd vừa xăng vừa dầu nhớt, hoặc kèm phí dịch vụ) — lấy nhầm dòng khác
 * sẽ ra số lít sai. Ghép mỗi thẻ SLuong với thẻ ĐVTinh nằm CÙNG dòng hàng
 * (cùng phần tử cha trực tiếp — đúng theo cấu trúc XML hoá đơn điện tử chuẩn
 * TT78/2021, mỗi dòng hàng là 1 phần tử lặp chứa cả tên hàng/đơn vị tính/số
 * lượng), CHỈ cộng dồn dòng nào có đơn vị tính là "lít" — bỏ qua các dòng
 * khác (phí, dầu nhớt tính theo "chai/lọ"...).
 */
function findFuelSoLuongXml(root: Element): number | null {
  const qtyEls = Array.from(root.getElementsByTagName('*')).filter(
    (el) => el.children.length === 0 && XML_QTY_TAGS.includes(el.localName?.toLowerCase() ?? ''),
  )
  let total = 0
  let matched = false
  for (const qtyEl of qtyEls) {
    const parent = qtyEl.parentElement
    if (!parent) continue
    const unitEl = Array.from(parent.children).find(
      (el) => el.children.length === 0 && XML_UNIT_TAGS.includes(el.localName?.toLowerCase() ?? ''),
    )
    if (unitEl?.textContent && /l[íi]t/i.test(unitEl.textContent)) {
      const v = parseXmlDecimal(qtyEl.textContent)
      if (v != null) { total += v; matched = true }
    }
  }
  return matched ? total : null
}

/**
 * Số tiền VND kiểu Việt Nam (dùng cho text bóc tách từ PDF): dấu chấm/phẩy
 * đều chỉ là phân cách NHÓM NGHÌN, không có phần thập phân (VND không có số
 * lẻ) — vd "2.000.200" = 2 triệu không trăm nghìn hai trăm đồng. Bỏ hết dấu
 * chấm/phẩy rồi parse nguyên. KHÔNG dùng hàm này cho số đọc từ thẻ XML —
 * xem {@link parseXmlMoney}.
 */
function parseVnMoney(raw: string | null): number | null {
  if (!raw) return null
  const digits = raw.replace(/[^\d-]/g, '')
  if (!/\d/.test(digits)) return null
  const n = Number(digits)
  return Number.isFinite(n) ? n : null
}

/**
 * Số đọc từ thẻ SỐ trong XML hoá đơn điện tử (kiểu `decimal` chuẩn XML
 * Schema, vd thẻ `TgTTTBSo`/`SLuong`) — dấu CHẤM ở đây LÀ phần thập phân
 * (theo chuẩn XML), KHÔNG PHẢI phân cách nghìn như cách hiển thị tiếng Việt
 * trên PDF. Từng dùng nhầm {@link parseVnMoney} cho tiền ở đây khiến
 * "1500000.00" (1,5 triệu) bị đọc thành 150000000 (x100, thừa 2 số 0) —
 * phần mềm phát hành hoá đơn nào xuất kèm ".00" là bị lỗi ngay.
 */
function parseXmlDecimal(raw: string | null): number | null {
  if (!raw) return null
  const cleaned = raw.trim().replace(/[^\d.-]/g, '')
  if (!/\d/.test(cleaned)) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

/** Tiền (VND không có số lẻ) đọc từ thẻ XML — xem {@link parseXmlDecimal}. */
function parseXmlMoney(raw: string | null): number | null {
  const n = parseXmlDecimal(raw)
  return n == null ? null : Math.round(n)
}

/**
 * Số lượng (lít...) kiểu Việt Nam CÓ phần thập phân: dấu PHẨY là phân cách
 * thập phân, dấu CHẤM là phân cách nghìn — vd "66,1640" = 66.164;
 * "1.234,5" = 1234.5. Ngược quy ước Anh-Mỹ.
 */
function parseVnQty(raw: string | null): number | null {
  if (!raw) return null
  let s = raw.trim().replace(/[^\d.,-]/g, '')
  if (s === '') return null
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else {
    // Chỉ có chấm: nhiều chấm chắc chắn là phân cách nghìn (vd "1.234") — bỏ hết.
    const dotCount = (s.match(/\./g) || []).length
    if (dotCount > 1) s = s.replace(/\./g, '')
  }
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Ngày HĐĐT thường ở dạng dd/MM/yyyy hoặc yyyy-MM-dd. */
function parseVnDate(raw: string | null): string | null {
  if (!raw) return null
  const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const dmy = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  return null
}

async function extractFromXml(file: File): Promise<ExtractedInvoiceData> {
  const text = await file.text()
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  const perr = doc.getElementsByTagName('parsererror')
  if (perr.length > 0 || !doc.documentElement) {
    return { source: 'xml', confidence: 'low', ...EMPTY, raw_snippet: 'Không đọc được cấu trúc XML.' }
  }
  const root = doc.documentElement
  const tong_cong = parseXmlMoney(findTagText(root, XML_TAGS.tong_cong))
  const so_hoa_don = findTagText(root, XML_TAGS.so_hoa_don)
  return {
    source: 'xml',
    // Có số hoá đơn + tổng tiền coi là đọc tin cậy được; thiếu thì hạ xuống 'low' để NV soát kỹ.
    confidence: so_hoa_don && tong_cong ? 'high' : 'low',
    so_hoa_don,
    ky_hieu: findTagText(root, XML_TAGS.ky_hieu),
    ngay: parseVnDate(findTagText(root, XML_TAGS.ngay)),
    don_vi_ban: findTagText(root, XML_TAGS.don_vi_ban),
    mst_ban: findTagText(root, XML_TAGS.mst_ban),
    // Ghép theo dòng hàng có đơn vị tính "lít" — xem giải thích ở findFuelSoLuongXml().
    so_luong: findFuelSoLuongXml(root),
    thue_gtgt: parseXmlMoney(findTagText(root, XML_TAGS.thue_gtgt)),
    tong_cong,
    raw_snippet: null,
  }
}

// =============================================================
// PDF — hoá đơn có lớp text (độ tin cậy thấp hơn, cần xác nhận)
// =============================================================

let pdfjsReady: Promise<typeof import('pdfjs-dist')> | null = null

/** Nạp pdfjs-dist + trỏ worker theo kiểu bundler của Vite (chỉ nạp 1 lần, dùng chung cho cả phiên). */
export function loadPdfjs() {
  if (!pdfjsReady) {
    pdfjsReady = import('pdfjs-dist').then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.min.mjs',
        import.meta.url,
      ).toString()
      return pdfjs
    })
  }
  return pdfjsReady
}

/**
 * pdfjs trả text theo từng "item" rời rạc theo trình tự vẽ trong PDF, KHÔNG
 * có ký tự xuống dòng giữa các dòng hiển thị trên trang. Nối thẳng bằng dấu
 * cách (cách cũ) biến CẢ TRANG thành 1 dòng dài — khiến mọi regex bóc tách
 * theo nhãn giới hạn trong 1 dòng (`[^\n\r]...`) vô tình khớp NHẦM SANG chữ
 * ở dòng khác (vd nhãn "Đơn vị bán hàng" ăn luôn vài dòng ở giữa tới tận khi
 * gặp "Mã số thuế") — đây là nguyên nhân "Đơn vị bán" đọc sai NV đã báo.
 * Khắc phục: dùng toạ độ Y của từng item (item.transform[5], hệ trục PDF gốc
 * dưới-trái nên Y giảm dần khi xuống trang) để gộp lại thành DÒNG thật, rồi
 * sắp các item trong cùng 1 dòng theo X (trái→phải) trước khi nối.
 */
export async function pdfToText(file: File, pageLimit = 5): Promise<string> {
  const pdfjs = await loadPdfjs()
  const buf = await file.arrayBuffer()
  const doc = await pdfjs.getDocument({ data: buf }).promise
  const pages: string[] = []
  const maxPages = Math.min(doc.numPages, pageLimit) // hoá đơn 1-2 trang; chặn trần tránh file lạc
  const Y_TOLERANCE = 2 // cùng 1 dòng nếu lệch Y trong khoảng này (đơn vị point PDF)
  for (let p = 1; p <= maxPages; p++) {
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    const items = content.items
      .filter((it): it is typeof it & { str: string; transform: number[] } => 'str' in it && it.str.trim() !== '')
      .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5] }))
    // Sắp theo Y giảm dần (trên→dưới trang) rồi X tăng dần (trái→phải) trong cùng 1 dòng.
    items.sort((a, b) => (Math.abs(a.y - b.y) > Y_TOLERANCE ? b.y - a.y : a.x - b.x))
    const lines: string[] = []
    let currentY: number | null = null
    let currentLine: string[] = []
    for (const it of items) {
      if (currentY === null || Math.abs(it.y - currentY) > Y_TOLERANCE) {
        if (currentLine.length > 0) lines.push(currentLine.join(' '))
        currentLine = [it.str]
        currentY = it.y
      } else {
        currentLine.push(it.str)
      }
    }
    if (currentLine.length > 0) lines.push(currentLine.join(' '))
    pages.push(lines.join('\n'))
  }
  return pages.join('\n')
}

/** Regex theo nhãn tiếng Việt — mỗi nhà cung cấp trình bày khác nhau nên đây chỉ là gợi ý. */
function matchLabel(text: string, labels: RegExp): string | null {
  const m = text.match(labels)
  return m?.[1]?.trim() || null
}

/**
 * Số tiền gần nhãn — hoá đơn hay in "1.234.567 đ". Cắt cửa sổ tìm kiếm tại
 * nhãn KẾ TIẾP (nếu có) để không lấy nhầm số của trường sau — vd nhiều hoá
 * đơn ghi "Tiền thuế GTGT: X" (không chịu thuế) ngay trước "Tổng tiền thanh
 * toán: ...", nếu không chặn sẽ lấy nhầm tổng tiền thanh toán làm tiền thuế.
 */
function matchAmountNear(text: string, labelRe: RegExp): number | null {
  const m = text.match(labelRe)
  if (!m || m.index == null) return null
  const start = m.index + m[0].length
  let window = text.slice(start, start + 120)
  const nextLabel = window.search(/Tổng|Cộng|Thuế|Số tiền viết bằng chữ|Người mua|Người bán|Hình thức/i)
  if (nextLabel > 0) window = window.slice(0, nextLabel)
  const nums = window.match(/[\d][\d.,]{3,}/g)
  if (!nums || nums.length === 0) return null
  return parseVnMoney(nums[nums.length - 1])
}

/**
 * Số lượng cạnh đơn vị tính (vd "lít") — vị trí số so với đơn vị đổi tuỳ mẫu
 * hoá đơn: có mẫu in "66,1640 Lít" (số trước), có mẫu in cột "Lít | 66,1640"
 * nên số lại đứng NGAY SAU đơn vị (mẫu MISA meInvoice thực tế). Ưu tiên tìm
 * ngay sau, rồi mới tới ngay trước.
 */
function findQtyNearUnit(text: string): number | null {
  const m = text.match(/l[íi]t/i)
  if (!m || m.index == null) return null
  const idx = m.index
  const after = text.slice(idx + m[0].length, idx + m[0].length + 20)
  const afterNum = after.match(/^\s*([\d]+[.,]?[\d]*)/)
  if (afterNum) return parseVnQty(afterNum[1])
  const before = text.slice(Math.max(0, idx - 20), idx)
  const beforeNum = before.match(/([\d]+[.,]?[\d]*)\s*$/)
  if (beforeNum) return parseVnQty(beforeNum[1])
  return null
}

async function extractFromPdf(file: File): Promise<ExtractedInvoiceData> {
  let text: string
  try {
    text = await pdfToText(file)
  } catch {
    return { source: 'pdf', confidence: 'low', ...EMPTY, raw_snippet: 'Không đọc được text PDF (có thể là bản scan ảnh — nhập tay số liệu, chỉ dùng file này làm chứng từ đính kèm).' }
  }
  if (!text || text.trim().length < 20) {
    return { source: 'pdf', confidence: 'low', ...EMPTY, raw_snippet: 'PDF không có lớp text (ảnh scan) — nhập tay số liệu.' }
  }

  // Bắt buộc dấu ":" ngay sau "Số"/"Số hoá đơn" — tránh dính "Số nhà ..." (địa chỉ)
  // hay "Số lượng"/"Số tài khoản" vốn không có dấu ":" ngay sau "Số".
  const so_hoa_don = matchLabel(text, /S[ốo]\s*(?:hóa\s*đơn|hoá\s*đơn)?\s*:\s*#?\s*([A-Z0-9]{1,10})\b/i)
  const ky_hieu = matchLabel(text, /K[ýy]\s*hi[ệe]u\s*:?\s*([A-Z0-9/-]{4,15})/i)
  const ngayMatch = text.match(/Ng[àa]y\s*(\d{1,2})\s*th[áa]ng\s*(\d{1,2})\s*n[ăa]m\s*(\d{4})/i)
    ?? text.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  const ngay = ngayMatch ? `${ngayMatch[3]}-${ngayMatch[2].padStart(2, '0')}-${ngayMatch[1].padStart(2, '0')}` : null
  const mst_ban = matchLabel(text, /(?:Mã số thuế|MST)\s*(?:người bán|đơn vị bán)?\s*:?\s*([\d.-]{10,14})/i)
  // `m` (multiline): sau khi pdfToText() dựng lại xuống dòng thật theo toạ độ
  // Y, `$` ở đây PHẢI khớp cuối MỖI DÒNG (không phải cuối cả văn bản) mới
  // chặn được việc nuốt nhầm sang dòng kế tiếp.
  let don_vi_ban = matchLabel(text, /(?:Đơn vị bán hàng|Người bán|Đơn vị bán)\s*:?\s*([^\n\r]{3,80}?)(?:\s{2,}|Mã số thuế|MST|Địa chỉ|$)/im)
  if (!don_vi_ban) {
    // Nhiều mẫu HĐĐT (vd MISA meInvoice) KHÔNG có nhãn "Đơn vị bán hàng" —
    // tên người bán thường là DÒNG NGAY TRƯỚC "Mã số thuế" xuất hiện lần đầu
    // (không phải toàn bộ đoạn từ đầu trang — đầu trang còn có số hoá đơn,
    // ký hiệu, ngày lập... nếu lấy hết sẽ dính rác vào tên đơn vị bán).
    const idx = text.search(/Mã\s*số\s*thuế/i)
    if (idx > 2) {
      const linesBefore = text.slice(0, idx).split('\n').map((l) => l.trim()).filter(Boolean)
      const candidate = linesBefore[linesBefore.length - 1]
      if (candidate && candidate.length >= 3 && candidate.length <= 120) don_vi_ban = candidate
    }
  }
  const tong_cong = matchAmountNear(text, /Tổng\s*cộng\s*tiền\s*thanh\s*toán|Tổng\s*tiền\s*thanh\s*toán|Tổng\s*thanh\s*toán/i)
  const thue_gtgt = matchAmountNear(text, /Tiền\s*thuế\s*GTGT|Thuế\s*GTGT/i)
  const so_luong = findQtyNearUnit(text)

  const anyField = so_hoa_don || tong_cong || don_vi_ban
  return {
    source: 'pdf',
    confidence: 'low', // PDF luôn 'low' — layout không chuẩn hoá, bắt buộc NV xác nhận
    so_hoa_don, ky_hieu, ngay, don_vi_ban, mst_ban, so_luong, thue_gtgt, tong_cong,
    raw_snippet: anyField ? text.slice(0, 400) : text.slice(0, 200),
  }
}
