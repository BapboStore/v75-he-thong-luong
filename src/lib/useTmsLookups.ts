/**
 * TMS GĐ3 — nạp danh mục tra cứu dùng chung cho trang Yêu cầu & lệnh và Điều xe.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  listFleetTeams, listRows, listVehicleTypes, tmsErrorText, type FleetTeam, type Row, type VehicleType,
} from '@/lib/tms'

export interface TmsLookups {
  vehicleTypes: VehicleType[]; teams: FleetTeam[]; locations: Row[]; routes: Row[]
  customers: Row[]; missions: Row[]; contracts: Row[]; vehicles: Row[]; drivers: Row[]
  nameOf: Map<string, string>
  error: string | null
  reload: () => Promise<void>
}

export function useTmsLookups(enabled: boolean): TmsLookups {
  const [vehicleTypes, setVehicleTypes] = useState<VehicleType[]>([])
  const [teams, setTeams] = useState<FleetTeam[]>([])
  const [rows, setRows] = useState<Record<string, Row[]>>({})
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const tables = ['locations', 'routes', 'customers', 'missions', 'service_contracts', 'vehicles', 'drivers'] as const
      const [vt, tm, ...data] = await Promise.all([
        listVehicleTypes(), listFleetTeams(), ...tables.map(t => listRows(t, t === 'locations' || t === 'customers' ? 'name' : 'code')),
      ])
      setVehicleTypes(vt as VehicleType[]); setTeams(tm as FleetTeam[])
      setRows(Object.fromEntries(tables.map((t, i) => [t, data[i] as Row[]])))
    } catch (e) { setError(tmsErrorText(e, 'Không tải được danh mục.')) }
  }, [])

  useEffect(() => { if (enabled) reload() }, [enabled, reload])

  const nameOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const t of vehicleTypes) m.set(t.id, t.name)
    for (const t of teams) m.set(t.id, t.name)
    for (const r of rows.locations ?? []) m.set(r.id, String(r.name))
    for (const r of rows.customers ?? []) m.set(r.id, String(r.short_name || r.name))
    for (const r of rows.missions ?? []) m.set(r.id, `${String(r.code)} — ${String(r.name)}`)
    for (const r of rows.service_contracts ?? []) m.set(r.id, `HĐ ${String(r.contract_no)}`)
    for (const r of rows.vehicles ?? []) m.set(r.id, String(r.plate_number))
    for (const r of rows.drivers ?? []) m.set(r.id, String(r.full_name))
    return m
  }, [vehicleTypes, teams, rows])

  return {
    vehicleTypes, teams, nameOf, error, reload,
    locations: rows.locations ?? [], routes: rows.routes ?? [], customers: rows.customers ?? [],
    missions: rows.missions ?? [], contracts: rows.service_contracts ?? [],
    vehicles: rows.vehicles ?? [], drivers: rows.drivers ?? [],
  }
}
