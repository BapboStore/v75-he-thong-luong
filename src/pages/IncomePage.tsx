/**
 * /income — "Thu nhập của tôi" (A2 — v0.18).
 *
 * Trang tự phục vụ cho MỌI nhân viên: xem lịch sử thu nhập nhiều tháng,
 * biểu đồ xu hướng thực lĩnh, và so sánh tháng gần nhất với tháng trước.
 * Bổ trợ cho trang Phiếu lương (xem chi tiết 1 tháng).
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowDownRight, ArrowUpRight, FileText, Minus, TrendingUp, Wallet,
} from 'lucide-react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { listMySalaryRecords } from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'
import { fmtVND, fmtVNDShort } from '@/lib/utils'
import { SR_STATUS_LABEL, type SalaryRecord, type SalaryRecordStatus } from '@/lib/types'

function num(v: unknown): number {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

function StatusBadge({ status }: { status: SalaryRecordStatus }) {
  const variant: 'secondary' | 'warning' | 'success' | 'destructive' = (
    status === 'draft' ? 'secondary' :
    status === 'pending' ? 'warning' :
    status === 'approved' ? 'success' : 'destructive'
  )
  return <Badge variant={variant}>{SR_STATUS_LABEL[status]}</Badge>
}

/** Chỉ số biến động thực lĩnh so với tháng trước. */
function DeltaBadge({ pct }: { pct: number | null }) {
  if (pct === null) return <span className="text-xs text-muted-foreground">— chưa đủ dữ liệu</span>
  const rounded = Math.round(pct * 10) / 10
  if (Math.abs(rounded) < 0.05) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Minus className="h-3.5 w-3.5" /> không đổi
      </span>
    )
  }
  const up = rounded > 0
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${up ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
      {up ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
      {up ? '+' : ''}{rounded}% so với tháng trước
    </span>
  )
}

interface SummaryCardProps {
  icon: React.ReactNode
  label: string
  value: string
  sub?: React.ReactNode
  highlight?: boolean
}
function SummaryCard({ icon, label, value, sub, highlight }: SummaryCardProps) {
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
          {icon}<span>{label}</span>
        </div>
        <div className={`text-2xl font-bold ${highlight ? 'text-primary' : ''}`}>{value}</div>
        {sub && <div className="mt-1">{sub}</div>}
      </CardContent>
    </Card>
  )
}

