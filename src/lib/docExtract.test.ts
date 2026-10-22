/**
 * Test bóc tách văn bản đến (v0.33) — mẫu dựng theo thể thức NĐ 30/2020:
 * thứ tự dòng kiểu DOCX (từng ô bảng) và kiểu PDF (2 cột gộp cùng dòng).
 */
import { describe, expect, it } from 'vitest'
import {
  buildDocFileName, classifyDoc, expandIssuerCode, issuerCodeFromSo, learnIssuers, looksGarbled,
  mergeDocFields, parseFileName, parseOfficialDoc, toOrgCase,
} from './docExtract'

const CONG_VAN_PDF = `BỘ QUỐC PHÒNG CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
CỤC TÀI CHÍNH Độc lập - Tự do - Hạnh phúc
Số: 1234 / CTC - KH Hà Nội, ngày 05 tháng 10 năm 2026
V/v báo cáo quyết toán kinh phí
năm 2026
Kính gửi: Các đơn vị trực thuộc.
Thực hiện chỉ đạo của Thủ trưởng Bộ, Cục Tài chính đề nghị các đơn vị tổng hợp số liệu,
báo cáo về Cục Tài chính trước ngày 20/10/2026 để tổng hợp.
Căn cứ Quyết định số 12/QĐ-BQP ngày 15/01/2026 của Bộ Quốc phòng.`

const QUYET_DINH_DOCX = `ỦY BAN NHÂN DÂN
THÀNH PHỐ HÀ NỘI
Số: 56/QĐ-UBND
CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc
Hà Nội, ngày 1 tháng 9 năm 2026
QUYẾT ĐỊNH
Về việc nâng bậc lương thường xuyên
cho cán bộ, công chức
CHỦ TỊCH ỦY BAN NHÂN DÂN THÀNH PHỐ
Căn cứ Luật Tổ chức chính quyền địa phương ngày 19 tháng 6 năm 2015;
Điều 3. Quyết định có hiệu lực kể từ ngày ký. Các đơn vị hoàn thành trong thời hạn 05 ngày làm việc kể từ ngày ký.`

const KE_HOACH = `ĐẢNG BỘ KHỐI CƠ QUAN ĐẢNG CỘNG SẢN VIỆT NAM
ĐẢNG ỦY V75
*
Số 05-KH/ĐU Hà Nội, ngày 10 tháng 10 năm 2026
KẾ HOẠCH
TỔ CHỨC HỘI NGHỊ SƠ KẾT CÔNG TÁC QUÝ III
I. MỤC ĐÍCH
Các chi bộ chuẩn bị báo cáo, chậm nhất ngày 25 tháng 10 gửi về Văn phòng Đảng ủy.`

describe('parseOfficialDoc', () => {
  it('công văn PDF 2 cột gộp dòng', () => {
    const f = parseOfficialDoc(CONG_VAN_PDF)
    expect(f.so_ky_hieu).toBe('1234/CTC-KH')
    expect(f.ngay_van_ban).toBe('2026-10-05')
    expect(f.noi_ban_hanh).toBe('Cục Tài chính')
    expect(f.trich_yeu).toBe('Báo cáo quyết toán kinh phí năm 2026')
    expect(f.deadline).toBe('2026-10-20') // bỏ qua ngày 15/01 của văn bản viện dẫn
    expect(f.deadline_note).toContain('trước ngày 20/10/2026')
  })

  it('quyết định DOCX + hạn tương đối theo ngày làm việc', () => {
    const f = parseOfficialDoc(QUYET_DINH_DOCX)
    expect(f.so_ky_hieu).toBe('56/QĐ-UBND')
    expect(f.ngay_van_ban).toBe('2026-09-01')
    expect(f.noi_ban_hanh).toBe('Ủy ban nhân dân thành phố Hà Nội')
    expect(f.trich_yeu).toBe('Quyết định về việc nâng bậc lương thường xuyên cho cán bộ, công chức')
    // 01/09/2026 là thứ Ba → +5 ngày làm việc = thứ Ba 08/09
    expect(f.deadline).toBe('2026-09-08')
  })

  it('kế hoạch văn bản Đảng, hạn không ghi năm', () => {
    const f = parseOfficialDoc(KE_HOACH)
    expect(f.so_ky_hieu).toBe('05-KH/ĐU')
    expect(f.ngay_van_ban).toBe('2026-10-10')
    expect(f.noi_ban_hanh).toBe('Đảng ủy V75')
    expect(f.trich_yeu).toBe('Kế hoạch tổ chức hội nghị sơ kết công tác quý iii')
    expect(f.deadline).toBe('2026-10-25')
  })

  it('text rỗng (PDF scan) → toàn null', () => {
    const f = parseOfficialDoc('   \n ')
    expect(Object.values(f).every(v => v === null)).toBe(true)
  })
})

