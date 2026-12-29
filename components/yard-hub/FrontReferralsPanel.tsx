'use client'

// פרונטים בהטבה: pick the referring garage, type the plate + the number printed on the form, tap בוצע / לא בוצע.
// The yard only logs. Changing, deleting, scanning the form and marking the invoice: admin, office page.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { SkeletonList } from '@/components/ui/Skeleton'
import { useLiveRefresh } from '@/lib/hooks/useLiveRefresh'
import { formNo } from '@/lib/forms/frontReferral'
import { useProfile } from '@/lib/contexts/ProfileContext'
import { parseFrontReferral, vehicleLabel, type FrontReferral, type FrontStatus, type PartnerName } from '@/lib/yard/front'
import { formatPlate } from '@/lib/yard/types'
import FrontMonthReport from './FrontMonthReport'
import FrontEditSheet from './FrontEditSheet'
import { Chips, Empty, Field, HubFrame, IconBtn, api, fmtDate, inputCls, inputStyle, type HubVariant } from './ui'

const big: React.CSSProperties = { ...inputStyle, fontSize: 20, fontWeight: 700, direction: 'ltr', textAlign: 'center' }
const STATUS: Record<FrontStatus, string> = { done: '✓ בוצע', not_done: '✗ לא בוצע' }
const pill = (s: FrontStatus): React.CSSProperties => ({
  padding: '8px 12px', fontSize: 14, whiteSpace: 'nowrap',
  background: s === 'done' ? 'var(--success-soft)' : 'var(--danger-soft)', color: s === 'done' ? 'var(--success)' : 'var(--danger)',
})
const saveBtn = 'flex-1 rounded-xl font-bold disabled:opacity-40'

