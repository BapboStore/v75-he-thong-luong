/**
 * TMS — Vận tải › Danh mục (v0.43, GĐ1 Danh mục nền).
 * Một trang nhiều tab; tab và nút hiện theo vai trò TMS (tms_user_roles),
 * quyền thật do RLS (migration 042–043). Thiết kế: docs/tms/GD1_danh_muc_nen.md
 */
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowLeftRight, FileSpreadsheet, Lock, MapPinned, Receipt, Truck, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { useAuth } from '@/contexts/AuthContext'
import { CatalogCrud, type FieldDef, type Form } from '@/components/tms/CatalogCrud'
import { PriceListsTab } from '@/components/tms/PriceListsTab'
import { RolesTab, RouteDetailDialog, SettingsTab, TollFeesDialog } from '@/components/tms/TmsAdminTabs'
import { TmsImportDialog } from '@/components/tms/TmsImportDialog'
import {
  CONTRACT_STATUS_LABEL, CUSTOMER_STATUS_LABEL, CUSTOMER_TYPE_LABEL, DRIVER_SOURCE_LABEL, DRIVER_STATUS_LABEL,
  FUEL_TYPE_LABEL, LOCATION_TYPE_LABEL, MISSION_STATUS_LABEL, OWNERSHIP_LABEL, VEHICLE_STATUS_LABEL,
  VENDOR_STATUS_LABEL, bulkCreateDrivers, changeVehicleTeam, drivableVehicleTypes, expiryLevel, getWarnDays,
  hasTmsRole, isTmsStaff, labelOptions, listFleetEmployees, listFleetTeams, listLicenseClasses, listLicenseCoverage, listRows,
  listVehicleTypes, nextCode, rowOptions, tmsErrorText, updateByCode, upsertByCode, useTmsAccess,
  type ExpiryLevel, type FleetEmployee, type FleetTeam, type LicenseClass, type Row, type TmsRole, type VehicleType,
} from '@/lib/tms'
import { cn, fmtVND } from '@/lib/utils'

type TabKey = 'customers' | 'missions' | 'contracts' | 'prices' | 'locations' | 'routes' | 'tolls'
  | 'vehicles' | 'vendors' | 'drivers' | 'types' | 'roles' | 'settings'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'customers', label: 'Khách hàng' },
  { key: 'missions', label: 'Nhiệm vụ' },
  { key: 'contracts', label: 'Hợp đồng' },
  { key: 'prices', label: 'Bảng giá' },
  { key: 'locations', label: 'Địa điểm' },
  { key: 'routes', label: 'Tuyến' },
  { key: 'tolls', label: 'Trạm thu phí' },
  { key: 'vehicles', label: 'Xe' },
  { key: 'vendors', label: 'Nhà xe' },
  { key: 'drivers', label: 'Lái xe' },
  { key: 'types', label: 'Loại xe & hạng bằng' },
  { key: 'roles', label: 'Phân quyền TMS' },
  { key: 'settings', label: 'Tham số' },
]

const fmtDate = (v: unknown) => (typeof v === 'string' && v ? v.slice(0, 10).split('-').reverse().join('/') : '—')
const s = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v))
const BOOL_OPTIONS = [{ value: 'true', label: 'Có' }, { value: 'false', label: 'Không' }]
const toBool = (p: Record<string, unknown>, k: string) => { if (p[k] !== null && p[k] !== undefined) p[k] = p[k] === 'true' }

const EXPIRY_BADGE: Record<ExpiryLevel, { variant: 'success' | 'warning' | 'destructive' | 'secondary' | 'info'; text: string }> = {
  ok: { variant: 'success', text: '' },
  warn: { variant: 'info', text: 'sắp hết hạn' },
  soon: { variant: 'warning', text: 'sắp hết hạn' },
  urgent: { variant: 'destructive', text: 'sắp hết hạn' },
  expired: { variant: 'destructive', text: 'đã hết hạn' },
  missing: { variant: 'secondary', text: 'chưa khai' },
}

function ExpiryCell({ value, today, warnDays }: { value: unknown; today: Date; warnDays: number[] }) {
  const lv = expiryLevel(typeof value === 'string' ? value : null, today, warnDays)
  if (lv === 'missing') return <Badge variant="secondary">Chưa khai</Badge>
  if (lv === 'ok') return <span>{fmtDate(value)}</span>
  return <Badge variant={EXPIRY_BADGE[lv].variant}>{fmtDate(value)} · {EXPIRY_BADGE[lv].text}</Badge>
}

const statusBadge = (labels: Record<string, string>, good: string) => (r: Row) => {
  const v = String(r.status ?? '')
  return <Badge variant={v === good ? 'success' : 'secondary'}>{labels[v] ?? v}</Badge>
}