describe('trích yếu không ăn sang câu nội dung', () => {
  it('kế hoạch: dòng thân bài viết hoa chữ đầu không bị nối', () => {
    const f = parseOfficialDoc([
      'Số: 56/KH-UBND Hà Nội, ngày 01 tháng 10 năm 2026',
      'KẾ HOẠCH',
      'Tổ chức hội thao năm 2026',
      'Các đơn vị đăng ký chậm nhất ngày 15/10/2026.',
    ].join('\n'))
    expect(f.trich_yeu).toBe('Kế hoạch tổ chức hội thao năm 2026')
    expect(f.deadline).toBe('2026-10-15')
  })
})

describe('classifyDoc', () => {
  const cats = [
    { id: 'tc', name: 'Tài chính', keywords: ['kinh phí', 'quyết toán', 'ngân sách'] },
    { id: 'cb', name: 'Tổ chức cán bộ', keywords: ['nâng bậc', 'bổ nhiệm', 'cán bộ'] },
  ]
  it('chọn đầu mục khớp nhiều từ khoá nhất', () => {
    expect(classifyDoc(cats, parseOfficialDoc(CONG_VAN_PDF))).toBe('tc')
    expect(classifyDoc(cats, parseOfficialDoc(QUYET_DINH_DOCX))).toBe('cb')
  })
  it('không khớp → null', () => {
    expect(classifyDoc(cats, { trich_yeu: 'Giấy mời họp giao ban' })).toBeNull()
  })
})

describe('buildDocFileName', () => {
  it('ghép số ký hiệu + ngày + trích yếu, giữ phần mở rộng', () => {
    expect(buildDocFileName(
      { so_ky_hieu: '1234/CTC-KH', ngay_van_ban: '2026-10-05', trich_yeu: 'Báo cáo quyết toán' },
      'scan_001.PDF',
    )).toBe('2026.10.05_1234-CTC-KH_Báo cáo quyết toán.pdf')
  })
  it('không có thông tin → giữ tên gốc', () => {
    expect(buildDocFileName({}, 'abc.docx')).toBe('abc.docx')
  })
})

describe('parseFileName + mergeDocFields', () => {
  const NAME = '01_2026.09.09_3155-TCCB-QLCB_Thông tin Nghị định 233 về đánh giá, xếp loại viên chức.pdf'
  it('đọc ngày, số ký hiệu, trích yếu, nơi ban hành từ tên file đặt chuẩn', () => {
    expect(parseFileName(NAME)).toEqual({
      so_ky_hieu: '3155/TCCB-QLCB',
      ngay_van_ban: '2026-09-09',
      trich_yeu: 'Thông tin Nghị định 233 về đánh giá, xếp loại viên chức',
      noi_ban_hanh: 'TCCB',
    })
    expect(parseFileName('233-2026-NĐ-CP_Nghị định đánh giá.pdf').so_ky_hieu).toBe('233/2026/NĐ-CP')
  })
  it('tên file không có số ký hiệu → không tin ngày (tránh ngày quét)', () => {
    expect(parseFileName('scan_2026.10.11.pdf')).toEqual({ so_ky_hieu: null, ngay_van_ban: null, trich_yeu: null, noi_ban_hanh: null })
  })
  it('bù chỗ trống: nội dung hỏng → lấy từ tên file', () => {
    const f = mergeDocFields(parseOfficialDoc('36: 3,l65ITCCB-QLCB ngdy O9'), parseFileName(NAME))
    expect(f.so_ky_hieu).toBe('3155/TCCB-QLCB')
    expect(f.ngay_van_ban).toBe('2026-09-09')
    expect(f.trich_yeu).toContain('Nghị định 233')
  })
  it('nội dung tốt → nơi ban hành + trích yếu lấy từ nội dung', () => {
    const f = mergeDocFields(parseOfficialDoc(CONG_VAN_PDF), parseFileName('cv.pdf'))
    expect(f.noi_ban_hanh).toBe('Cục Tài chính')
    expect(f.so_ky_hieu).toBe('1234/CTC-KH')
  })
})

