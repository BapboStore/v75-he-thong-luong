import { BarChart3, ClipboardCheck, FileText, Globe2, Home, Megaphone, Send, Settings } from 'lucide-react'
import { PARTY_ORG } from './site'
import { useParty } from './PartyContext'

export interface InternalNavItem {
  to: string
  label: string
  icon: typeof Home
  group: string
  /** Ai thấy mục này (chỉ để hiển thị — quyền thật do máy chủ kiểm) */
  show: (p: NavAccess) => boolean
}

export interface NavAccess { isAdmin: boolean; isDangUy: boolean; isMember: boolean; isManager: boolean }

const any = (p: NavAccess) => p.isAdmin || p.isDangUy || p.isMember || p.isManager
const viewer = (p: NavAccess) => p.isAdmin || p.isDangUy || p.isManager
const council = (p: NavAccess) => p.isAdmin || p.isDangUy

/** Menu Nội bộ, lọc theo vai trò Đảng. */
export const INTERNAL_NAV: readonly InternalNavItem[] = [
  { to: '/noi-bo', label: 'Tổng quan', icon: Home, group: '', show: () => true },
  { to: '/noi-bo/chi-bo/hoat-dong', label: 'Hoạt động & Thông tin', icon: Megaphone, group: PARTY_ORG.pilotBranch, show: any },
  { to: '/noi-bo/chi-bo/kiem-tra', label: 'Kiểm tra, Kiểm soát Kết quả', icon: ClipboardCheck, group: PARTY_ORG.pilotBranch, show: viewer },
  { to: '/noi-bo/dang-uy', label: 'Điều hành Đảng ủy', icon: BarChart3, group: 'Đảng ủy V75', show: council },
  { to: '/noi-bo/van-ban', label: 'Văn bản & Nghị quyết', icon: FileText, group: 'Đảng ủy V75', show: any },
  { to: '/noi-bo/tin-cong-khai', label: 'Tin Cổng công khai', icon: Globe2, group: 'Đảng ủy V75', show: viewer },
  { to: '/noi-bo/bao-cao', label: 'Báo cáo định kỳ', icon: Send, group: 'Đảng ủy V75', show: council },
  { to: '/noi-bo/quan-tri', label: 'Quản trị Đảng bộ', icon: Settings, group: 'Quản trị', show: council },
]

export function useNavAccess(): NavAccess {
  const p = useParty()
  return { isAdmin: p.isAdmin, isDangUy: p.isDangUy, isMember: p.isMember, isManager: p.managedBranchIds.length > 0 }
}
