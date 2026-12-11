/** Module 10 — Tài sản › Biến động: phiếu chờ duyệt và nhật ký tăng, giảm, điều chuyển. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { AssetGate, Field, Modal } from '@/components/assets/common'
import { moveText } from '@/components/assets/AssetDetail'
import { useAuth } from '@/contexts/AuthContext'
import {
  MOVE_LABEL, MOVE_STATUS_LABEL, UNIT_LABEL, assetError, cancelMove, decideMove, dmy, dt, hasRole, inUnit, listMovements, techConfirmMove, useAssetAccess, type Movement,
} from '@/lib/assets'

type Act = 'duyet' | 'tu_choi' | 'ky_thuat'

export default function AssetMovementsPage() {
  const { profile } = useAuth()
  const uid = profile?.user.id
  const access = useAssetAccess(uid)
  const staff = !!access && (access.is_admin || access.roles.length > 0)
  const [rows, setRows] = useState<Movement[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [type, setType] = useState('')
  const [status, setStatus] = useState('cho_duyet')
  const [act, setAct] = useState<{ m: Movement; a: Act } | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { setRows(await listMovements()); setErr(null) } catch (e) { setErr(assetError(e)) } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (staff) void load() }, [staff, load])

  const bgd = hasRole(access, 'bgd'), kt = hasRole(access, 'quan_tri'), tech = !!access && inUnit(access, 'KTDV')
  const canDecide = (m: Movement) => m.requested_by !== uid && (bgd || (m.move_type === 'dieu_chuyen' && kt))
  const needTech = (m: Movement) => m.move_type === 'ghi_giam' && m.needs_tech && !m.tech_at && (m.reduce_kind === 'thanh_ly' || m.reduce_kind === 'khac')
  const shown = useMemo(() => rows.filter(m => (!type || m.move_type === type) && (!status || m.status === status)), [rows, type, status])

  const submit = async () => {
    if (!act) return
    setBusy(true); setErr(null)
    try {
      if (act.a === 'ky_thuat') await techConfirmMove(act.m.id, note)
      else await decideMove(act.m.id, act.a === 'duyet', note)
      setAct(null); await load()
    } catch (e) { setErr(assetError(e)) } finally { setBusy(false) }
  }
  const cancel = async (m: Movement) => {
    if (!window.confirm(`Huỷ phiếu ${m.code}?`)) return
    try { await cancelMove(m.id); await load() } catch (e) { setErr(assetError(e)) }
  }
  const open = (m: Movement, a: Act) => { setNote(''); setErr(null); setAct({ m, a }) }

  return (
    <AssetGate access={access}>
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold">Biến động tài sản</h1>
          <p className="text-sm text-muted-foreground">Lập phiếu từ hồ sơ từng tài sản. Ghi giảm và đổi nguyên giá do Ban Giám đốc duyệt; điều chuyển do Ban Giám đốc hoặc TCHC-KT duyệt. Người lập không tự duyệt.</p>
        </div>
        {err && !act && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        <div className="flex flex-wrap gap-2">
          <Select className="w-48" aria-label="Trạng thái" value={status} onChange={e => setStatus(e.target.value)}><option value="">Tất cả trạng thái</option>{Object.entries(MOVE_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <Select className="w-52" aria-label="Loại biến động" value={type} onChange={e => setType(e.target.value)}><option value="">Tất cả loại</option>{Object.entries(MOVE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        </div>
        {loading ? <p className="text-sm text-muted-foreground">Đang tải…</p> : shown.length === 0 ? <p className="rounded-lg border p-6 text-center text-sm text-muted-foreground">{status === 'cho_duyet' ? 'Không có phiếu nào chờ duyệt.' : 'Không có phiếu khớp bộ lọc.'}</p> : (
          <ul className="space-y-2">{shown.map(m => (
            <li key={m.id} className="rounded-lg border bg-card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <b>{MOVE_LABEL[m.move_type]}</b>
                <Link to={`/tai-san/list?ma=${m.asset_code}`} className="font-medium text-primary hover:underline">{m.asset_code} {m.asset_name}</Link>
                <span className="text-sm text-muted-foreground">{UNIT_LABEL[m.unit_code]}</span>
                <Badge variant={m.status === 'da_duyet' ? 'success' : m.status === 'cho_duyet' ? 'warning' : m.status === 'tu_choi' ? 'destructive' : 'outline'}>{MOVE_STATUS_LABEL[m.status]}</Badge>
              </div>
              <div className="mt-1 text-sm">{moveText(m)}</div>
              <div className="mt-1 text-xs text-muted-foreground">
                {m.code}, hiệu lực {dmy(m.effective_date)}. {m.requested_name} lập {dt(m.requested_at)}.
                {m.tech_at && ` KT-DV xác nhận: ${m.tech_note} (${m.tech_name}, ${dt(m.tech_at)}).`}
                {m.decided_at && m.decided_name && m.move_type !== 'ban_giao' && ` ${m.decided_name} xử lý ${dt(m.decided_at)}${m.decide_note ? `: ${m.decide_note}` : ''}.`}
              </div>
              {m.status === 'cho_duyet' && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {needTech(m) && (tech ? <Button size="sm" variant="secondary" onClick={() => open(m, 'ky_thuat')}>Xác nhận kỹ thuật</Button> : <span className="text-sm text-amber-700 dark:text-amber-400">Chờ KT-DV xác nhận kỹ thuật</span>)}
                  {canDecide(m) && <><Button size="sm" disabled={needTech(m)} onClick={() => open(m, 'duyet')}>Duyệt</Button><Button size="sm" variant="outline" onClick={() => open(m, 'tu_choi')}>Từ chối</Button></>}
                  {(m.requested_by === uid || kt) && <Button size="sm" variant="ghost" onClick={() => void cancel(m)}>Huỷ phiếu</Button>}
                </div>)}
            </li>))}</ul>)}
      </div>
      {act && (
        <Modal width="max-w-lg" title={act.a === 'duyet' ? `Duyệt: ${MOVE_LABEL[act.m.move_type]}` : act.a === 'tu_choi' ? 'Từ chối phiếu' : 'Xác nhận tình trạng kỹ thuật'} desc={`${act.m.asset_code} ${act.m.asset_name}`} onClose={() => setAct(null)}
          footer={<><Button variant="outline" onClick={() => setAct(null)}>Đóng</Button><Button variant={act.a === 'tu_choi' ? 'destructive' : 'default'} disabled={busy} onClick={() => void submit()}>{act.a === 'duyet' ? 'Duyệt phiếu' : act.a === 'tu_choi' ? 'Từ chối' : 'Xác nhận'}</Button></>}>
          <div className="space-y-3">
            {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
            <p className="text-sm">{moveText(act.m)}</p>
            <Field label={act.a === 'duyet' ? 'Ghi chú' : act.a === 'tu_choi' ? 'Lý do từ chối' : 'Kết luận kỹ thuật'} required={act.a !== 'duyet'}><Textarea rows={3} value={note} onChange={e => setNote(e.target.value)} /></Field>
          </div>
        </Modal>)}
    </AssetGate>
  )
}
