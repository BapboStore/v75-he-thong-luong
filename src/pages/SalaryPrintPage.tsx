/** /salary-print — In thanh toán lương tháng (quản trị lương). */
import { useEffect, useState } from 'react'
import { Printer } from 'lucide-react'
import { PayrollPrintPanel } from '@/components/PayrollPrintPanel'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { listDepartments } from '@/lib/api'
import type { Department } from '@/lib/types'
import { errorText } from '@/lib/utils'

/** Lương trả cho tháng trước ⇒ mặc định mở tháng liền trước. */
function lastMonth(): string {
  const d = new Date()
  d.setDate(0)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export default function SalaryPrintPage() {
  const [departments, setDepartments] = useState<Department[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    listDepartments().then(setDepartments).catch(e => setError(errorText(e, 'Không tải được danh sách đơn vị.')))
  }, [])
  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Printer className="h-6 w-6 text-primary" /> In thanh toán lương</h1>
        <p className="text-sm text-muted-foreground">Khối viên chức và khối lao động được in thành bảng riêng.</p>
      </div>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      <PayrollPrintPanel departments={departments} initialMonth={lastMonth()} />
    </div>
  )
}