export default function TmsCatalogPage() {
  const { profile } = useAuth()
  const isAdmin = profile?.user.role === 'admin_he_thong'
  const access = useTmsAccess(profile?.user.id, isAdmin)
  const has = (r: TmsRole, dept?: string | null) => hasTmsRole(access, r, dept)

  const [params, setParams] = useSearchParams()
  const tab = (TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'customers') as TabKey

  // Danh mục tra cứu dùng chung giữa các tab
  const [customers, setCustomers] = useState<Row[]>([])
  const [contracts, setContracts] = useState<Row[]>([])
  const [vendors, setVendors] = useState<Row[]>([])
  const [locations, setLocations] = useState<Row[]>([])
  const [routes, setRoutes] = useState<Row[]>([])
  const [tollStations, setTollStations] = useState<Row[]>([])
  const [teams, setTeams] = useState<FleetTeam[]>([])
  const [vehicleTypes, setVehicleTypes] = useState<VehicleType[]>([])
  const [licenseClasses, setLicenseClasses] = useState<LicenseClass[]>([])
  const [coverage, setCoverage] = useState<{ holder_class_id: string; covered_class_id: string }[]>([])
  const [fleetEmployees, setFleetEmployees] = useState<FleetEmployee[]>([])
  const [warnDays, setWarnDays] = useState<number[]>([30, 15, 7])
  const [lookupError, setLookupError] = useState<string | null>(null)
  const today = useMemo(() => new Date(), [])

  const staff = isTmsStaff(access)
  const canPickEmployees = has('tchc') || has('doi_xe')

  useEffect(() => {
    if (!staff) return
    Promise.all([
      listRows('customers', 'name').then(setCustomers),
      listRows('service_contracts').then(setContracts),
      listRows('vendors').then(setVendors),
      listRows('locations', 'name').then(setLocations),
      listRows('routes').then(setRoutes),
      listRows('toll_stations').then(setTollStations),
      listFleetTeams().then(setTeams),
      listVehicleTypes().then(setVehicleTypes),
      listLicenseClasses().then(setLicenseClasses),
      listLicenseCoverage().then(setCoverage),
      getWarnDays().then(setWarnDays),
    ]).catch(e => setLookupError(tmsErrorText(e, 'Không tải được danh mục tra cứu.')))
  }, [staff])

  const reloadFleetEmployees = () => {
    if (canPickEmployees) listFleetEmployees().then(setFleetEmployees).catch(() => { /* không có quyền — bỏ qua */ })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reloadFleetEmployees, [canPickEmployees])

  // Hộp thoại phụ
  const [routeDetail, setRouteDetail] = useState<Row | null>(null)
  const [tollFees, setTollFees] = useState<Row | null>(null)
  const [teamChange, setTeamChange] = useState<{ row: Row; team: string; reason: string; reload: () => Promise<void> } | null>(null)
  const [teamChangeErr, setTeamChangeErr] = useState<string | null>(null)
  const [importKind, setImportKind] = useState<'vehicles' | 'licenses' | null>(null)
  const [driversKey, setDriversKey] = useState(0)
  const [vehiclesKey, setVehiclesKey] = useState(0)
  const [drivers, setDrivers] = useState<Row[]>([])
  const [banner, setBanner] = useState<string | null>(null)

  const nameOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of [...customers, ...vendors, ...locations, ...tollStations]) m.set(r.id, String(r.short_name || r.name))
    for (const t of teams) m.set(t.id, t.name)
    for (const t of vehicleTypes) m.set(t.id, t.name)
    for (const c of licenseClasses) m.set(c.id, c.regime === 'truoc_2025' ? `${c.code.replace('_CU', '')} (cũ)` : c.code)
    return m
  }, [customers, vendors, locations, tollStations, teams, vehicleTypes, licenseClasses])

  if (!profile || access === null) {
    return <div className="flex h-64 items-center justify-center text-sm text-muted-foreground">Đang tải quyền…</div>
  }
  if (!staff) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
        <Lock className="h-8 w-8" />
        <div className="font-medium text-foreground">Bạn chưa được cấp vai trò Vận tải</div>
        <div className="text-sm">
          {access.isDriver
            ? 'Hồ sơ lái xe của bạn sẽ xem trong app lái xe (đang xây dựng).'
            : 'Liên hệ Phòng TCHC để được cấp quyền dùng danh mục vận tải.'}
        </div>
      </div>
    )
  }

  const visibleTabs = TABS.filter(t => (t.key === 'roles' ? has('tchc') : true))
  const setTab = (k: TabKey) => setParams(p => { p.set('tab', k); return p }, { replace: true })

  // ---------------------------------------------------------------------
  // Trường form từng danh mục
  // ---------------------------------------------------------------------
  const customerFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'customer_type', label: 'Loại khách', type: 'select', required: true, options: labelOptions(CUSTOMER_TYPE_LABEL) },
    { key: 'name', label: 'Tên', required: true, full: true },
    { key: 'short_name', label: 'Tên viết tắt' },
    { key: 'tax_code', label: 'Mã số thuế', placeholder: '0101234567' },
    { key: 'phone', label: 'Điện thoại' },
    { key: 'email', label: 'Email' },
    { key: 'address', label: 'Địa chỉ', full: true },
    { key: 'contact_name', label: 'Người liên hệ' },
    { key: 'contact_phone', label: 'ĐT người liên hệ' },
    { key: 'billing_name', label: 'Tên xuất hoá đơn', full: true, hint: 'Để trống nếu trùng tên khách' },
    { key: 'billing_address', label: 'Địa chỉ xuất hoá đơn', full: true },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, options: labelOptions(CUSTOMER_STATUS_LABEL) },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const missionFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'fiscal_year', label: 'Năm', type: 'number', required: true },
    { key: 'name', label: 'Tên nhiệm vụ / dự toán', required: true, full: true },
    { key: 'decision_no', label: 'Số văn bản giao' },
    { key: 'decision_date', label: 'Ngày văn bản', type: 'date' },
    { key: 'issuer', label: 'Cơ quan giao' },
    { key: 'customer_id', label: 'Đơn vị sử dụng', type: 'select', options: rowOptions(customers) },
    { key: 'budget_amount', label: 'Dự toán (đồng)', type: 'number' },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, options: labelOptions(MISSION_STATUS_LABEL) },
    { key: 'valid_from', label: 'Từ ngày', type: 'date' },
    { key: 'valid_to', label: 'Đến ngày', type: 'date' },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const contractFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'contract_no', label: 'Số hợp đồng', required: true },
    { key: 'customer_id', label: 'Khách hàng', type: 'select', required: true, options: rowOptions(customers), full: true },
    { key: 'signed_date', label: 'Ngày ký', type: 'date' },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, options: labelOptions(CONTRACT_STATUS_LABEL) },
    { key: 'valid_from', label: 'Hiệu lực từ', type: 'date', required: true },
    { key: 'valid_to', label: 'Đến ngày', type: 'date' },
    { key: 'payment_term_days', label: 'Hạn thanh toán (ngày)', type: 'number' },
    { key: 'vat_rate', label: 'Thuế GTGT (%)', type: 'number', hint: 'Để trống = theo tham số mặc định' },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const locationFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'location_type', label: 'Loại', type: 'select', required: true, options: labelOptions(LOCATION_TYPE_LABEL) },
    { key: 'name', label: 'Tên', required: true, full: true },
    { key: 'address', label: 'Địa chỉ', full: true },
    { key: 'province', label: 'Tỉnh/TP' },
    { key: 'lat', label: 'Vĩ độ', type: 'number' },
    { key: 'lng', label: 'Kinh độ', type: 'number' },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const routeFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'is_round_trip', label: 'Khứ hồi', type: 'select', required: true, options: BOOL_OPTIONS },
    { key: 'name', label: 'Tên tuyến', required: true, full: true },
    { key: 'origin_location_id', label: 'Điểm đi', type: 'select', required: true, options: rowOptions(locations) },
    { key: 'destination_location_id', label: 'Điểm đến', type: 'select', required: true, options: rowOptions(locations) },
    { key: 'standard_km', label: 'Km định mức (1 chiều)', type: 'number', required: true },
    { key: 'standard_minutes', label: 'Thời gian (phút)', type: 'number' },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const tollFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'is_etc', label: 'Thu phí không dừng', type: 'select', required: true, options: BOOL_OPTIONS },
    { key: 'name', label: 'Tên trạm', required: true, full: true },
    { key: 'road', label: 'Tuyến đường', placeholder: 'CT.05' },
    { key: 'operator', label: 'Đơn vị khai thác' },
    { key: 'lat', label: 'Vĩ độ', type: 'number' },
    { key: 'lng', label: 'Kinh độ', type: 'number' },
  ]

  const vendorFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, options: labelOptions(VENDOR_STATUS_LABEL) },
    { key: 'name', label: 'Tên nhà xe', required: true, full: true },
    { key: 'tax_code', label: 'Mã số thuế' },
    { key: 'phone', label: 'Điện thoại' },
    { key: 'contact_name', label: 'Người liên hệ' },
    { key: 'email', label: 'Email' },
    { key: 'address', label: 'Địa chỉ', full: true },
    { key: 'bank_account', label: 'Số tài khoản' },
    { key: 'bank_name', label: 'Ngân hàng' },
    { key: 'framework_contract_no', label: 'Số HĐ nguyên tắc' },
    { key: 'framework_valid_to', label: 'HĐ nguyên tắc đến', type: 'date' },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const isV75 = (f: Form) => f.ownership === 'v75'
  const vehicleFields: FieldDef[] = [
    { key: 'code', label: 'Mã xe', required: true, upper: true },
    { key: 'plate_number', label: 'Biển số', required: true, placeholder: '29A-123.45' },
    { key: 'ownership', label: 'Sở hữu', type: 'select', required: true, options: labelOptions(OWNERSHIP_LABEL),
      readOnly: (_f, edit) => edit },
    { key: 'team_department_id', label: 'Đội', type: 'select', show: isV75, required: isV75,
      options: teams.map(t => ({ value: t.id, label: t.name })), readOnly: (_f, edit) => edit,
      hint: 'Đổi đội xe đã có: dùng nút "Đổi đội" (BGĐ/TCHC).' },
    { key: 'vendor_id', label: 'Nhà xe', type: 'select', show: f => f.ownership === 'thue_ngoai',
      required: f => f.ownership === 'thue_ngoai', options: rowOptions(vendors.filter(v => !Array.isArray(v.kinds) || (v.kinds as string[]).includes('cho_thue_xe'))) },
    { key: 'vehicle_type_id', label: 'Loại xe', type: 'select', required: true,
      options: vehicleTypes.map(t => ({ value: t.id, label: t.name })) },
    { key: 'seat_count', label: 'Số chỗ thực tế', type: 'number', hint: 'Để trống = theo loại xe' },
    { key: 'brand', label: 'Hãng' },
    { key: 'model', label: 'Model' },
    { key: 'manufacture_year', label: 'Năm sản xuất', type: 'number' },
    { key: 'color', label: 'Màu' },
    { key: 'vin', label: 'Số khung' },
    { key: 'engine_no', label: 'Số máy' },
    { key: 'fuel_type', label: 'Nhiên liệu', type: 'select', required: true, options: labelOptions(FUEL_TYPE_LABEL) },
    { key: 'tank_capacity_l', label: 'Dung tích bình (L)', type: 'number',
      required: f => isV75(f) && ['xang', 'dau', 'hybrid'].includes(f.fuel_type) },
    { key: 'battery_kwh', label: 'Pin (kWh)', type: 'number', required: f => isV75(f) && ['dien', 'hybrid'].includes(f.fuel_type) },
    { key: 'gps_device_id', label: 'Mã thiết bị GSHT' },
    { key: 'etc_tag_no', label: 'Thẻ thu phí không dừng' },
    { key: 'in_service_date', label: 'Ngày đưa vào sử dụng', type: 'date' },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, options: labelOptions(VEHICLE_STATUS_LABEL) },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const isNhaXe = (f: Form) => f.source === 'nha_xe'
  const driverFields: FieldDef[] = [
    { key: 'code', label: 'Mã lái xe', required: true, upper: true },
    { key: 'source', label: 'Nguồn', type: 'select', required: true, options: labelOptions(DRIVER_SOURCE_LABEL),
      readOnly: (_f, edit) => edit },
    { key: 'employee_id', label: 'Nhân viên', type: 'select', full: true, show: f => f.source === 'v75', required: f => f.source === 'v75',
      readOnly: (_f, edit) => edit,
      options: f => fleetEmployees.filter(e => !e.has_driver || e.employee_id === f.employee_id)
        .map(e => ({ value: e.employee_id, label: `${e.ho_ten} — ${e.dept_name}` })),
      hint: 'Họ tên, SĐT, đội lấy tự động từ hồ sơ nhân viên.' },
    { key: 'vendor_id', label: 'Nhà xe', type: 'select', show: isNhaXe, required: isNhaXe, options: rowOptions(vendors.filter(v => !Array.isArray(v.kinds) || (v.kinds as string[]).includes('cho_thue_xe'))) },
    { key: 'full_name', label: 'Họ tên', show: isNhaXe, required: isNhaXe },
    { key: 'phone', label: 'Điện thoại', show: isNhaXe },
    { key: 'id_number', label: 'CCCD', show: isNhaXe },
    { key: 'license_no', label: 'Số bằng lái' },
    { key: 'license_class_id', label: 'Hạng bằng', type: 'select',
      options: licenseClasses.map(c => ({ value: c.id, label: `${nameOf.get(c.id)} — ${c.description ?? c.name}` })) },
    { key: 'license_issued_date', label: 'Ngày cấp', type: 'date' },
    { key: 'license_expiry_date', label: 'Ngày hết hạn', type: 'date' },
    { key: 'license_issuer', label: 'Nơi cấp' },
    { key: 'health_check_date', label: 'Ngày khám sức khoẻ', type: 'date' },
    { key: 'health_check_expiry', label: 'Hạn khám sức khoẻ', type: 'date' },
    { key: 'status', label: 'Trạng thái', type: 'select', required: true, options: labelOptions(DRIVER_STATUS_LABEL) },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  const typeFields: FieldDef[] = [
    { key: 'code', label: 'Mã', required: true, upper: true },
    { key: 'name', label: 'Tên', required: true },
    { key: 'seat_count', label: 'Số chỗ (kể cả lái)', type: 'number', required: true },
    { key: 'required_license_class_id', label: 'Hạng bằng tối thiểu', type: 'select', required: true,
      options: licenseClasses.filter(c => c.regime === 'luat_2024').map(c => ({ value: c.id, label: `${c.code} — ${c.description ?? ''}` })) },
    { key: 'toll_class', label: 'Nhóm phí đường bộ (1–5)', type: 'number', required: true },
    { key: 'sort_order', label: 'Thứ tự', type: 'number' },
    { key: 'note', label: 'Ghi chú', type: 'textarea' },
  ]

  // ---------------------------------------------------------------------
  // Nhập Excel
  // ---------------------------------------------------------------------
  const importLookups = () => ({
    vehicleTypes, licenseClasses,
    teams: teams.map(t => ({ id: t.id, code: t.code })),
    vendors: vendors.map(v => ({ id: v.id, code: String(v.code) })),
  })

  const onBulkDrivers = async () => {
    if (!confirm('Tạo hồ sơ lái xe cho mọi nhân viên đang làm việc ở hai đội xe mà chưa có hồ sơ?\nMã tự sinh LX-xxx; số bằng, hạng, hạn cần nhập thêm (có thể nhập bằng Excel).')) return
    try {
      const n = await bulkCreateDrivers()
      setBanner(`Đã tạo ${n} hồ sơ lái xe.`)
      setDriversKey(k => k + 1); reloadFleetEmployees()
    } catch (e) { setBanner(tmsErrorText(e, 'Tạo hàng loạt thất bại.')) }
  }

  const onChangeTeam = async () => {
    if (!teamChange) return
    if (!teamChange.team || !teamChange.reason.trim()) { setTeamChangeErr('Chọn đội mới và nhập lý do.'); return }
    try {
      await changeVehicleTeam(teamChange.row.id, teamChange.team, teamChange.reason.trim())
      await teamChange.reload(); setTeamChange(null)
    } catch (e) { setTeamChangeErr(tmsErrorText(e, 'Đổi đội thất bại.')) }
  }

  const code = (prefix: string, width = 3) => (rows: Row[]) => nextCode(rows.map(r => String(r.code)), prefix, width)

  // ---------------------------------------------------------------------
  // Nội dung tab
  // ---------------------------------------------------------------------
  const renderTab = () => {
    switch (tab) {
      case 'customers': return (
        <CatalogCrud table="customers" entityLabel="khách hàng" fields={customerFields}
          defaults={rows => ({ code: code('KH-', 4)(rows), customer_type: 'co_quan_bo', status: 'active' })}
          canCreate={has('khkd')} canEdit={() => has('khkd') || has('kttc')} canDelete={() => has('khkd')}
          searchKeys={['code', 'name', 'short_name', 'tax_code']} onLoaded={setCustomers}
          filters={[{ key: 'customer_type', label: 'Loại', options: labelOptions(CUSTOMER_TYPE_LABEL) }]}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'name', label: 'Tên', render: r => <span className="font-medium">{s(r.name)}</span> },
            { key: 'customer_type', label: 'Loại', render: r => CUSTOMER_TYPE_LABEL[r.customer_type as keyof typeof CUSTOMER_TYPE_LABEL] },
            { key: 'tax_code', label: 'MST', render: r => s(r.tax_code) },
            { key: 'contact_name', label: 'Liên hệ', render: r => [r.contact_name, r.contact_phone].filter(Boolean).join(' · ') || '—' },
            { key: 'status', label: 'Trạng thái', render: statusBadge(CUSTOMER_STATUS_LABEL, 'active') },
          ]} />
      )
      case 'missions': return (
        <CatalogCrud table="missions" entityLabel="nhiệm vụ / dự toán" fields={missionFields}
          defaults={rows => ({ code: code(`NV-${today.getFullYear()}-`)(rows), fiscal_year: String(today.getFullYear()), status: 'draft' })}
          canCreate={has('khkd')} canEdit={() => has('khkd')} canDelete={() => has('khkd')}
          searchKeys={['code', 'name', 'decision_no']}
          formDescription="Kế hoạch / nhiệm vụ Bộ giao — chuyến NHIỆM VỤ (GĐ3) gắn vào đây để báo cáo chi phí theo dự toán."
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'name', label: 'Nhiệm vụ', render: r => <span className="font-medium">{s(r.name)}</span> },
            { key: 'decision_no', label: 'Văn bản', render: r => s(r.decision_no) },
            { key: 'fiscal_year', label: 'Năm' },
            { key: 'budget_amount', label: 'Dự toán', className: 'text-right', render: r => (r.budget_amount ? fmtVND(Number(r.budget_amount)) : '—') },
            { key: 'status', label: 'Trạng thái', render: statusBadge(MISSION_STATUS_LABEL, 'active') },
          ]} />
      )
      case 'contracts': return (
        <CatalogCrud table="service_contracts" entityLabel="hợp đồng" fields={contractFields}
          defaults={rows => ({ code: code(`HD-${today.getFullYear()}-`)(rows), status: 'draft' })}
          canCreate={has('khkd')} canEdit={() => has('khkd')} canDelete={() => has('khkd')}
          searchKeys={['code', 'contract_no']} onLoaded={setContracts}
          filters={[{ key: 'status', label: 'Trạng thái', options: labelOptions(CONTRACT_STATUS_LABEL) }]}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'contract_no', label: 'Số HĐ', render: r => <span className="font-medium">{s(r.contract_no)}</span> },
            { key: 'customer_id', label: 'Khách hàng', render: r => nameOf.get(String(r.customer_id)) ?? '—' },
            { key: 'valid_from', label: 'Hiệu lực', render: r => `${fmtDate(r.valid_from)} → ${fmtDate(r.valid_to)}` },
            { key: 'status', label: 'Trạng thái', render: statusBadge(CONTRACT_STATUS_LABEL, 'active') },
          ]} />
      )
      case 'prices': return (
        <PriceListsTab canEdit={has('khkd')} canApprove={has('bgd')} contracts={contracts} customers={customers}
          routes={routes} vehicleTypes={vehicleTypes} />
      )
      case 'locations': return (
        <CatalogCrud table="locations" entityLabel="địa điểm" fields={locationFields}
          defaults={rows => ({ code: code('DD-')(rows), location_type: 'khac' })}
          canCreate={has('khkd') || has('doi_xe')} canEdit={() => has('khkd') || has('doi_xe')} canDelete={() => has('khkd') || has('doi_xe')}
          searchKeys={['code', 'name', 'address', 'province']} onLoaded={setLocations}
          filters={[{ key: 'location_type', label: 'Loại', options: labelOptions(LOCATION_TYPE_LABEL) }]}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'name', label: 'Tên', render: r => <span className="font-medium">{s(r.name)}</span> },
            { key: 'location_type', label: 'Loại', render: r => LOCATION_TYPE_LABEL[r.location_type as keyof typeof LOCATION_TYPE_LABEL] },
            { key: 'address', label: 'Địa chỉ', render: r => s(r.address) },
            { key: 'province', label: 'Tỉnh/TP', render: r => s(r.province) },
          ]} />
      )
      case 'routes': return (
        <CatalogCrud table="routes" entityLabel="tuyến" fields={routeFields}
          defaults={rows => ({ code: code('TU-')(rows), is_round_trip: 'false' })}
          canCreate={has('khkd') || has('doi_xe')} canEdit={() => has('khkd') || has('doi_xe')} canDelete={() => has('khkd') || has('doi_xe')}
          searchKeys={['code', 'name']} onLoaded={setRoutes}
          beforeSave={(pl, f) => {
            if (f.origin_location_id && f.origin_location_id === f.destination_location_id && f.is_round_trip !== 'true')
              return 'Điểm đi trùng điểm đến — nếu là tuyến vòng thì chọn "Khứ hồi".'
            toBool(pl, 'is_round_trip'); return pl
          }}
          rowActions={r => (
            <Button size="sm" variant="outline" title="Điểm dừng & trạm thu phí" onClick={() => setRouteDetail(r)}>
              <MapPinned className="h-3 w-3" />
            </Button>
          )}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'name', label: 'Tuyến', render: r => <span className="font-medium">{s(r.name)}</span> },
            { key: 'origin_location_id', label: 'Đi → Đến', render: r => `${nameOf.get(String(r.origin_location_id)) ?? '?'} → ${nameOf.get(String(r.destination_location_id)) ?? '?'}` },
            { key: 'standard_km', label: 'Km định mức', className: 'text-right', render: r => `${s(r.standard_km)}${r.is_round_trip ? ' ×2' : ''}` },
            { key: 'standard_minutes', label: 'Phút', className: 'text-right', render: r => s(r.standard_minutes) },
          ]} />
      )
      case 'tolls': return (
        <CatalogCrud table="toll_stations" entityLabel="trạm thu phí" fields={tollFields}
          defaults={rows => ({ code: code('TP-')(rows), is_etc: 'true' })}
          canCreate={has('khkd') || has('doi_xe')} canEdit={() => has('khkd') || has('doi_xe')} canDelete={() => has('khkd') || has('doi_xe')}
          searchKeys={['code', 'name', 'road']} onLoaded={setTollStations}
          beforeSave={pl => { toBool(pl, 'is_etc'); return pl }}
          rowActions={r => (
            <Button size="sm" variant="outline" title="Biểu phí theo nhóm xe" onClick={() => setTollFees(r)}>
              <Receipt className="h-3 w-3" />
            </Button>
          )}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'name', label: 'Trạm', render: r => <span className="font-medium">{s(r.name)}</span> },
            { key: 'road', label: 'Tuyến đường', render: r => s(r.road) },
            { key: 'operator', label: 'Đơn vị khai thác', render: r => s(r.operator) },
            { key: 'is_etc', label: 'Không dừng', render: r => (r.is_etc ? 'Có' : 'Không') },
          ]} />
      )
      case 'vehicles': return (
        <CatalogCrud table="vehicles" entityLabel="xe" fields={vehicleFields} reloadKey={vehiclesKey}
          defaults={rows => has('bdsc')
            ? { code: code('XE-')(rows), ownership: 'v75', fuel_type: 'dau', status: 'dang_su_dung' }
            : { code: code('XE-N')(rows), ownership: 'thue_ngoai', fuel_type: 'dau', status: 'dang_su_dung' }}
          canCreate={has('bdsc') || has('khkd') || has('doi_xe')}
          canEdit={r => has('bdsc') || (r.ownership === 'thue_ngoai' && (has('khkd') || has('doi_xe')))}
          canDelete={r => has('bdsc') || (r.ownership === 'thue_ngoai' && (has('khkd') || has('doi_xe')))}
          beforeSave={(pl, f, edit) => (!edit && f.ownership === 'v75' && !has('bdsc') ? 'Chỉ Trạm BDSC được thêm xe V75; bạn chỉ thêm được xe thuê ngoài.' : pl)}
          searchKeys={['code', 'plate_number', 'brand', 'model']}
          formDescription="Giấy tờ xe, bảo dưỡng và trạng thái kỹ thuật làm ở giai đoạn sau (GĐ2A)."
          filters={[
            { key: 'ownership', label: 'Sở hữu', options: labelOptions(OWNERSHIP_LABEL) },
            { key: 'team_department_id', label: 'Đội', options: teams.map(t => ({ value: t.id, label: t.name })) },
            { key: 'vehicle_type_id', label: 'Loại', options: vehicleTypes.map(t => ({ value: t.id, label: t.name })) },
          ]}
          toolbar={() => has('bdsc') && (
            <Button variant="outline" onClick={() => setImportKind('vehicles')}><FileSpreadsheet className="mr-1 h-4 w-4" /> Nhập Excel</Button>
          )}
          rowActions={(r, reload) => (r.ownership === 'v75' && (has('bgd') || has('tchc')) ? (
            <Button size="sm" variant="outline" title="Đổi đội" onClick={() => {
              setTeamChangeErr(null); setTeamChange({ row: r, team: '', reason: '', reload })
            }}><ArrowLeftRight className="h-3 w-3" /></Button>
          ) : null)}
          rowClassName={r => (r.status === 'thanh_ly' ? 'opacity-60' : '')}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'plate_number', label: 'Biển số', render: r => <span className="font-semibold">{s(r.plate_number)}</span> },
            { key: 'vehicle_type_id', label: 'Loại', render: r => nameOf.get(String(r.vehicle_type_id)) ?? '—' },
            { key: 'team_department_id', label: 'Đội / Nhà xe', render: r => nameOf.get(String(r.team_department_id ?? r.vendor_id)) ?? '—' },
            { key: 'brand', label: 'Xe', render: r => [r.brand, r.model, r.manufacture_year].filter(Boolean).join(' ') || '—' },
            { key: 'fuel_type', label: 'Nhiên liệu', render: r => `${FUEL_TYPE_LABEL[r.fuel_type as keyof typeof FUEL_TYPE_LABEL]}${r.tank_capacity_l ? ` · ${String(r.tank_capacity_l)} L` : ''}${r.battery_kwh ? ` · ${String(r.battery_kwh)} kWh` : ''}` },
            { key: 'status', label: 'Trạng thái', render: statusBadge(VEHICLE_STATUS_LABEL, 'dang_su_dung') },
          ]} />
      )
      case 'vendors': return (
        <CatalogCrud table="vendors" entityLabel="nhà xe" fields={vendorFields}
          defaults={rows => ({ code: code('NX-')(rows), status: 'active' })}
          canCreate={has('khkd')} canEdit={() => has('khkd') || has('kttc')} canDelete={() => has('khkd')}
          searchKeys={['code', 'name', 'tax_code', 'phone']} onLoaded={setVendors}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'name', label: 'Nhà xe', render: r => <span className="font-medium">{s(r.name)}</span> },
            { key: 'tax_code', label: 'MST', render: r => s(r.tax_code) },
            { key: 'phone', label: 'Liên hệ', render: r => [r.contact_name, r.phone].filter(Boolean).join(' · ') || '—' },
            { key: 'framework_valid_to', label: 'HĐ nguyên tắc đến', render: r => fmtDate(r.framework_valid_to) },
            { key: 'status', label: 'Trạng thái', render: statusBadge(VENDOR_STATUS_LABEL, 'active') },
          ]} />
      )
      case 'drivers': return (
        <CatalogCrud table="drivers" entityLabel="lái xe" fields={driverFields} reloadKey={driversKey}
          defaults={rows => (has('tchc') || has('doi_xe')
            ? { code: code('LX-')(rows), source: 'v75', status: 'dang_lai' }
            : { code: code('LXN-')(rows), source: 'nha_xe', status: 'dang_lai' })}
          canCreate={has('tchc') || has('khkd') || has('doi_xe')}
          canEdit={r => has('tchc') || (r.source === 'v75' && has('doi_xe', String(r.team_department_id)))
            || (r.source === 'nha_xe' && (has('khkd') || has('doi_xe')))}
          canDelete={r => has('tchc') || (r.source === 'nha_xe' && (has('khkd') || has('doi_xe')))}
          beforeSave={(pl, f, edit) => {
            if (!edit && f.source === 'v75' && !has('tchc') && !has('doi_xe')) return 'Hồ sơ lái V75 do TCHC / Đội xe tạo.'
            if (f.license_issued_date && f.license_expiry_date && f.license_expiry_date <= f.license_issued_date) return 'Ngày hết hạn bằng phải sau ngày cấp.'
            return pl
          }}
          searchKeys={['code', 'full_name', 'phone', 'license_no']}
          onLoaded={rows => { setDrivers(rows); reloadFleetEmployees() }}
          filters={[
            { key: 'source', label: 'Nguồn', options: labelOptions(DRIVER_SOURCE_LABEL) },
            { key: 'team_department_id', label: 'Đội', options: teams.map(t => ({ value: t.id, label: t.name })) },
            { key: 'status', label: 'Trạng thái', options: labelOptions(DRIVER_STATUS_LABEL) },
          ]}
          toolbar={() => (
            <>
              {has('tchc') && (
                <Button variant="outline" onClick={onBulkDrivers}><Users className="mr-1 h-4 w-4" /> Tạo từ NV đội xe</Button>
              )}
              {(has('tchc') || has('doi_xe')) && (
                <Button variant="outline" onClick={() => setImportKind('licenses')}><FileSpreadsheet className="mr-1 h-4 w-4" /> Nhập bằng lái Excel</Button>
              )}
            </>
          )}
          rowClassName={r => (r.status === 'nghi' ? 'opacity-60' : '')}
          columns={[
            { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
            { key: 'full_name', label: 'Họ tên', render: r => <span className="font-medium">{s(r.full_name)}</span> },
            { key: 'team_department_id', label: 'Đội / Nhà xe', render: r => nameOf.get(String(r.team_department_id ?? r.vendor_id)) ?? '—' },
            { key: 'license_class_id', label: 'Hạng', render: r => (r.license_class_id ? nameOf.get(String(r.license_class_id)) : '—') },
            { key: 'license_expiry_date', label: 'Hạn bằng', render: r => <ExpiryCell value={r.license_expiry_date} today={today} warnDays={warnDays} /> },
            { key: 'health_check_expiry', label: 'Hạn khám SK', render: r => (r.health_check_expiry ? <ExpiryCell value={r.health_check_expiry} today={today} warnDays={warnDays} /> : '—') },
            { key: 'drivable', label: 'Lái được', render: r => drivableVehicleTypes(r.license_class_id as string | null, coverage, vehicleTypes).map(t => t.seat_count).join(' · ') || '—' },
            { key: 'status', label: 'Trạng thái', render: statusBadge(DRIVER_STATUS_LABEL, 'dang_lai') },
          ]} />
      )
      case 'types': return (
        <div className="space-y-6">
          <CatalogCrud table="vehicle_types" entityLabel="loại xe" fields={typeFields}
            defaults={() => ({ toll_class: '1' })}
            canCreate={has('bdsc') || has('tchc')} canEdit={() => has('bdsc') || has('tchc')}
            searchKeys={['code', 'name']} onLoaded={rows => setVehicleTypes(rows as unknown as VehicleType[])}
            columns={[
              { key: 'code', label: 'Mã', className: 'font-mono text-xs' },
              { key: 'name', label: 'Loại xe', render: r => <span className="font-medium">{s(r.name)}</span> },
              { key: 'seat_count', label: 'Số chỗ (kể lái)', className: 'text-right' },
              { key: 'required_license_class_id', label: 'Hạng bằng tối thiểu', render: r => nameOf.get(String(r.required_license_class_id)) ?? '—' },
              { key: 'toll_class', label: 'Nhóm phí', className: 'text-right' },
            ]} />
          <div className="space-y-2">
            <h3 className="font-semibold">Hạng bằng lái và quy đổi</h3>
            <p className="text-xs text-muted-foreground">
              Căn cứ Luật TTATGT đường bộ 2024 (36/2024/QH15) Điều 57, 89; Thông tư 35/2024/TT-BGTVT — <b>cần kiểm tra hiệu lực</b>.
            </p>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Hạng</TableHead><TableHead>Mô tả</TableHead><TableHead>Lái được loại xe</TableHead></TableRow></TableHeader>
                <TableBody>
                  {licenseClasses.map(c => (
                    <TableRow key={c.id} className={c.regime === 'truoc_2025' ? 'text-muted-foreground' : ''}>
                      <TableCell className="font-mono">{nameOf.get(c.id)}</TableCell>
                      <TableCell className="text-sm">{c.description}</TableCell>
                      <TableCell className="text-sm">{drivableVehicleTypes(c.id, coverage, vehicleTypes).map(t => t.name).join(', ') || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </div>
      )
      case 'roles': return <RolesTab teams={teams} canEdit={has('tchc')} />
      case 'settings': return <SettingsTab canEdit={has('tchc')} />
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold"><Truck className="h-6 w-6 text-primary" /> Danh mục vận tải</h1>
        <p className="text-sm text-muted-foreground">
          Nền tảng cho điều xe: khách hàng, hợp đồng, bảng giá, tuyến, xe, nhà xe, lái xe.
          {' '}Vai trò của bạn: {access.isAdmin ? 'Admin hệ thống (mọi quyền)' : access.roles.map(r => r.role.toUpperCase()).join(', ')}
        </p>
      </div>

      <div className="flex gap-1 overflow-x-auto border-b">
        {visibleTabs.map(t => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)}
            className={cn('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {t.label}
          </button>
        ))}
      </div>

      {lookupError && <Alert variant="destructive"><AlertDescription>{lookupError}</AlertDescription></Alert>}
      {banner && <Alert><AlertDescription>{banner}</AlertDescription></Alert>}

      {renderTab()}

      <RouteDetailDialog route={routeDetail} locations={locations} tollStations={tollStations}
        canEdit={has('khkd') || has('doi_xe')} onClose={() => setRouteDetail(null)} />
      <TollFeesDialog station={tollFees} canEdit={has('khkd') || has('doi_xe')} onClose={() => setTollFees(null)} />

      <Dialog open={!!teamChange} onOpenChange={o => { if (!o) setTeamChange(null) }}>
        <DialogContent onClose={() => setTeamChange(null)}>
          <DialogHeader>
            <DialogTitle>Đổi đội xe</DialogTitle>
            <DialogDescription>
              {teamChange ? `${s(teamChange.row.plate_number)} — đang thuộc ${nameOf.get(String(teamChange.row.team_department_id)) ?? '?'}. Thay đổi được ghi nhật ký.` : ''}
            </DialogDescription>
          </DialogHeader>
          {teamChange && (
            <div className="space-y-3">
              <div className="space-y-1"><Label>Đội mới *</Label>
                <Select value={teamChange.team} onChange={e => setTeamChange({ ...teamChange, team: e.target.value })}>
                  <option value="">— Chọn —</option>
                  {teams.filter(t => t.id !== teamChange.row.team_department_id).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                </Select></div>
              <div className="space-y-1"><Label>Lý do *</Label>
                <Input value={teamChange.reason} onChange={e => setTeamChange({ ...teamChange, reason: e.target.value })} /></div>
              {teamChangeErr && <Alert variant="destructive"><AlertDescription>{teamChangeErr}</AlertDescription></Alert>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setTeamChange(null)}>Huỷ</Button>
            <Button onClick={onChangeTeam}>Đổi đội</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TmsImportDialog
        open={importKind === 'vehicles'} onOpenChange={o => { if (!o) setImportKind(null) }}
        title="Nhập danh sách xe từ Excel"
        description="Thêm mới hoặc cập nhật theo Mã xe. Đổi đội của xe đã có phải dùng nút Đổi đội."
        onDownloadTemplate={async () => { const m = await import('@/lib/tmsImport'); m.downloadVehicleTemplate(importLookups()) }}
        parseFile={async f => {
          const m = await import('@/lib/tmsImport')
          const lk = importLookups()
          return (await m.readSheetRows(f)).map(r => m.parseVehicleRow(r.cells, r.rowNumber, lk))
        }}
        apply={rows => upsertByCode('vehicles', rows)}
        onDone={() => setVehiclesKey(k => k + 1)} />

      <TmsImportDialog
        open={importKind === 'licenses'} onOpenChange={o => { if (!o) setImportKind(null) }}
        title="Cập nhật bằng lái từ Excel"
        description="File mẫu có sẵn danh sách lái xe hiện có — điền số bằng, hạng, hạn rồi nhập lại. Không tạo lái xe mới qua file."
        onDownloadTemplate={async () => {
          const m = await import('@/lib/tmsImport')
          m.downloadDriverLicenseTemplate(drivers.map(d => ({
            code: String(d.code), full_name: String(d.full_name),
            org: nameOf.get(String(d.team_department_id ?? d.vendor_id)) ?? '',
            license_no: String(d.license_no ?? ''),
            license_class: d.license_class_id ? (nameOf.get(String(d.license_class_id)) ?? '').replace(' (cũ)', ' cũ') : '',
            issued: d.license_issued_date ? fmtDate(d.license_issued_date) : '',
            expiry: d.license_expiry_date ? fmtDate(d.license_expiry_date) : '',
            issuer: String(d.license_issuer ?? ''),
            health: d.health_check_date ? fmtDate(d.health_check_date) : '',
            health_exp: d.health_check_expiry ? fmtDate(d.health_check_expiry) : '',
          })), importLookups())
        }}
        parseFile={async f => {
          const m = await import('@/lib/tmsImport')
          const lk = importLookups()
          return (await m.readSheetRows(f)).map(r => m.parseDriverLicenseRow(r.cells, r.rowNumber, lk))
        }}
        apply={rows => updateByCode('drivers', rows)}
        onDone={() => setDriversKey(k => k + 1)} />
    </div>
  )
}
