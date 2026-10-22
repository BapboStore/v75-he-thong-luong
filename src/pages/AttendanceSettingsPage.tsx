/**
 * /attendance/settings — Điểm danh & ngày lễ (v0.35, migration 030). Quản trị lương/hệ thống.
 *  1. Địa điểm điểm danh hợp lệ (các trụ sở + bán kính) — có nút lấy vị trí hiện tại.
 *  2. Ngày lễ Tết (Tết Nguyên đán, Giỗ Tổ, nghỉ bù… khai báo theo năm).
 * Điểm danh chỉ qua app theo tài khoản đăng nhập (v0.36 — bỏ Google Form/Excel);
 * lượt hợp lệ tự ghi "X" vào chấm công ngày (trigger migration 031).
 * v0.37 (migration 033): mỗi trụ sở khai IP công cộng mạng cơ quan — máy tính
 * chỉ điểm danh được từ các IP này; điện thoại ở mạng cơ quan cũng hợp lệ không cần GPS.
 */
import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, Crosshair, Loader2, MapPin, Network, Plus, Save, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  deleteAttendanceSite, deleteHoliday, getAttendanceSyncConfig, getMyPublicIp, listAttendanceSites, listHolidays, saveAttendanceSite, saveHoliday, updateAttendanceSyncConfig,
} from '@/lib/api'
import type { AttendanceHoliday, AttendanceSite } from '@/lib/types'

const errMsg = (e: unknown, f: string) => (e instanceof Error ? e.message : (e as { message?: string })?.message ?? f)

