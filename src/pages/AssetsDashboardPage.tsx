/** Module 10 — Tài sản › Tổng quan: số liệu lãnh đạo, đội xe, cảnh báo hạn, tiến độ kiểm kê. */
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { AssetGate, Stat } from '@/components/assets/common'
import { useAuth } from '@/contexts/AuthContext'
import {
  DUE_LABEL, FUNDING_LABEL, INV_STATUS_LABEL, SERVICE_LABEL, UNIT_LABEL, UNITS, assetError, dmy, dt, dueItems, invOverview, isoToday, listAssets, listMovements, listService,
  listSessions, sumBy, useAssetAccess, vnd, type Asset, type DueLevel, type Funding, type InvOverview, type InvSession, type Movement, type ServiceLog, type SumRow, type UnitCode,
} from '@/lib/assets'
import { cn } from '@/lib/utils'

const DUE_CLASS: Record<DueLevel, string> = {
  expired: 'bg-red-600 text-white', urgent: 'bg-red-600 text-white', soon: 'bg-orange-500 text-white', warn: 'bg-yellow-300 text-yellow-950',
}

function SumTable({ title, first, rows }: { title: string; first: string; rows: SumRow[] }) {
  const t = rows.reduce((s, r) => ({ n: s.n + r.n, cost: s.cost + r.cost, residual: s.residual + r.residual }), { n: 0, cost: 0, residual: 0 })
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>{first}</TableHead><TableHead className="text-right">Số lượng</TableHead><TableHead className="text-right">Nguyên giá</TableHead><TableHead className="text-right">Còn lại</TableHead></TableRow></TableHeader>
          <TableBody className="tabular-nums">
            {rows.map(r => <TableRow key={r.key}><TableCell>{r.key}</TableCell><TableCell className="text-right">{r.n}</TableCell><TableCell className="text-right">{vnd(r.cost)}</TableCell><TableCell className="text-right">{vnd(r.residual)}</TableCell></TableRow>)}
            <TableRow className="font-semibold"><TableCell>Tổng</TableCell><TableCell className="text-right">{t.n}</TableCell><TableCell className="text-right">{vnd(t.cost)}</TableCell><TableCell className="text-right">{vnd(t.residual)}</TableCell></TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  )
}

