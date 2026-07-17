/**
 * /security — Bảng an ninh tài khoản (D1 — v0.19).
 *
 * Cho admin_he_thong nhìn nhanh tình trạng an ninh đăng nhập:
 *  - Tài khoản đang bị khoá (locked_until còn hiệu lực)
 *  - Tài khoản có lần đăng nhập sai chưa reset
 *  - Tài khoản bị vô hiệu hoá
 * Dữ liệu lấy từ bảng users (failed_attempts / locked_until / lockout_count
 * do Edge Function auth-lockout ghi). Thao tác mở khoá thực hiện ở trang
 * Tài khoản & Phân quyền.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { History, Lock, RotateCw, ShieldAlert, ShieldCheck, UserX } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { listUsers } from '@/lib/api'
import { formatDateTime } from '@/lib/utils'
import { ROLE_LABEL, type AppUser } from '@/lib/types'

function StatCard({ icon, label, value, warn }: {
  icon: React.ReactNode; label: string; value: number; warn?: boolean
}) {
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">{icon}<span>{label}</span></div>
        <div className={`text-2xl font-bold ${warn && value > 0 ? 'text-destructive' : ''}`}>{value}</div>
      </CardContent>
    </Card>
  )
}

export default function SecurityPage() {
  const navigate = useNavigate()
  const [users, setUsers] = useState<AppUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      setUsers(await listUsers())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được danh sách tài khoản.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const now = Date.now()
  const { locked, failing, inactive, watchlist } = useMemo(() => {
    const locked = users.filter(u => u.locked_until && new Date(u.locked_until).getTime() > now)
    const failing = users.filter(u =>
      (u.failed_attempts ?? 0) > 0 && !(u.locked_until && new Date(u.locked_until).getTime() > now))
    const inactive = users.filter(u => !u.is_active)
    // Danh sách cần chú ý: khoá trước, rồi đang sai, rồi từng bị khoá nhiều lần
    const ids = new Set<string>()
    const watchlist: AppUser[] = []
    for (const u of [...locked, ...failing, ...users.filter(x => (x.lockout_count ?? 0) > 0)]) {
      if (!ids.has(u.id)) { ids.add(u.id); watchlist.push(u) }
    }
    return { locked, failing, inactive, watchlist }
  }, [users, now])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ShieldAlert className="h-6 w-6 text-primary" /> An ninh tài khoản
          </h1>
          <p className="text-sm text-muted-foreground">
            Theo dõi tài khoản bị khoá / đăng nhập sai. Mở khoá tại trang Tài khoản &amp; Phân quyền.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate('/logs')}>
            <History className="mr-2 h-4 w-4" /> Nhật ký
          </Button>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RotateCw className={`mr-2 h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </Button>
        </div>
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
              <Skeleton className="h-4 w-32" /><Skeleton className="h-8 w-12" />
            </CardContent></Card>
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard icon={<Lock className="h-4 w-4 text-red-500" />}   label="Đang bị khoá"           value={locked.length} warn />
            <StatCard icon={<ShieldAlert className="h-4 w-4 text-amber-500" />} label="Có lần đăng nhập sai" value={failing.length} />
            <StatCard icon={<UserX className="h-4 w-4 text-muted-foreground" />} label="Tài khoản vô hiệu"   value={inactive.length} />
          </div>

          {watchlist.length === 0 ? (
            <Alert variant="success">
              <ShieldCheck className="h-4 w-4" />
              <AlertTitle>Không có dấu hiệu bất thường</AlertTitle>
              <AlertDescription>Không tài khoản nào đang bị khoá hoặc có lần đăng nhập sai.</AlertDescription>
            </Alert>
          ) : (
            <div>
              <h2 className="text-base font-semibold mb-2">Tài khoản cần chú ý</h2>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>CCCD</TableHead>
                      <TableHead>Vai trò</TableHead>
                      <TableHead className="text-right">Lần sai hiện tại</TableHead>
                      <TableHead className="text-right">Số lần bị khoá</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead>Đăng nhập gần nhất</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {watchlist.length === 0 ? (
                      <TableEmpty colSpan={6}>Không có dữ liệu.</TableEmpty>
                    ) : watchlist.map(u => {
                      const isLocked = !!(u.locked_until && new Date(u.locked_until).getTime() > now)
                      return (
                        <TableRow key={u.id}>
                          <TableCell className="font-mono">{u.cccd}</TableCell>
                          <TableCell className="text-sm">{ROLE_LABEL[u.role]}</TableCell>
                          <TableCell className="text-right">{u.failed_attempts ?? 0}</TableCell>
                          <TableCell className="text-right">{u.lockout_count ?? 0}</TableCell>
                          <TableCell>
                            {isLocked ? (
                              <Badge variant="destructive">Khoá đến {formatDateTime(u.locked_until!)}</Badge>
                            ) : !u.is_active ? (
                              <Badge variant="secondary">Vô hiệu</Badge>
                            ) : (
                              <Badge variant="warning">Đang có lần sai</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {u.last_login_at ? formatDateTime(u.last_login_at) : 'Chưa đăng nhập'}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Mở khoá / vô hiệu tài khoản: vào <button className="text-primary hover:underline" onClick={() => navigate('/users')}>Tài khoản &amp; Phân quyền</button>.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
