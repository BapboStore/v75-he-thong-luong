/**
 * TMS GĐ2A — Vận tải › Kỹ thuật xe (v0.44, migration 044).
 * Tab: Đội xe (trạng thái sẵn sàng + hồ sơ kỹ thuật từng xe) · Cảnh báo ·
 * Định mức nhiên liệu (BDSC lập, BGĐ duyệt) · Cấp bảo dưỡng.
 * Thiết kế: docs/tms/GD2A_giay_to_bao_duong.md
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarCog, Check, Copy, FileSpreadsheet, Lock, Search, Wrench } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import { TableRowSkeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/contexts/AuthContext'
import { CatalogCrud } from '@/components/tms/CatalogCrud'
import { TmsAlertsCard } from '@/components/tms/TmsAlertsCard'
import { TmsImportDialog } from '@/components/tms/TmsImportDialog'
import { VehicleTechPanel, type FleetPerms } from '@/components/tms/VehicleTechPanel'
import {
  hasTmsRole, isTmsStaff, listFleetTeams, listRows, listVehicleTypes, tmsErrorText, useTmsAccess,
  type FleetTeam, type Row, type VehicleType,
} from '@/lib/tms'
import {
  AVAILABILITY_LABEL, DOC_NO_EXPIRY, DOC_TYPE_LABEL, applyStandardPlans, approveFuelNorm, fetchFleetStatus,
  insertVehicleDocs, listFuelNorms, listMaintenanceLevels, normDeviation, saveFuelNorm,
  type FleetStatusRow, type FuelNorm, type MaintenanceLevel,
} from '@/lib/tmsFleet'
import { cn } from '@/lib/utils'

type TabKey = 'fleet' | 'alerts' | 'norms' | 'levels'
const TABS: { key: TabKey; label: string }[] = [
  { key: 'fleet', label: 'Đội xe' },
  { key: 'alerts', label: 'Cảnh báo' },
  { key: 'norms', label: 'Định mức nhiên liệu' },
  { key: 'levels', label: 'Cấp bảo dưỡng' },
]

const AVAIL_VARIANT: Record<string, 'success' | 'destructive' | 'warning' | 'secondary' | 'info'> = {
  san_sang: 'success', bi_chan: 'destructive', sua_chua: 'warning', bao_duong: 'warning',
  cho_dang_kiem: 'warning', ngung: 'secondary', dang_chay: 'info',
}
const fmtDate = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—')

export default function TmsFleetPage() {
  const { profile } = useAuth()
  const isAdmin = profile?.user.role === 'admin_he_thong'
  const access = useTmsAccess(profile?.user.id, isAdmin)
  const has = useCallback((r: Parameters<typeof hasTmsRole>[1], dept?: string | null) => hasTmsRole(access, r, dept), [access])

  const [params, setParams] = useSearchParams()
  const tab = (TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'fleet') as TabKey
  const setTab = (k: TabKey) => setParams(p => { p.set('tab', k); p.delete('xe'); return p }, { replace: true })
  const selectedId = params.get('xe')
  const openVehicle = (id: string | null) => setParams(p => {
    p.set('tab', 'fleet'); if (id) p.set('xe', id); else p.delete('xe'); return p
  })

  const [vehicles, setVehicles] = useState<Row[]>([])
  const [status, setStatus] = useState<FleetStatusRow[]>([])
  const [teams, setTeams] = useState<FleetTeam[]>([])
  const [types, setTypes] = useState<VehicleType[]>([])
  const [vendors, setVendors] = useState<Row[]>([])
  const [levels, setLevels] = useState<MaintenanceLevel[]>([])
  const [norms, setNorms] = useState<FuelNorm[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [fTeam, setFTeam] = useState('')
  const [fType, setFType] = useState('')
  const [fAvail, setFAvail] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [selectedNorms, setSelectedNorms] = useState<Set<string>>(new Set())

  const staff = isTmsStaff(access)

  const reload = useCallback(async () => {
    setError(null)
    try {
      const [v, s] = await Promise.all([listRows('vehicles'), fetchFleetStatus()])
      setVehicles(v); setStatus(s)
    } catch (e) { setError(tmsErrorText(e, 'Không tải được đội xe.')) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (!staff) return
    reload()
    Promise.all([
      listFleetTeams().then(setTeams), listVehicleTypes().then(setTypes), listRows('vendors').then(setVendors),
      listMaintenanceLevels().then(setLevels), listFuelNorms().then(setNorms),
    ]).catch(e => setError(tmsErrorText(e, 'Không tải được danh mục.')))
  }, [staff, reload])

  const statusMap = useMemo(() => new Map(status.map(s => [s.vehicle_id, s])), [status])
  const nameOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const t of teams) m.set(t.id, t.name)
    for (const t of types) m.set(t.id, t.name)
    for (const v of vendors) m.set(v.id, String(v.name))
    return m
  }, [teams, types, vendors])
  const vehicleMap = useMemo(() => new Map(vehicles.map(v => [v.id, v])), [vehicles])

  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const s of status) c[s.availability] = (c[s.availability] ?? 0) + 1
    return c
  }, [status])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase().replace(/[^0-9a-z]/g, '')
    return vehicles.filter(v => {
      const s = statusMap.get(v.id)
      if (fTeam && v.team_department_id !== fTeam) return false
      if (fType && v.vehicle_type_id !== fType) return false
      if (fAvail && s?.availability !== fAvail) return false
      if (needle && !`${String(v.plate_number)}${String(v.code)}`.toLowerCase().replace(/[^0-9a-z]/g, '').includes(needle)) return false
      return true
    }).sort((a, b) => {
      const order = ['bi_chan', 'cho_dang_kiem', 'sua_chua', 'bao_duong', 'san_sang', 'ngung']
      return order.indexOf(statusMap.get(a.id)?.availability ?? '') - order.indexOf(statusMap.get(b.id)?.availability ?? '')
        || String(a.plate_number).localeCompare(String(b.plate_number))
    })
  }, [vehicles, statusMap, q, fTeam, fType, fAvail])

  if (!profile || access === null) {
    return <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Đang tải quyền…</div>
  }
  if (!staff) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Lock className="h-8 w-8" />
        <div className="font-medium text-foreground">Bạn chưa được cấp vai trò Vận tải</div>
        <div className="text-sm">Liên hệ Phòng TCHC để được cấp quyền.</div>
      </div>
    )
  }

  const permsFor = (v: Row): FleetPerms => ({
    canTech: has('bdsc') || (v.ownership === 'thue_ngoai' && (has('khkd') || has('doi_xe'))),
    canOdo: has('bdsc') || has('doi_xe', String(v.team_department_id ?? '')),
    canNorm: has('bdsc'),
    canApprove: has('bgd'),
  })

  const onApplyPlans = async () => {
    const ids = vehicles.filter(v => v.ownership === 'v75' && v.status === 'dang_su_dung').map(v => v.id)
    if (!confirm(`Tạo kế hoạch bảo dưỡng theo các cấp chuẩn cho ${ids.length} xe V75 (xe đã có kế hoạch cấp đó thì bỏ qua)?\nSau đó nhập ngày/km lần bảo dưỡng gần nhất từng xe.`)) return
    try { setBanner(`Đã tạo ${await applyStandardPlans(ids, levels)} kế hoạch bảo dưỡng.`); await reload() }
    catch (e) { setError(tmsErrorText(e, 'Tạo kế hoạch thất bại.')) }
  }

  // ---------------- Định mức: duyệt hàng loạt, chép cho xe cùng loại ----------------
  const reloadNorms = async () => { try { setNorms(await listFuelNorms()) } catch (e) { setError(tmsErrorText(e, 'Không tải được định mức.')) } }

  const approveSelected = async () => {
    let ok = 0
    const errs: string[] = []
    for (const id of selectedNorms) {
      try { await approveFuelNorm(id); ok++ } catch (e) { errs.push(tmsErrorText(e, 'lỗi')) }
    }
    setSelectedNorms(new Set())
    setBanner(`Đã duyệt ${ok} định mức.${errs.length ? ` Lỗi: ${errs[0]}` : ''}`)
    await reloadNorms()
  }

  const copyToType = async (n: FuelNorm) => {
    const src = vehicleMap.get(n.vehicle_id)
    if (!src) return
    const targets = vehicles.filter(v => v.id !== src.id && v.ownership === 'v75' && v.vehicle_type_id === src.vehicle_type_id
      && v.fuel_type === src.fuel_type && !norms.some(x => x.vehicle_id === v.id && x.effective_from === n.effective_from))
    if (!confirm(`Chép định mức ${n.liters_per_100km ?? n.kwh_per_100km}/100km từ ${fmtDate(n.effective_from)} cho ${targets.length} xe cùng loại, cùng nhiên liệu (chờ BGĐ duyệt)?`)) return
    let ok = 0
    for (const v of targets) {
      try {
        await saveFuelNorm(undefined, { vehicle_id: v.id, effective_from: n.effective_from, liters_per_100km: n.liters_per_100km,
          kwh_per_100km: n.kwh_per_100km, basis: `Chép từ ${String(src.plate_number)}${n.basis ? ` — ${n.basis}` : ''}`, decision_no: n.decision_no })
        ok++
      } catch { /* trùng ngày hiệu lực — bỏ qua */ }
    }
    setBanner(`Đã chép cho ${ok} xe.`)
    await reloadNorms()
  }

  const normsView = () => {
    const byType = new Map<string, number[]>()
    for (const n of norms) {
      const t = String(vehicleMap.get(n.vehicle_id)?.vehicle_type_id ?? '')
      const v = n.liters_per_100km ?? n.kwh_per_100km
      if (v && n.approved_at) byType.set(t, [...(byType.get(t) ?? []), Number(v)])
    }
    const pending = norms.filter(n => !n.approved_at)
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          BDSC lập định mức ở hồ sơ từng xe (tab Đội xe → chọn xe → Định mức nhiên liệu), có thể chép cho xe cùng loại. Ban Giám đốc duyệt tại đây.
          Hệ số điều chỉnh (đô thị, điều hoà…) làm ở giai đoạn đối soát (GĐ5).
        </p>
        {has('bgd') && pending.length > 0 && (
          <Button disabled={selectedNorms.size === 0} onClick={approveSelected}>
            <Check className="mr-1 h-4 w-4" /> Duyệt {selectedNorms.size} định mức đã chọn
          </Button>
        )}
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              {has('bgd') && <TableHead className="w-8" />}
              <TableHead>Xe</TableHead><TableHead>Loại</TableHead><TableHead>Từ ngày</TableHead>
              <TableHead className="text-right">Định mức</TableHead><TableHead>So với cùng loại</TableHead>
              <TableHead>Căn cứ</TableHead><TableHead>Trạng thái</TableHead><TableHead />
            </TableRow></TableHeader>
            <TableBody>
              {norms.length === 0 ? <TableEmpty colSpan={9} /> : norms.map(n => {
                const v = vehicleMap.get(n.vehicle_id)
                const value = Number(n.liters_per_100km ?? n.kwh_per_100km)
                const dev = normDeviation(value, (byType.get(String(v?.vehicle_type_id ?? '')) ?? []))
                return (
                  <TableRow key={n.id}>
                    {has('bgd') && (
                      <TableCell>{!n.approved_at && (
                        <input type="checkbox" checked={selectedNorms.has(n.id)} onChange={e => setSelectedNorms(s => {
                          const x = new Set(s); if (e.target.checked) x.add(n.id); else x.delete(n.id); return x
                        })} />
                      )}</TableCell>
                    )}
                    <TableCell className="font-medium">{String(v?.plate_number ?? '?')}</TableCell>
                    <TableCell className="text-sm">{nameOf.get(String(v?.vehicle_type_id))}</TableCell>
                    <TableCell>{fmtDate(n.effective_from)}</TableCell>
                    <TableCell className="text-right font-medium">{value} {n.liters_per_100km ? 'L' : 'kWh'}/100km</TableCell>
                    <TableCell className={cn('text-sm', dev !== null && Math.abs(dev) > 15 && 'font-semibold text-destructive')}>
                      {dev === null ? '—' : `${dev > 0 ? '+' : ''}${dev}%`}
                    </TableCell>
                    <TableCell className="text-sm">{n.basis ?? '—'}</TableCell>
                    <TableCell>{n.approved_at ? <Badge variant="success">Đã duyệt</Badge> : <Badge variant="warning">Chờ duyệt</Badge>}</TableCell>
                    <TableCell className="text-right">
                      {has('bdsc') && v?.ownership === 'v75' && (
                        <Button size="sm" variant="outline" title="Chép cho mọi xe cùng loại" onClick={() => copyToType(n)}><Copy className="h-3 w-3" /></Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      </div>
    )
  }

  // ---------------- Danh sách đội xe ----------------
  const fleetView = () => {
    const sel = selectedId ? vehicleMap.get(selectedId) : null
    if (sel) {
      return (
        <VehicleTechPanel vehicle={sel} status={statusMap.get(sel.id)} levels={levels} perms={permsFor(sel)} nameOf={nameOf}
          onBack={() => openVehicle(null)} onChanged={reload} />
      )
    }
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {['san_sang', 'bi_chan', 'sua_chua', 'bao_duong', 'cho_dang_kiem', 'ngung'].map(k => (
            <button key={k} type="button" onClick={() => setFAvail(fAvail === k ? '' : k)}
              className={cn('rounded-full border px-3 py-1 text-sm', fAvail === k ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent')}>
              {AVAILABILITY_LABEL[k]} <b>{counts[k] ?? 0}</b>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
            <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Biển số / mã xe…" className="pl-8" />
          </div>
          <Select className="w-auto" value={fTeam} onChange={e => setFTeam(e.target.value)}>
            <option value="">Đội: tất cả</option>
            {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
          <Select className="w-auto" value={fType} onChange={e => setFType(e.target.value)}>
            <option value="">Loại: tất cả</option>
            {types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
          {has('bdsc') && (
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              <Button variant="outline" onClick={() => setImportOpen(true)}><FileSpreadsheet className="mr-1 h-4 w-4" /> Nhập Excel giấy tờ</Button>
              <Button variant="outline" onClick={onApplyPlans}><CalendarCog className="mr-1 h-4 w-4" /> Áp cấp BD chuẩn cho mọi xe</Button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow>
              <TableHead>Biển số</TableHead><TableHead>Loại</TableHead><TableHead>Đội / Nhà xe</TableHead>
              <TableHead className="text-right">Km</TableHead><TableHead>Trạng thái</TableHead><TableHead>Lý do / cảnh báo</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {loading ? <TableRowSkeleton cols={6} rows={5} />
                : visible.length === 0 ? <TableEmpty colSpan={6} />
                : visible.map(v => {
                  const s = statusMap.get(v.id)
                  const av = s?.availability ?? 'san_sang'
                  return (
                    <TableRow key={v.id} className="cursor-pointer" onClick={() => openVehicle(v.id)}>
                      <TableCell className="font-semibold">{String(v.plate_number)}</TableCell>
                      <TableCell className="text-sm">{nameOf.get(String(v.vehicle_type_id))}</TableCell>
                      <TableCell className="text-sm">{nameOf.get(String(v.team_department_id ?? v.vendor_id))}</TableCell>
                      <TableCell className="text-right">{s?.current_km !== null && s?.current_km !== undefined ? Math.round(s.current_km).toLocaleString('vi-VN') : '—'}</TableCell>
                      <TableCell>
                        <Badge variant={AVAIL_VARIANT[av] ?? 'secondary'}>
                          {av === 'sua_chua' || av === 'bao_duong' ? <Wrench className="mr-1 h-3 w-3" /> : null}{AVAILABILITY_LABEL[av] ?? av}
                        </Badge>
                      </TableCell>
                      <TableCell className="max-w-md text-sm">
                        {s?.blocks.length ? <span className="text-destructive">{s.blocks.join('; ')}</span>
                          : s?.warnings.length ? <span className="text-amber-600">{s.warnings.join('; ')}</span> : '—'}
                      </TableCell>
                    </TableRow>
                  )
                })}
            </TableBody>
          </Table>
        </div>
        <div className="text-xs text-muted-foreground">{visible.length} / {vehicles.length} xe. Thêm/sửa thông tin xe ở Vận tải › Danh mục › Xe.</div>
      </div>
    )
  }

  const docLookups = () => ({
    vehicles: vehicles.map(v => ({ id: v.id, code: String(v.code), plate_number: String(v.plate_number) })),
    docTypes: DOC_TYPE_LABEL as Record<string, string>,
    noExpiry: DOC_NO_EXPIRY as string[],
  })

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Wrench className="h-6 w-6 text-primary" /> Kỹ thuật xe</h1>
        <p className="text-sm text-muted-foreground">
          Giấy tờ, bảo dưỡng, số km, định mức nhiên liệu. Xe thiếu giấy tờ, hết hạn hoặc quá hạn bảo dưỡng sẽ bị chặn khi điều xe.
        </p>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b">
        {TABS.map(t => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)}
            className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium',
              tab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {t.label}
          </button>
        ))}
      </div>

      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {banner && <Alert><AlertDescription>{banner}</AlertDescription></Alert>}

      {tab === 'fleet' && fleetView()}
      {tab === 'alerts' && <TmsAlertsCard onOpenVehicle={id => openVehicle(id)} />}
      {tab === 'norms' && normsView()}
      {tab === 'levels' && (
        <CatalogCrud table="maintenance_levels" entityLabel="cấp bảo dưỡng"
          defaults={() => ({ rank: '1' })}
          canCreate={has('bdsc')} canEdit={() => has('bdsc')} canDelete={() => has('bdsc')}
          searchKeys={['code', 'name']} onLoaded={rows => setLevels(rows as unknown as MaintenanceLevel[])}
          formDescription="Cấp cao (rank lớn) làm thì tính luôn các cấp thấp hơn. Đổi chu kỳ ở đây chỉ áp cho kế hoạch tạo mới; kế hoạch đã có sửa ở từng xe."
          fields={[
            { key: 'code', label: 'Mã', required: true, upper: true },
            { key: 'rank', label: 'Thứ bậc (1 = thấp nhất)', type: 'number', required: true },
            { key: 'name', label: 'Tên', required: true, full: true },
            { key: 'interval_km', label: 'Chu kỳ km', type: 'number' },
            { key: 'interval_months', label: 'Chu kỳ tháng', type: 'number' },
            { key: 'checklist', label: 'Hạng mục', type: 'textarea' },
          ]}
          beforeSave={pl => (pl.interval_km === null && pl.interval_months === null ? 'Nhập chu kỳ km hoặc chu kỳ tháng.' : pl)}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'name', label: 'Cấp', render: r => <span className="font-medium">{String(r.name)}</span> },
            { key: 'rank', label: 'Thứ bậc', className: 'text-right' },
            { key: 'interval_km', label: 'Chu kỳ', render: r => [r.interval_km ? `${Number(r.interval_km).toLocaleString('vi-VN')} km` : '', r.interval_months ? `${String(r.interval_months)} tháng` : ''].filter(Boolean).join(' / ') },
            { key: 'checklist', label: 'Hạng mục', render: r => <span className="text-sm text-muted-foreground">{String(r.checklist ?? '—')}</span> },
          ]} />
      )}

      <TmsImportDialog
        open={importOpen} onOpenChange={setImportOpen}
        title="Nhập giấy tờ xe từ Excel"
        description="Mỗi dòng thêm 1 giấy tờ (giấy tờ cũ giữ làm lịch sử). Nhận diện xe theo mã xe hoặc biển số. Ảnh/scan bổ sung sau ở hồ sơ từng xe."
        onDownloadTemplate={async () => { const m = await import('@/lib/tmsImport'); m.downloadVehicleDocTemplate(docLookups()) }}
        parseFile={async f => {
          const m = await import('@/lib/tmsImport')
          const lk = docLookups()
          return (await m.readSheetRows(f)).map(r => m.parseVehicleDocRow(r.cells, r.rowNumber, lk))
        }}
        apply={rows => insertVehicleDocs(rows)}
        onDone={reload} />
    </div>
  )
}
