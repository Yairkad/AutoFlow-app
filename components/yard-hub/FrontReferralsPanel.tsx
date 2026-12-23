'use client'

// פרונט לבן גל: type the plate + the number printed on the form, tap בוצע / לא בוצע.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { SkeletonList } from '@/components/ui/Skeleton'
import { useLiveRefresh } from '@/lib/hooks/useLiveRefresh'
import { formNo } from '@/lib/forms/frontReferral'
import { parseFrontReferral, type FrontReferral, type FrontStatus } from '@/lib/yard/front'
import { formatPlate } from '@/lib/yard/types'
import FrontMonthReport from './FrontMonthReport'
import { Chips, Empty, Field, HubFrame, IconBtn, api, fmtDate, inputCls, inputStyle, type HubVariant } from './ui'

const big: React.CSSProperties = { ...inputStyle, fontSize: 20, fontWeight: 700, direction: 'ltr', textAlign: 'center' }
const saveBtn = 'flex-1 rounded-xl font-bold disabled:opacity-40'

export default function FrontReferralsPanel({ variant }: { variant: HubVariant }) {
  const { showToast } = useToast()
  const { confirm } = useConfirm()
  const [rows, setRows]     = useState<FrontReferral[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [plate, setPlate]   = useState('')
  const [no, setNo]         = useState('')
  const [saving, setSaving] = useState(false)
  const [view, setView]     = useState<'all' | FrontStatus>('all')
  const [search, setSearch] = useState('')
  const plateRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try { setRows(await api<FrontReferral[]>('/api/yard/front')); setFailed(false) }
    catch { setFailed(true) }
  }, [])
  useEffect(() => { const id = setTimeout(load, 0); return () => clearTimeout(id) }, [load])
  useLiveRefresh(load, 60_000)

  async function save(status: FrontStatus) {
    const row = parseFrontReferral({ plate, form_no: no, status })
    if (typeof row === 'string') { showToast(row, 'error'); return }
    setSaving(true)
    try {
      const saved = await api<FrontReferral>('/api/yard/front', 'POST', row)
      setRows(r => [saved, ...(r ?? [])])
      setPlate(''); setNo('')
      showToast(`טופס ${formNo(saved.form_no)} נרשם: ${status === 'done' ? 'בוצע' : 'לא בוצע'}`, 'success')
      plateRef.current?.focus()
    } catch (e) { showToast((e as Error).message, 'error') }
    finally { setSaving(false) }
  }

  async function toggle(r: FrontReferral) {
    try {
      const saved = await api<FrontReferral>(`/api/yard/front/${r.id}`, 'PATCH', { status: r.status === 'done' ? 'not_done' : 'done' })
      setRows(list => (list ?? []).map(x => x.id === r.id ? saved : x))
    } catch (e) { showToast((e as Error).message, 'error') }
  }

  async function remove(r: FrontReferral) {
    if (!(await confirm({ msg: `למחוק את הרישום של טופס ${formNo(r.form_no)} (רכב ${formatPlate(r.plate)})?`, variant: 'danger' }))) return
    try {
      await api(`/api/yard/front/${r.id}`, 'DELETE')
      setRows(list => (list ?? []).filter(x => x.id !== r.id))
    } catch (e) { showToast((e as Error).message, 'error') }
  }

  const all = rows ?? []
  const n = (s: FrontStatus) => all.filter(r => r.status === s).length
  const q = search.replace(/\D/g, '')
  const shown = all.filter(r => (view === 'all' || r.status === view) &&
    (!q || r.plate.includes(q) || formNo(r.form_no).includes(q)))
  const ready = plate !== '' && no !== '' && !saving

  return (
    <HubFrame variant={variant} title="פרונט לבן גל" subtitle="רישום טפסי ההפניה שהגיעו">
      <div className="bg-white border border-slate-200 rounded-2xl flex flex-col gap-3" style={{ padding: 14 }}>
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
        <div className="flex gap-3">
          <button type="button" disabled={!ready} onClick={() => save('done')} className={saveBtn}
            style={{ padding: 13, fontSize: 17, background: 'var(--success)', color: '#fff' }}>✓ בוצע</button>
          <button type="button" disabled={!ready} onClick={() => save('not_done')} className={saveBtn}
            style={{ padding: 13, fontSize: 17, background: 'var(--danger-soft)', color: 'var(--danger)' }}>✗ לא בוצע</button>
        </div>
      </div>

      {variant === 'office' && <FrontMonthReport rows={rows} />}

      <div className="flex gap-3 flex-wrap items-center">
        <Chips value={view} onChange={setView} options={[
          { value: 'all', label: 'הכול', count: all.length },
          { value: 'done', label: 'בוצע', count: n('done') },
          { value: 'not_done', label: 'לא בוצע', count: n('not_done') },
        ]} />
        <input type="search" inputMode="numeric" aria-label="חיפוש לפי רכב או מספר טופס" placeholder="חיפוש רכב או מספר טופס"
          className={inputCls} style={{ ...inputStyle, flex: '1 1 180px', width: 'auto', maxWidth: 320 }} value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      {failed && !rows ? <Empty icon="⚠️" text="הרשימה לא נטענה" action={<button type="button" className="doc-back" onClick={load}>נסה שוב</button>} />
        : !rows ? <SkeletonList />
        : shown.length === 0 ? <Empty icon="🎯" text={all.length ? 'אין רישומים מתאימים' : 'עדיין לא נרשמו טפסים'} />
        : (
          <div className="bg-white border border-slate-200 rounded-2xl" style={{ overflow: 'hidden' }}>
            {shown.map((r, i) => (
              <div key={r.id} className="flex items-center gap-3" style={{ padding: '10px 14px', borderTop: i ? '1px solid var(--border)' : 0 }}>
                <b dir="ltr" style={{ width: 48, fontSize: 15 }}>{formNo(r.form_no)}</b>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div dir="ltr" style={{ fontWeight: 700, fontSize: 16, textAlign: 'right' }}>{formatPlate(r.plate)}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    {[fmtDate(r.created_at), r.updated_by_name ?? r.created_by_name].filter(Boolean).join(' · ')}
                  </div>
                </div>
                <button type="button" onClick={() => toggle(r)} title="לחיצה מחליפה בין בוצע ללא בוצע" className="rounded-lg font-bold"
                  style={{ padding: '8px 12px', fontSize: 14, whiteSpace: 'nowrap', background: r.status === 'done' ? 'var(--success-soft)' : 'var(--danger-soft)', color: r.status === 'done' ? 'var(--success)' : 'var(--danger)' }}>
                  {r.status === 'done' ? '✓ בוצע' : '✗ לא בוצע'}
                </button>
                <IconBtn title="מחיקת הרישום" tone="danger" onClick={() => remove(r)}>🗑️</IconBtn>
              </div>
            ))}
          </div>
        )}
    </HubFrame>
  )
}