export default function IncomePage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const employeeId = profile?.user.employee_id ?? null

  const [records, setRecords] = useState<SalaryRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!employeeId) { setLoading(false); return }
    (async () => {
      setLoading(true); setError(null)
      try {
        setRecords(await listMySalaryRecords(employeeId))
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không tải được dữ liệu thu nhập.')
      } finally {
        setLoading(false)
      }
    })()
  }, [employeeId])

  // Chỉ tính "thu nhập thực" trên các bản đã duyệt, sắp xếp tăng dần theo tháng.
  const approvedAsc = useMemo(
    () => records
      .filter(r => r.status === 'approved')
      .slice()
      .sort((a, b) => a.month_year.localeCompare(b.month_year)),
    [records],
  )

  const chartData = useMemo(
    () => approvedAsc.slice(-12).map(r => ({ month: r.month_year, thucLinh: num(r.thuc_linh) })),
    [approvedAsc],
  )

  const stats = useMemo(() => {
    const n = approvedAsc.length
    const latest = n > 0 ? approvedAsc[n - 1] : null
    const prev = n > 1 ? approvedAsc[n - 2] : null
    const latestThucLinh = latest ? num(latest.thuc_linh) : 0
    const prevThucLinh = prev ? num(prev.thuc_linh) : 0
    const pct = prev && prevThucLinh > 0
      ? ((latestThucLinh - prevThucLinh) / prevThucLinh) * 100
      : null
    const last12 = approvedAsc.slice(-12)
    const total12 = last12.reduce((s, r) => s + num(r.thuc_linh), 0)
    const avg12 = last12.length > 0 ? total12 / last12.length : 0
    return { latest, latestThucLinh, pct, total12, avg12, months: last12.length }
  }, [approvedAsc])

  if (!employeeId) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Wallet className="h-6 w-6 text-primary" /> Thu nhập của tôi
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Wallet className="h-6 w-6 text-primary" /> Thu nhập của tôi
          </h1>
          <p className="text-sm text-muted-foreground">
            Lịch sử thu nhập và xu hướng thực lĩnh qua các tháng (tính trên bảng lương đã duyệt).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => navigate('/payslip')}>
          <FileText className="mr-2 h-4 w-4" /> Xem phiếu lương chi tiết
        </Button>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Lỗi</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {[1, 2, 3].map(i => (
            <Card key={i}><CardContent className="pt-4 pb-4 space-y-2">
              <Skeleton className="h-4 w-28" /><Skeleton className="h-8 w-32" /><Skeleton className="h-3 w-24" />
            </CardContent></Card>
          ))}
        </div>
      ) : approvedAsc.length === 0 ? (
        <Alert>
          <AlertTitle>Chưa có dữ liệu thu nhập</AlertTitle>
          <AlertDescription>
            Bạn chưa có bảng lương nào được duyệt. Khi phòng Kế toán duyệt bảng lương, thu nhập sẽ hiển thị tại đây.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <SummaryCard
              icon={<Wallet className="h-4 w-4 text-primary" />}
              label={`Thực lĩnh tháng ${stats.latest?.month_year ?? '—'}`}
              value={fmtVND(stats.latestThucLinh)}
              sub={<DeltaBadge pct={stats.pct} />}
              highlight
            />
            <SummaryCard
              icon={<TrendingUp className="h-4 w-4 text-green-500" />}
              label="Tổng thu nhập 12 tháng gần nhất"
              value={fmtVNDShort(stats.total12)}
              sub={<span className="text-xs text-muted-foreground">{fmtVND(stats.total12)}</span>}
            />
            <SummaryCard
              icon={<TrendingUp className="h-4 w-4 text-blue-500" />}
              label="Trung bình / tháng"
              value={fmtVNDShort(stats.avg12)}
              sub={<span className="text-xs text-muted-foreground">Trên {stats.months} tháng có lương</span>}
            />
          </div>

          {chartData.length > 1 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Xu hướng thực lĩnh (12 tháng gần nhất)</CardTitle></CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={280}>
                  <LineChart data={chartData} margin={{ top: 5, right: 16, bottom: 5, left: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="month" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                      tickFormatter={(v) => fmtVNDShort(Number(v))}
                      width={56}
                    />
                    <Tooltip
                      formatter={(v) => [fmtVND(Number(v)), 'Thực lĩnh']}
                      contentStyle={{
                        background: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: 8,
                        color: 'hsl(var(--popover-foreground))',
                        fontSize: 12,
                      }}
                    />
                    <Line type="monotone" dataKey="thucLinh" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          )}

          <div>
            <h2 className="text-base font-semibold mb-2">Chi tiết theo tháng</h2>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kỳ lương</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead className="text-right">Tổng chịu thuế</TableHead>
                    <TableHead className="text-right">Không chịu thuế</TableHead>
                    <TableHead className="text-right">Thuế TNCN</TableHead>
                    <TableHead className="text-right font-semibold">Thực lĩnh</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {records.length === 0 ? (
                    <TableEmpty colSpan={6}>Không có dữ liệu.</TableEmpty>
                  ) : (
                    records.map(r => (
                      <TableRow key={r.id}>
                        <TableCell className="font-mono">{r.month_year}</TableCell>
                        <TableCell><StatusBadge status={r.status} /></TableCell>
                        <TableCell className="text-right text-sm">{fmtVND(num(r.tong_chiu_thue))}</TableCell>
                        <TableCell className="text-right text-sm">{fmtVND(num(r.tong_khong_ct))}</TableCell>
                        <TableCell className="text-right text-sm text-amber-600 dark:text-amber-400">{fmtVND(num(r.thue_tncn))}</TableCell>
                        <TableCell className="text-right font-semibold text-primary">{fmtVND(num(r.thuc_linh))}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
