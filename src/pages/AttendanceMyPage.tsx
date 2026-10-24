/**
 * /my-attendance — "Chấm công của tôi" (A3 — v0.18).
 *
 * Trang chỉ-đọc cho nhân viên tự xem bảng chấm công của mình qua các tháng.
 * RLS (migration 002) đã cho phép role `user` đọc dòng có employee_id = mình
 * trên cả 4 khối (hành chính / bảo vệ / kỹ thuật / lái xe) — không cần quyền admin.
 */
import { useEffect, useMemo, useState } from 'react'
import { ClipboardCheck } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { listMyAttendance, type MyAttendance } from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'
import { CheckinCard } from '@/components/CheckinCard'
import { ATT_STATUS_LABEL, type AttendanceStatus } from '@/lib/types'
import { errorText } from '@/lib/utils'

function StatusBadge({ status }: { status: AttendanceStatus }) {
  const variant = status === 'locked' ? 'success' : status === 'pending' ? 'warning' : 'secondary'
  return <Badge variant={variant}>{ATT_STATUS_LABEL[status]}</Badge>
}

interface Col<T> { head: string; render: (row: T) => React.ReactNode; align?: 'left' | 'right' }

function BlockTable<T extends { id: string; status: AttendanceStatus }>(
  { title, rows, cols }: { title: string; rows: T[]; cols: Col<T>[] },
) {
  if (rows.length === 0) return null
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {cols.map(c => (
                  <TableHead key={c.head} className={c.align === 'right' ? 'text-right' : undefined}>{c.head}</TableHead>
                ))}
                <TableHead>Trạng thái</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(r => (
                <TableRow key={r.id}>
                  {cols.map(c => (
                    <TableCell key={c.head} className={c.align === 'right' ? 'text-right tabular-nums' : undefined}>
                      {c.render(r)}
                    </TableCell>
                  ))}
                  <TableCell><StatusBadge status={r.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  )
}

const n = (v: unknown) => Number(v ?? 0)

export default function AttendanceMyPage() {
  const { profile } = useAuth()
  const employeeId = profile?.user.employee_id ?? null

  const [data, setData] = useState<MyAttendance | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!employeeId) { setLoading(false); return }
    (async () => {
      setLoading(true); setError(null)
      try {
        setData(await listMyAttendance(employeeId))
      } catch (e) {
        setError(errorText(e, 'Không tải được dữ liệu chấm công.'))
      } finally {
        setLoading(false)
      }
    })()
  }, [employeeId])

  const totalRows = useMemo(
    () => data ? data.office.length + data.security.length + data.technician.length + data.driver.length : 0,
    [data],
  )

  if (!employeeId) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ClipboardCheck className="h-6 w-6 text-primary" /> Chấm công của tôi
        </h1>
        <Alert variant="warning">
          <AlertTitle>Chưa liên kết hồ sơ nhân viên</AlertTitle>
          <AlertDescription>
            Tài khoản của bạn chưa được liên kết với hồ sơ nhân viên. Liên hệ quản trị hệ thống để được hỗ trợ.
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <ClipboardCheck className="h-6 w-6 text-primary" /> Chấm công của tôi
        </h1>
        <p className="text-sm text-muted-foreground">
          Bảng chấm công của bạn qua các tháng (chỉ xem). Số liệu do phòng ban lập và chốt.
        </p>
      </div>

      <CheckinCard />

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <Card><CardContent className="pt-4 space-y-2">
          <Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" />
        </CardContent></Card>
      ) : totalRows === 0 ? (
        <Alert>
          <AlertTitle>Chưa có dữ liệu chấm công</AlertTitle>
          <AlertDescription>
            Chưa có bảng chấm công nào của bạn trong hệ thống. Khi phòng ban lập bảng công, dữ liệu sẽ hiển thị tại đây.
          </AlertDescription>
        </Alert>
      ) : (
        <div className="space-y-4">
          {data && (
            <>
              <BlockTable
                title="Khối hành chính"
                rows={data.office}
                cols={[
                  { head: 'Tháng', render: r => <span className="font-mono">{r.month_year}</span> },
                  { head: 'Công TG', align: 'right', render: r => n(r.cong_tg) },
                  { head: 'T7/CN', align: 'right', render: r => n(r.cong_t7cn) },
                  { head: 'Ngoài giờ', align: 'right', render: r => n(r.ngoai_gio) },
                  { head: 'Công VĐ', align: 'right', render: r => n(r.cong_vd) },
                  { head: 'Lễ tết nghỉ phép', align: 'right', render: r => n(r.le_tet_hoc_phep) },
                  { head: 'Lễ tết đi làm', align: 'right', render: r => n(r.le_tet_di_lam) },
                ]}
              />
              <BlockTable
                title="Khối bảo vệ"
                rows={data.security}
                cols={[
                  { head: 'Tháng', render: r => <span className="font-mono">{r.month_year}</span> },
                  { head: 'Công ngày', align: 'right', render: r => n(r.cong_ngay) },
                  { head: 'Công đêm', align: 'right', render: r => n(r.cong_dem) },
                  { head: 'T7/CN', align: 'right', render: r => n(r.cong_t7cn) },
                  { head: 'Ngoài giờ', align: 'right', render: r => n(r.ngoai_gio) },
                  { head: 'Lễ tết đi làm', align: 'right', render: r => n(r.le_tet_di_lam) },
                  { head: 'Lễ tết học phép', align: 'right', render: r => n(r.le_tet_hoc_phep) },
                ]}
              />
              <BlockTable
                title="Khối kỹ thuật"
                rows={data.technician}
                cols={[
                  { head: 'Tháng', render: r => <span className="font-mono">{r.month_year}</span> },
                  { head: 'Công TG', align: 'right', render: r => n(r.cong_tg) },
                  { head: 'T7/CN', align: 'right', render: r => n(r.cong_t7cn) },
                  { head: 'Ngoài giờ', align: 'right', render: r => n(r.ngoai_gio) },
                  { head: 'Lễ tết đi làm', align: 'right', render: r => n(r.le_tet_di_lam) },
                  { head: 'Lễ tết học phép', align: 'right', render: r => n(r.le_tet_hoc_phep) },
                ]}
              />
              <BlockTable
                title="Khối lái xe"
                rows={data.driver}
                cols={[
                  { head: 'Tháng', render: r => <span className="font-mono">{r.month_year}</span> },
                  { head: 'Nguồn', render: r => r.source === 'admin_luong' ? 'Admin lương' : 'Trưởng phòng' },
                  { head: 'Số km', align: 'right', render: r => n(r.so_km) },
                  { head: 'S600', align: 'right', render: r => n(r.s600) },
                  { head: 'Công chờ', align: 'right', render: r => n(r.cong_cho) },
                  { head: 'T7/CN', align: 'right', render: r => n(r.cong_t7cn) },
                  { head: 'Ngoài giờ', align: 'right', render: r => n(r.ngoai_gio) },
                  { head: 'Lễ tết đi làm', align: 'right', render: r => n(r.le_tet_di_lam) },
                ]}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}