export default function AssetsDashboardPage() {
  const { profile } = useAuth()
  const access = useAssetAccess(profile?.user.id)
  const staff = !!access && (access.is_admin || access.roles.length > 0)
  const [assets, setAssets] = useState<Asset[]>([])
  const [moves, setMoves] = useState<Movement[]>([])
  const [logs, setLogs] = useState<ServiceLog[]>([])
  const [session, setSession] = useState<InvSession | null>(null)
  const [ov, setOv] = useState<InvOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!staff) return
    let alive = true
    void (async () => {
      try {
        const [a, m, l, s] = await Promise.all([listAssets(), listMovements(), listService(), listSessions()])
        const cur = s.find(x => x.status !== 'huy' && x.status !== 'chuan_bi') ?? null
        const o = cur ? await invOverview(cur.id) : null
        if (!alive) return
        setAssets(a); setMoves(m.filter(x => x.status === 'cho_duyet')); setLogs(l); setSession(cur); setOv(o)
      } catch (e) { if (alive) setErr(assetError(e)) }
      finally { if (alive) setLoading(false) }
    })()
    return () => { alive = false }
  }, [staff])

  const live = useMemo(() => assets.filter(a => a.status !== 'da_giam'), [assets])
  const due = useMemo(() => dueItems(assets, isoToday()), [assets])
  const cars = live.filter(a => a.is_vehicle)
  const byUnit = UNITS.map(u => sumBy(live.filter(a => a.unit_code === u), () => UNIT_LABEL[u])[0] ?? { key: UNIT_LABEL[u], n: 0, cost: 0, residual: 0 })
  const byFund = sumBy(live, a => FUNDING_LABEL[a.funding as Funding]).sort((x, y) => y.cost - x.cost)
  const total = (f: (a: Asset) => number) => live.reduce((s, a) => s + Number(f(a)), 0)
  const wide = !!access && (access.is_admin || access.roles.some(r => r.role === 'bgd' || r.role === 'quan_tri' || r.unit_code === 'KTDV'))

  return (
    <AssetGate access={access}>
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold">Tổng quan tài sản</h1>
          <p className="text-sm text-muted-foreground">{wide ? 'Số liệu toàn Trung tâm, không gồm tài sản đã ghi giảm.' : 'Số liệu tài sản bạn được giao theo dõi.'} Đơn vị tính: đồng.</p>
        </div>
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        {loading ? <p className="text-sm text-muted-foreground">Đang tải số liệu…</p> : <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Tài sản đang quản lý" value={live.length} sub={`${live.filter(a => a.kind === 'ccdc').length} là công cụ dụng cụ`} />
            <Stat label="Tổng nguyên giá" value={vnd(total(a => a.original_cost))} />
            <Stat label="Tổng giá trị còn lại" value={vnd(total(a => a.residual))} />
            <Stat label="Việc chờ xử lý" value={moves.length + logs.length} tone={moves.length + logs.length ? 'warn' : undefined}
              sub={<><Link className="underline" to="/tai-san/movements">{moves.length} phiếu chờ duyệt</Link>, {logs.length} báo hỏng/sửa chữa</>} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <SumTable title="Theo phòng quản lý" first="Phòng" rows={byUnit} />
            <SumTable title="Theo nguồn vốn" first="Nguồn vốn" rows={byFund} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Đội xe</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {([['Đang sử dụng', 'dang_dung'], ['Nằm xưởng', 'nam_xuong'], ['Tạm ngừng', 'tam_ngung'], ['Chờ thanh lý', 'cho_thanh_ly']] as const).map(([l, s]) =>
                  <div key={s}><div className="text-2xl font-bold tabular-nums">{cars.filter(c => c.status === s).length}</div><div className="text-sm text-muted-foreground">{l}</div></div>)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">{session ? `${session.name}: ${INV_STATUS_LABEL[session.status]}` : 'Kiểm kê'}</CardTitle></CardHeader>
              <CardContent>
                {!session || !ov ? <p className="text-sm text-muted-foreground">Chưa có đợt kiểm kê nào đang mở.</p> : (
                  <ul className="space-y-3">{ov.units.map(u => {
                    const p = u.totals.dau_ky_n ? Math.floor(u.totals.da_kiem / u.totals.dau_ky_n * 100) : 100
                    return (
                      <li key={u.unit_code}>
                        <div className="flex justify-between text-sm"><span className="font-medium">{UNIT_LABEL[u.unit_code]}</span><span className="tabular-nums">{u.totals.da_kiem}/{u.totals.dau_ky_n} đã kiểm ({p}%)</span></div>
                        <div className="mt-1 h-2 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${p}%` }} /></div>
                        <div className="mt-0.5 text-xs text-muted-foreground">{u.signature ? `${u.signature.signer_name} đã ký ${dt(u.signature.signed_at)}` : 'Trưởng phòng chưa ký chốt'}</div>
                      </li>)
                  })}</ul>)}
                <Link to="/tai-san/inventory" className="mt-3 inline-block text-sm font-medium text-primary hover:underline">Mở trang Kiểm kê</Link>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-base">Sắp đến hạn và quá hạn ({due.length})</CardTitle></CardHeader>
            <CardContent className="max-h-96 overflow-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Tài sản</TableHead><TableHead>Nội dung</TableHead><TableHead>Hạn</TableHead><TableHead>Mức</TableHead></TableRow></TableHeader>
                <TableBody>
                  {due.length === 0 && <TableEmpty colSpan={4}>Không có hạn nào trong 30 ngày tới.</TableEmpty>}
                  {due.map(d => (
                    <TableRow key={d.asset.id + d.what}>
                      <TableCell><div className="font-medium">{d.asset.plate_number ?? d.asset.code}</div><div className="text-xs text-muted-foreground">{d.asset.name}, {UNIT_LABEL[d.asset.unit_code as UnitCode]}</div></TableCell>
                      <TableCell>{d.what}</TableCell><TableCell className="whitespace-nowrap tabular-nums">{dmy(d.date)}</TableCell>
                      <TableCell><span className={cn('whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold', DUE_CLASS[d.level])}>{d.level === 'expired' ? `Quá ${-d.days} ngày` : DUE_LABEL[d.level]}</span></TableCell>
                    </TableRow>))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {logs.length > 0 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-base">Báo hỏng, sửa chữa đang mở</CardTitle></CardHeader>
              <CardContent><ul className="divide-y text-sm">{logs.map(l => {
                const a = assets.find(x => x.id === l.asset_id)
                return <li key={l.id} className="flex flex-wrap items-center gap-2 py-2"><Badge variant="warning">{SERVICE_LABEL[l.kind]}</Badge><Link to={`/tai-san/list?ma=${a?.code ?? ''}`} className="font-medium text-primary hover:underline">{a?.plate_number ?? a?.code} {a?.name}</Link><span className="flex-1">{l.description}</span><span className="text-muted-foreground">{dmy(l.log_date)}</span></li>
              })}</ul></CardContent>
            </Card>)}
        </>}
      </div>
    </AssetGate>
  )
}
