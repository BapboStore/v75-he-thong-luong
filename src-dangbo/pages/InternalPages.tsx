import { Link } from 'react-router-dom'
import { Construction } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { InternalLayout } from '@dangbo/components/InternalLayout'
import { INTERNAL_NAV, useNavAccess } from '@dangbo/lib/nav'
import { useParty } from '@dangbo/lib/PartyContext'
import { SecretWarning } from '@dangbo/components/SecretWarning'
import { PARTY_ORG } from '@dangbo/lib/site'

/** Tổng quan Nội bộ (GĐ0: lối vào các phân hệ). */
export function InternalHomePage() {
  const { profile } = useAuth()
  const party = useParty()
  const access = useNavAccess()
  const name = profile?.employee?.ho_ten
  const myBranch = party.branches.find((b) => b.id === party.ctx?.member?.branch_id)
  return (
    <InternalLayout>
      <h1 className="text-xl font-bold text-party-red">Xin chào{name ? `, đồng chí ${name}` : ''}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Cổng thông tin nội bộ {PARTY_ORG.name}.</p>
      {myBranch && <p className="mt-1 text-sm">Sinh hoạt tại: <b>{myBranch.name}</b></p>}
      <SecretWarning className="mt-4" />
      {party.error && <p className="mt-4 text-sm text-red-700" role="alert">{party.error}</p>}
      {!party.loading && !party.hasAccess && (
        <p className="mt-4 rounded-md border bg-white p-4 text-sm">
          Tài khoản của đồng chí chưa được ghi nhận là đảng viên hay cấp ủy trong hệ thống. Vui lòng liên hệ Đảng ủy V75 hoặc quản trị hệ thống.
        </p>
      )}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {INTERNAL_NAV.filter((n) => n.to !== '/noi-bo' && n.show(access)).map((n) => (
          <Link key={n.to} to={n.to} className="rounded-xl border border-t-4 border-t-party-red bg-white p-4 shadow-sm hover:shadow-md">
            <n.icon className="h-6 w-6 text-party-gold" aria-hidden />
            <p className="mt-2 font-semibold">{n.label}</p>
            <p className="text-xs text-muted-foreground">{n.group}</p>
          </Link>
        ))}
      </div>
    </InternalLayout>
  )
}

/** Trang giữ chỗ cho phân hệ chưa triển khai. */
export function ComingSoonPage({ title, phase, note }: { title: string; phase: string; note: string }) {
  return (
    <InternalLayout>
      <h1 className="border-b-2 border-party-gold pb-2 text-xl font-bold text-party-red">{title}</h1>
      <div className="mt-6 rounded-xl border bg-white p-8 text-center shadow-sm">
        <Construction className="mx-auto h-8 w-8 text-party-gold" aria-hidden />
        <p className="mt-2 font-medium">Phân hệ đang được xây dựng ({phase}).</p>
        <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">{note}</p>
      </div>
    </InternalLayout>
  )
}