export default function FrontReferralsPanel({ variant }: { variant: HubVariant }) {
  const { showToast } = useToast()
  const { confirm } = useConfirm()
  const [rows, setRows]     = useState<FrontReferral[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [plate, setPlate]   = useState('')
  const [no, setNo]         = useState('')
  const [saving, setSaving] = useState(false)
  const [view, setView]     = useState<'all' | FrontStatus | 'to_invoice'>('all')
  const [search, setSearch] = useState('')
  const [partners, setPartners]   = useState<PartnerName[]>([])
  const [partnerId, setPartnerId] = useState('')
  const [garage, setGarage]       = useState('')          // office filter, '' = all
  const active  = partners.filter(p => p.is_active)
  const partner = active.find(p => p.id === partnerId) ?? (active.length === 1 ? active[0] : null)
  const nameOf  = (id?: string | null) => partners.find(p => p.id === id)?.name
  const plateRef = useRef<HTMLInputElement>(null)
  const { profile } = useProfile()   // null on the yard terminal
  const canEdit = variant === 'office' && !!profile?.isAdmin
  const [editing, setEditing] = useState<FrontReferral | null>(null)

  // Ministry of Transport lookup while typing — shown for confirmation, never blocks saving
  const [found, setFound] = useState<{ plate: string; label: string | null } | null>(null)
  useEffect(() => {
    if (plate.length < 7) return
    let stale = false
    const id = setTimeout(() => {
      fetch(`/api/public/plate?plate=${plate}`).then(r => r.json())
        .then(v => { if (!stale) setFound({ plate, label: vehicleLabel(v) }) })
        .catch(() => { if (!stale) setFound({ plate, label: null }) })
    }, 350)
    return () => { stale = true; clearTimeout(id) }
  }, [plate])
  const lookup = plate.length < 7 ? '' : found?.plate !== plate ? 'מחפש במשרד התחבורה...'
    : found.label ? `🚗 ${found.label}` : 'הרכב לא נמצא במשרד התחבורה. אפשר לרשום בכל זאת'

  const load = useCallback(async () => {
    try {
      const [list, garages] = await Promise.all([
        api<FrontReferral[]>('/api/yard/front'), api<PartnerName[]>('/api/yard/front/partners'),
      ])
      setRows(list); setPartners(garages); setFailed(false)
    }
    catch { setFailed(true) }
  }, [])
  useEffect(() => { const id = setTimeout(load, 0); return () => clearTimeout(id) }, [load])
  useLiveRefresh(load, 60_000)

  async function save(status: FrontStatus) {
    const row = parseFrontReferral({ plate, form_no: no, status })
    if (typeof row === 'string') { showToast(row, 'error'); return }
    if (!partner) { showToast('יש לבחור מוסך מפנה', 'error'); return }
    setSaving(true)
    try {
      const saved = await api<FrontReferral>('/api/yard/front', 'POST', { ...row, partner_id: partner.id })
      setRows(r => [saved, ...(r ?? [])])
      setPlate(''); setNo(''); setPartnerId('')   // the garage is picked anew for every form
      showToast(`טופס ${formNo(saved.form_no)} נרשם: ${status === 'done' ? 'בוצע' : 'לא בוצע'}`, 'success')
      plateRef.current?.focus()
    } catch (e) { showToast((e as Error).message, 'error') }
    finally { setSaving(false) }
  }

  const replace = (saved: FrontReferral) => setRows(list => (list ?? []).map(x => x.id === saved.id ? saved : x))

  async function patch(r: FrontReferral, body: Partial<FrontReferral>) {
    try {
      replace(await api<FrontReferral>(`/api/yard/front/${r.id}`, 'PATCH', body))
    } catch (e) { showToast((e as Error).message, 'error') }
  }

  async function remove(r: FrontReferral) {
    if (!(await confirm({ msg: `למחוק את הרישום של טופס ${formNo(r.form_no)} (רכב ${formatPlate(r.plate)})?${r.scan_url ? ' הסריקה תישאר בדרייב.' : ''}`, variant: 'danger' }))) return
    try {
      await api(`/api/yard/front/${r.id}`, 'DELETE')
      setRows(list => (list ?? []).filter(x => x.id !== r.id))
    } catch (e) { showToast((e as Error).message, 'error') }
  }

  const all = (rows ?? []).filter(r => !garage || r.partner_id === garage)
  const n = (s: FrontStatus) => all.filter(r => r.status === s).length
  const toInvoice = (r: FrontReferral) => r.status === 'done' && !r.invoiced
  const q = search.replace(/\D/g, '')
  const shown = all.filter(r => (view === 'all' || (view === 'to_invoice' ? toInvoice(r) : r.status === view)) &&
    (!q || r.plate.includes(q) || formNo(r.form_no).includes(q)))
  const ready = !!partner && plate !== '' && no !== '' && !saving

  return (
    <HubFrame variant={variant} title="פרונטים בהטבה" subtitle="רישום טפסי ההפניה שהגיעו">
      <div className="bg-white border border-slate-200 rounded-2xl flex flex-col gap-3" style={{ padding: 14 }}>
        <div role="group" aria-label="מוסך מפנה" className="flex flex-col gap-1">
          <span className="text-sm font-bold text-slate-600">מוסך מפנה</span>
          <div className="flex gap-2 flex-wrap">
            {active.map(p => {
              const on = partner?.id === p.id
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => setPartnerId(p.id)} className="rounded-xl font-bold"
                  style={{ padding: '10px 16px', fontSize: 16, minHeight: 44, border: `2px solid ${on ? 'var(--primary)' : 'var(--border)'}`, background: on ? 'var(--primary)' : '#fff', color: on ? '#fff' : 'var(--text)' }}>
                  {p.name}
                </button>
              )
            })}
            {rows && !active.length && <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>אין מוסכים ברשימה. מוסיפים אותם במשרד: טפסים, הפניה לכיוון פרונט</span>}
          </div>
        </div>
        <div className="flex gap-3 flex-wrap">
          <div style={{ flex: '1 1 150px' }}>
            <Field label="מספר רכב">
              <input ref={plateRef} inputMode="numeric" autoComplete="off" maxLength={10} className={inputCls} style={big}
                value={formatPlate(plate)} onChange={e => setPlate(e.target.value.replace(/\D/g, '').slice(0, 8))} />
            </Field>
          </div>
          <div style={{ flex: '1 1 150px' }}>
            <Field label="מספר טופס (№)">
              <input inputMode="numeric" autoComplete="off" className={inputCls} style={big}
                value={no} onChange={e => setNo(e.target.value.replace(/\D/g, '').slice(0, 4))} />
            </Field>
          </div>
        </div>
        {lookup && <p role="status" style={{ fontSize: 15, fontWeight: 600, color: found?.plate === plate && found.label ? 'var(--text)' : 'var(--text-muted)' }}>{lookup}</p>}
        <div className="flex gap-3">
          <button type="button" disabled={!ready} onClick={() => save('done')} className={saveBtn}
            style={{ padding: 13, fontSize: 17, background: 'var(--success)', color: '#fff' }}>✓ בוצע</button>
          <button type="button" disabled={!ready} onClick={() => save('not_done')} className={saveBtn}
            style={{ padding: 13, fontSize: 17, background: 'var(--danger-soft)', color: 'var(--danger)' }}>✗ לא בוצע</button>
        </div>
      </div>

      {variant === 'office' && partners.length > 1 && (
        <label className="flex items-center gap-3 flex-wrap font-bold text-slate-600">
          הצגה לפי מוסך
          <select className={inputCls} style={{ ...inputStyle, width: 220 }} value={garage} onChange={e => setGarage(e.target.value)}>
            <option value="">כל המוסכים</option>
            {partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      {variant === 'office' && <FrontMonthReport rows={rows} partners={partners} partnerId={garage} />}

      <div className="flex gap-3 flex-wrap items-center">
        {/* four filters don't fit a phone: scroll sideways */}
        <div style={{ maxWidth: '100%', overflowX: 'auto' }}><div style={{ minWidth: canEdit ? 410 : 0 }}>
        <Chips value={view} onChange={setView} options={[
          { value: 'all', label: 'הכול', count: all.length },
          { value: 'done', label: 'בוצע', count: n('done') },
          { value: 'not_done', label: 'לא בוצע', count: n('not_done') },
          ...(canEdit ? [{ value: 'to_invoice' as const, label: 'בלי חשבונית', count: all.filter(toInvoice).length }] : []),
        ]} />
        </div></div>
        <input type="search" inputMode="numeric" aria-label="חיפוש לפי רכב או מספר טופס" placeholder="חיפוש רכב או מספר טופס"
          className={inputCls} style={{ ...inputStyle, flex: '1 1 180px', width: 'auto', maxWidth: 320 }} value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      {failed && !rows ? <Empty icon="⚠️" text="הרשימה לא נטענה" action={<button type="button" className="doc-back" onClick={load}>נסה שוב</button>} />
        : !rows ? <SkeletonList />
        : shown.length === 0 ? <Empty icon="🎯" text={all.length ? 'אין רישומים מתאימים' : 'עדיין לא נרשמו טפסים'} />
        : (
          <div className="bg-white border border-slate-200 rounded-2xl" style={{ overflow: 'hidden' }}>
            {shown.map((r, i) => (
              <div key={r.id} className="flex items-center gap-3 flex-wrap" style={{ padding: '10px 14px', borderTop: i ? '1px solid var(--border)' : 0 }}>
                <b dir="ltr" style={{ width: 48, fontSize: 15 }}>{formNo(r.form_no)}</b>
                <div style={{ flex: '1 1 130px', minWidth: 0 }}>
                  <div dir="ltr" style={{ fontWeight: 700, fontSize: 16, textAlign: 'right' }}>{formatPlate(r.plate)}</div>
                  {r.vehicle && <div style={{ fontSize: 13.5 }}>{r.vehicle}</div>}
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {[nameOf(r.partner_id), fmtDate(r.created_at), r.updated_by_name ?? r.created_by_name].filter(Boolean).join(' · ')}
                  </div>
                </div>
                {canEdit && (
                  <label className="flex items-center gap-1.5" style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', cursor: 'pointer', minHeight: 38 }}>
                    <input type="checkbox" checked={!!r.invoiced} onChange={e => patch(r, { invoiced: e.target.checked })} style={{ width: 17, height: 17 }} />
                    יצאה חשבונית
                  </label>
                )}
                {canEdit ? (
                  <button type="button" onClick={() => patch(r, { status: r.status === 'done' ? 'not_done' : 'done' })} title="לחיצה מחליפה בין בוצע ללא בוצע"
                    className="rounded-lg font-bold" style={pill(r.status)}>{STATUS[r.status]}</button>
                ) : <span className="rounded-lg font-bold" style={pill(r.status)}>{STATUS[r.status]}</span>}
                {canEdit && <>
                  {r.scan_url && <IconBtn title="פתיחת הסריקה" href={r.scan_url}>📄</IconBtn>}
                  <IconBtn title={r.scan_url ? 'עריכה' : 'עריכה וסריקת הטופס'} onClick={() => setEditing(r)}>{r.scan_url ? '✏️' : '📠'}</IconBtn>
                  <IconBtn title="מחיקת הרישום" tone="danger" onClick={() => remove(r)}>🗑️</IconBtn>
                </>}
              </div>
            ))}
          </div>
        )}
      {editing && profile && <FrontEditSheet row={editing} partners={partners} tenantId={profile.tenantId} onSaved={replace} onClose={() => setEditing(null)} />}
    </HubFrame>
  )
}