describe('looksGarbled', () => {
  it('lớp chữ OCR hỏng của máy quét → true', () => {
    const bad = 'Ngiry 26/6/2026, pht dd ban hanh Nghi dlnh sri 23312026ND-CP thinh quy dinh v6 drinh giri, x€p lo4i chdt luqng d6i vdi don vi sg nghigp c6ng lfp vd vi6n chric, c6 hiQu lgc thi hdnh tir ngdy 0l/7/2026, thay th6 cho Nghf ttinh s6 90 cria Chinh phrl. '.repeat(3)
    expect(looksGarbled(bad)).toBe(true)
  })
  it('văn bản tiếng Việt chuẩn → false', () => {
    expect(looksGarbled(CONG_VAN_PDF + ' ' + QUYET_DINH_DOCX)).toBe(false)
  })
  it('gần như không có chữ → true', () => {
    expect(looksGarbled('  12 ')).toBe(true)
  })
})

describe('nơi ban hành', () => {
  it('viết hoa đúng quy tắc tên cơ quan', () => {
    expect(toOrgCase('VỤ TỔ CHỨC CÁN BỘ')).toBe('Vụ Tổ chức cán bộ')
    expect(toOrgCase('BỘ NỘI VỤ')).toBe('Bộ Nội vụ')
    expect(toOrgCase('SỞ TÀI CHÍNH THÀNH PHỐ HỒ CHÍ MINH')).toBe('Sở Tài chính thành phố Hồ Chí Minh')
  })
  it('lấy cơ quan ban hành (dòng dưới), không lấy cơ quan chủ quản', () => {
    const f = parseOfficialDoc([
      'BỘ NỘI VỤ CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
      'VỤ TỔ CHỨC CÁN BỘ Độc lập - Tự do - Hạnh phúc',
      'Số: 3155/TCCB-QLCB Hà Nội, ngày 09 tháng 9 năm 2026',
    ].join('\n'))
    expect(f.noi_ban_hanh).toBe('Vụ Tổ chức cán bộ')
  })
  it('mã cơ quan trong số ký hiệu', () => {
    expect(issuerCodeFromSo('3155/TCCB-QLCB')).toBe('TCCB')
    expect(issuerCodeFromSo('56/QĐ-UBND')).toBe('UBND')
    expect(issuerCodeFromSo('233/2026/NĐ-CP')).toBe('CP')
  })
  it('mã → tên: ưu tiên tên người dùng đã sửa, rồi từ điển', () => {
    expect(expandIssuerCode('TCCB')).toBe('Vụ Tổ chức cán bộ')
    const learned = learnIssuers([
      { so_ky_hieu: '12/TCCB-QLCB', noi_ban_hanh: 'Vụ Tổ chức Cán bộ' },
      { so_ky_hieu: '13/XYZ-A', noi_ban_hanh: 'XYZ' },
    ])
    expect(expandIssuerCode('TCCB', learned)).toBe('Vụ Tổ chức Cán bộ')
    expect(expandIssuerCode('XYZ', learned)).toBe('XYZ')
  })
})