export default function AttendanceSettingsPage() {
  const [sites, setSites] = useState<AttendanceSite[]>([])
  const [strict, setStrict] = useState(false)
  const [holidays, setHolidays] = useState<AttendanceHoliday[]>([])
  const [year, setYear] = useState(new Date().getFullYear())
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [newSite, setNewSite] = useState({ name: '', lat: '', lng: '', radius_m: '100' })
  const [newHol, setNewHol] = useState({ ngay: '', ten: '' })

  const load = useCallback(async () => {
    setError(null)
    try {
      const [s, h, cfg] = await Promise.all([
        listAttendanceSites(), listHolidays(`${year}-01-01`, `${year}-12-31`), getAttendanceSyncConfig(),
      ])
      setSites(s); setHolidays(h); setStrict(!!cfg?.strict_checkin)
    } catch (err) {
      setError(errMsg(err, 'Không tải được cấu hình.'))
    }
  }, [year])

  useEffect(() => { load() }, [load])

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key); setError(null); setInfo(null)
    try {
      const msg = await fn()
      if (msg) setInfo(msg)
      await load()
    } catch (e) {
      setError(errMsg(e, 'Thao tác thất bại.'))
    } finally {
      setBusy(null)
    }
  }

  const useMyLocation = () => {
    if (!navigator.geolocation) { setError('Thiết bị không hỗ trợ định vị.'); return }
    setBusy('gps')
    navigator.geolocation.getCurrentPosition(
      p => {
        setNewSite(s => ({ ...s, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) }))
        setInfo(`Đã lấy vị trí hiện tại (sai số ±${Math.round(p.coords.accuracy)} m).`)
        setBusy(null)
      },
      () => { setError('Không lấy được vị trí — kiểm tra quyền Vị trí của trình duyệt.'); setBusy(null) },
      { enableHighAccuracy: true, timeout: 20_000 },
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><MapPin className="h-6 w-6 text-primary" /> Điểm danh & ngày lễ</h1>
        <p className="text-sm text-muted-foreground">Cấu hình địa điểm điểm danh GPS và lịch nghỉ lễ. Nhân viên điểm danh bằng tài khoản của mình; lượt hợp lệ tự ghi công "X" vào Chấm công theo ngày.</p>
      </div>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {info && <Alert variant="success"><AlertDescription>{info}</AlertDescription></Alert>}

      {/* 1. Địa điểm */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base flex items-center gap-2"><MapPin className="h-4 w-4" /> Địa điểm điểm danh hợp lệ</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Điểm danh hợp lệ khi đang dùng <strong>mạng cơ quan</strong> (IP khai dưới mỗi trụ sở) hoặc khi GPS cách trụ sở GẦN NHẤT ≤ bán kính.
            Lấy đúng toạ độ: đứng tại trụ sở, bấm "Vị trí hiện tại". Lấy IP: ngồi máy dùng mạng của trụ sở đó, bấm "Thêm IP mạng đang dùng" rồi Lưu.
          </p>
          <label className="flex items-start gap-2 rounded-md border bg-muted/40 p-2 text-sm">
            <input type="checkbox" className="mt-1" checked={strict} disabled={busy === 'strict'}
              onChange={e => {
                const on = e.target.checked
                run('strict', async () => {
                  await updateAttendanceSyncConfig({ strict_checkin: on })
                  return on ? 'Đã BẬT kiểm soát chặt.' : 'Đã TẮT kiểm soát chặt.'
                })
              }} />
            <span>
              <strong>Kiểm soát chặt</strong> — máy tính chỉ điểm danh được qua mạng cơ quan; điện thoại bị từ chối nếu sai số GPS &gt; 150 m.
              <span className="block text-xs text-muted-foreground">
                Tắt: máy tính và điện thoại đều điểm danh bằng GPS như trước. Mã thiết bị và cờ cảnh báo (cùng máy / máy mới) vẫn ghi ở cả hai chế độ.
              </span>
            </span>
          </label>
          {sites.map(s => (
            <SiteRow key={s.id} site={s} busy={busy === s.id}
              onSave={v => run(s.id, async () => { await saveAttendanceSite(v); return `Đã lưu "${v.name}".` })}
              onDelete={() => { if (confirm(`Xoá địa điểm "${s.name}"?`)) run(s.id, async () => { await deleteAttendanceSite(s.id); return 'Đã xoá địa điểm.' }) }}
            />
          ))}
          <div className="grid grid-cols-2 gap-2 rounded-md border border-dashed p-3 sm:grid-cols-6">
            <Input className="col-span-2" placeholder="Tên (VD Trụ sở 2)" value={newSite.name} onChange={e => setNewSite({ ...newSite, name: e.target.value })} />
            <Input placeholder="Vĩ độ" value={newSite.lat} onChange={e => setNewSite({ ...newSite, lat: e.target.value })} />
            <Input placeholder="Kinh độ" value={newSite.lng} onChange={e => setNewSite({ ...newSite, lng: e.target.value })} />
            <Input placeholder="Bán kính (m)" type="number" value={newSite.radius_m} onChange={e => setNewSite({ ...newSite, radius_m: e.target.value })} />
            <div className="flex gap-1">
              <Button type="button" variant="outline" size="icon" title="Vị trí hiện tại" onClick={useMyLocation} disabled={busy === 'gps'}>
                {busy === 'gps' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Crosshair className="h-4 w-4" />}
              </Button>
              <Button type="button" size="icon" title="Thêm địa điểm" disabled={!!busy}
                onClick={() => run('newsite', async () => {
                  const lat = Number(newSite.lat.replace(',', '.')), lng = Number(newSite.lng.replace(',', '.'))
                  if (!newSite.name.trim() || !Number.isFinite(lat) || !Number.isFinite(lng) || !newSite.lat || !newSite.lng) throw new Error('Nhập tên, vĩ độ, kinh độ hợp lệ.')
                  await saveAttendanceSite({ name: newSite.name.trim(), lat, lng, radius_m: Number(newSite.radius_m) || 100 })
                  setNewSite({ name: '', lat: '', lng: '', radius_m: '100' })
                  return 'Đã thêm địa điểm.'
                })}>
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Ngày lễ */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <CalendarDays className="h-4 w-4" /> Ngày lễ Tết năm
            <Input type="number" value={year} onChange={e => setYear(Number(e.target.value) || year)} className="h-8 w-24" />
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-xs text-muted-foreground">Hệ thống chỉ có sẵn các ngày lễ dương lịch cố định. Thêm Tết Nguyên đán, Giỗ Tổ Hùng Vương, ngày nghỉ bù… theo thông báo hằng năm.</p>
          <div className="flex flex-wrap gap-2">
            {holidays.map(h => (
              <Badge key={h.ngay} variant="outline" className="gap-1.5 py-1">
                {new Date(h.ngay + 'T00:00:00').toLocaleDateString('vi-VN')} — {h.ten}
                <button type="button" aria-label="Xoá" className="text-muted-foreground hover:text-destructive"
                  onClick={() => run('hol', async () => { await deleteHoliday(h.ngay); return 'Đã xoá ngày lễ.' })}>
                  <Trash2 className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            {holidays.length === 0 && <span className="text-sm text-muted-foreground">Chưa có ngày lễ nào trong năm {year}.</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Input type="date" value={newHol.ngay} onChange={e => setNewHol({ ...newHol, ngay: e.target.value })} className="w-44" />
            <Input placeholder="Tên ngày lễ" value={newHol.ten} onChange={e => setNewHol({ ...newHol, ten: e.target.value })} className="w-64" />
            <Button size="sm" variant="outline" disabled={!!busy}
              onClick={() => run('hol', async () => {
                if (!newHol.ngay || !newHol.ten.trim()) throw new Error('Nhập ngày và tên ngày lễ.')
                await saveHoliday({ ngay: newHol.ngay, ten: newHol.ten.trim() })
                setNewHol({ ngay: '', ten: '' })
                return 'Đã thêm ngày lễ.'
              })}>
              <Plus className="mr-1.5 h-4 w-4" /> Thêm ngày lễ
            </Button>
          </div>
        </CardContent>
      </Card>

    </div>
  )
}

/** IPv6 mỗi máy một địa chỉ (tự đổi) — khai cả dải /64 của mạng cơ quan. */
function ipv6Prefix64(ip: string): string {
  const [head, tail = ''] = ip.split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const full = ip.includes('::') ? [...h, ...Array(8 - h.length - t.length).fill('0'), ...t] : h
  return `${full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

function SiteRow({ site, busy, onSave, onDelete }: {
  site: AttendanceSite
  busy: boolean
  onSave: (s: AttendanceSite) => void
  onDelete: () => void
}) {
  const [v, setV] = useState({ ...site })
  const [ipText, setIpText] = useState((site.allowed_ips ?? []).join(', '))
  const [ipBusy, setIpBusy] = useState(false)
  const [ipErr, setIpErr] = useState<string | null>(null)
  const ips = ipText.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean)
  const badIp = ips.find(x => !/^(\d{1,3}\.){3}\d{1,3}(\/\d{1,2})?$|^[0-9a-f:]+(\/\d{1,3})?$/i.test(x))

  const addCurrentIp = async () => {
    setIpBusy(true); setIpErr(null)
    try {
      const ip = await getMyPublicIp()
      if (!ip) throw new Error('Máy chủ không xác định được IP của bạn.')
      const entry = ip.includes(':') ? ipv6Prefix64(ip) : ip
      if (!ips.includes(entry)) setIpText([...ips, entry].join(', '))
    } catch (e) {
      setIpErr(errMsg(e, 'Không lấy được IP.'))
    } finally {
      setIpBusy(false)
    }
  }

  return (
    <div className="space-y-2 rounded-md border p-2">
    <div className="grid grid-cols-2 items-center gap-2 sm:grid-cols-7">
      <Input className="col-span-2" value={v.name} onChange={e => setV({ ...v, name: e.target.value })} />
      <Input value={v.lat} onChange={e => setV({ ...v, lat: Number(e.target.value) })} type="number" step="0.000001" aria-label="Vĩ độ" />
      <Input value={v.lng} onChange={e => setV({ ...v, lng: Number(e.target.value) })} type="number" step="0.000001" aria-label="Kinh độ" />
      <Input value={v.radius_m} onChange={e => setV({ ...v, radius_m: Number(e.target.value) })} type="number" aria-label="Bán kính (m)" />
      <label className="flex items-center gap-1.5 text-xs">
        <input type="checkbox" checked={v.is_active} onChange={e => setV({ ...v, is_active: e.target.checked })} /> Đang dùng
      </label>
      <div className="flex gap-1">
        <a className="inline-flex h-9 items-center px-1 text-xs text-primary hover:underline" target="_blank" rel="noreferrer"
          href={`https://www.google.com/maps?q=${v.lat},${v.lng}`}>Bản đồ</a>
        <Button size="icon" variant="outline" className="h-9 w-9" onClick={() => onSave({ ...v, allowed_ips: ips })} disabled={busy || !!badIp} title="Lưu">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
        </Button>
        <Button size="icon" variant="outline" className="h-9 w-9" onClick={onDelete} disabled={busy} title="Xoá">
          <Trash2 className="h-4 w-4 text-destructive" />
        </Button>
      </div>
    </div>
      <div className="flex flex-wrap items-center gap-2">
        <Network className="h-4 w-4 text-muted-foreground" />
        <Input className="min-w-[220px] flex-1" value={ipText} onChange={e => setIpText(e.target.value)}
          placeholder="IP/dải mạng cơ quan, cách nhau dấu phẩy (VD 113.190.12.34, 2402:800:1:2::/64)" aria-label="IP mạng cơ quan" />
        <Button type="button" size="sm" variant="outline" onClick={addCurrentIp} disabled={ipBusy}>
          {ipBusy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />} Thêm IP mạng đang dùng
        </Button>
      </div>
      {badIp && <p className="text-xs text-destructive">IP không hợp lệ: {badIp}</p>}
      {ipErr && <p className="text-xs text-destructive">{ipErr}</p>}
      {ips.length === 0 && <p className="text-xs text-amber-600">Chưa khai IP — khi bật kiểm soát chặt, máy tính sẽ KHÔNG điểm danh được tại trụ sở này.</p>}
    </div>
  )
}
