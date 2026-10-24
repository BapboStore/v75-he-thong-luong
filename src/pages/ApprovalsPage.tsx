/**
 * /approvals — Bảng điều khiển duyệt gộp (C3 — v0.19).
 *
 * Gom mọi mục đang chờ duyệt về một chỗ cho admin_luong / admin_he_thong:
 *  - Bảng lương pending  → link sang /salary
 *  - Chấm công pending (4 khối) → link sang /attendance
 *  - Điểm danh ngoài chờ duyệt (v0.38) → duyệt ngay tại đây
 * Trang chỉ tổng hợp + điều hướng; thao tác duyệt thực hiện ở trang nghiệp vụ.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CalendarDays, CheckCircle2, ChevronRight, ClipboardCheck, Inbox, RotateCw, Wallet } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchPendingApprovals, listDepartments, type PendingGroup } from '@/lib/api'
import { RemoteCheckinReview } from '@/components/RemoteCheckinReview'
import type { Department } from '@/lib/types'
import { errorText } from '@/lib/utils'

const SOURCE_LABEL: Record<PendingGroup['source'], string> = {
  salary: 'Bảng lương',
  office: 'Chấm công — Hành chính',
  security: 'Chấm công — Bảo vệ',
  technician: 'Chấm công — Kỹ thuật',
  driver: 'Chấm công — Lái xe',
  leave: 'Đơn nghỉ phép',
}

export default function ApprovalsPage() {
  const navigate = useNavigate()
  const [groups, setGroups] = useState<PendingGroup[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const [g, d] = await Promise.all([fetchPendingApprovals(), listDepartments()])
      setGroups(g)
      setDepartments(d)
    } catch (e) {
      setError(errorText(e, 'Không tải được danh sách chờ duyệt.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const deptName = useMemo(() => {
    const m = new Map<string, string>()
    departments.forEach(d => m.set(d.id, d.name))
    return m
  }, [departments])

  const salaryGroups = groups.filter(g => g.source === 'salary')
  const leaveGroups = groups.filter(g => g.source === 'leave')
  const attGroups = groups.filter(g => g.source !== 'salary' && g.source !== 'leave')
  const totalPending = groups.reduce((s, g) => s + g.count, 0)

  const Section = ({ title, icon, items, to }: {
    title: string
    icon: React.ReactNode
    items: PendingGroup[]
    to: string
  }) => (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">{icon} {title}
          {items.length > 0 && (
            <Badge variant="warning" className="ml-1">{items.reduce((s, g) => s + g.count, 0)} bản</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-2">
            <CheckCircle2 className="h-4 w-4 text-green-600 dark:text-green-400" /> Không có mục nào chờ duyệt.
          </div>
        ) : (
          <ul className="divide-y">
            {items.map(g => (
              <li key={`${g.source}-${g.department_id}-${g.month_year}`}>
                <button
                  onClick={() => navigate(to)}
                  className="flex w-full items-center justify-between gap-3 py-2.5 text-left hover:bg-accent rounded-md px-2 -mx-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">
                      {deptName.get(g.department_id) ?? g.department_id}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {SOURCE_LABEL[g.source]} · kỳ <span className="font-mono">{g.month_year}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <Badge variant="warning">{g.count} bản</Badge>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Inbox className="h-6 w-6 text-primary" /> Chờ duyệt
          </h1>
          <p className="text-sm text-muted-foreground">
            Tất cả bảng lương và bảng chấm công đang ở trạng thái chờ duyệt, gom về một nơi.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RotateCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Làm mới
        </Button>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map(i => (
            <Card key={i}><CardContent className="pt-4 space-y-2">
              <Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" />
            </CardContent></Card>
          ))}
        </div>
      ) : (
        <>
          {totalPending === 0 && (
            <Alert variant="success">
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>Không còn gì chờ duyệt</AlertTitle>
              <AlertDescription>Tất cả bảng lương và chấm công đã được xử lý.</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <Section
              title="Bảng lương chờ duyệt"
              icon={<Wallet className="h-4 w-4 text-primary" />}
              items={salaryGroups}
              to="/salary"
            />
            <Section
              title="Chấm công chờ duyệt"
              icon={<ClipboardCheck className="h-4 w-4 text-primary" />}
              items={attGroups}
              to="/attendance"
            />
            <Section
              title="Đơn nghỉ phép chờ duyệt"
              icon={<CalendarDays className="h-4 w-4 text-primary" />}
              items={leaveGroups}
              to="/leave"
            />
            <RemoteCheckinReview />
          </div>
        </>
      )}
    </div>
  )
}
