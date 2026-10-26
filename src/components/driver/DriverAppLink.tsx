/**
 * Thẻ "Mở app lái xe" trên Dashboard — chỉ hiện với tài khoản có hồ sơ lái xe (v0.46).
 */
import { Link } from 'react-router-dom'
import { Truck } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useTmsAccess } from '@/lib/tms'

export function DriverAppLink() {
  const { profile } = useAuth()
  const access = useTmsAccess(profile?.user.id, profile?.user.role === 'admin_he_thong')
  if (!access?.isDriver) return null
  return (
    <Link to="/lai-xe" className="flex items-center gap-4 rounded-xl bg-sky-600 p-5 text-white shadow hover:bg-sky-700">
      <Truck className="h-10 w-10" />
      <div>
        <div className="text-xl font-bold">Mở app lái xe</div>
        <div className="text-sm opacity-90">Lệnh của tôi, kiểm tra xe, km, chi phí, khách ký. Mẹo: "Thêm vào màn hình chính" để mở như ứng dụng.</div>
      </div>
    </Link>
  )
}
