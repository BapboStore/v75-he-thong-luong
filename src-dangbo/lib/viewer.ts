import { useAuth } from '@/contexts/AuthContext'
import { useParty } from './PartyContext'
import { watermarkText } from './partyReview'

/** Dòng chữ dấu chìm cho NGƯỜI ĐANG XEM (họ tên + mã đảng viên + thời điểm mở). */
export function useViewerWatermark(): () => string {
  const { profile } = useAuth()
  const party = useParty()
  const name = profile?.employee?.ho_ten ?? party.ctx?.member?.full_name ?? ''
  const code = party.ctx?.member?.party_code ?? null
  return () => watermarkText(name, code, new Date())
}
