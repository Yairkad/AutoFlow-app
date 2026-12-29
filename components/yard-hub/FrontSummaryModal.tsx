'use client'

// Monthly summary of the discounted front alignments, in a window: totals per garage, every form,
// who was invoiced (admin can tick it here), filters and print. Prints what the filters show.

import { useEffect, useState } from 'react'
import Modal from '@/components/ui/Modal'
import { useToast } from '@/components/ui/Toast'
import Button from '@/components/ui/Button'
import { letterheadHtml } from '@/components/documents/FreeDocEditor'
import { useProfile } from '@/lib/contexts/ProfileContext'
import { formNo } from '@/lib/forms/frontReferral'
import { printHtml } from '@/lib/print/printHtml'
import { frontMonth, type FrontReferral, type FrontStatus, type PartnerName } from '@/lib/yard/front'
import { formatPlate } from '@/lib/yard/types'
import PartnerSelect from './PartnerSelect'
import { api, fmtDate, inputCls, inputStyle } from './ui'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const table = (title: string, rows: FrontReferral[], garage: ((r: FrontReferral) => string) | null) => !rows.length ? '' : `
  <h2>${title} (${rows.length})</h2>
  <table><thead><tr><th></th><th>מס׳ טופס</th><th>מס׳ רכב</th><th>רכב</th>${garage ? '<th>מוסך מפנה</th>' : ''}<th>תאריך</th><th>חשבונית</th></tr></thead><tbody>
  ${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${formNo(r.form_no)}</td><td><bdi dir="ltr">${formatPlate(r.plate)}</bdi></td><td>${esc(r.vehicle ?? '')}</td>${garage ? `<td>${esc(garage(r))}</td>` : ''}<td>${fmtDate(r.updated_at)}</td><td>${r.invoiced ? '✓' : ''}</td></tr>`).join('')}
  </tbody></table>`

type View = 'all' | FrontStatus | 'invoiced' | 'to_invoice'
const VIEWS: { value: View; label: string }[] = [
  { value: 'all', label: 'הכול' }, { value: 'done', label: 'בוצע' }, { value: 'not_done', label: 'לא בוצע' },
  { value: 'invoiced', label: 'יצאה חשבונית' }, { value: 'to_invoice', label: 'בלי חשבונית' },
]
const fits = (r: FrontReferral, v: View) =>
  v === 'all' ? true : v === 'invoiced' ? !!r.invoiced : v === 'to_invoice' ? r.status === 'done' && !r.invoiced : r.status === v

const th: React.CSSProperties = { padding: '8px 10px', textAlign: 'right', fontSize: 13, color: 'var(--text-muted)', whiteSpace: 'nowrap' }
const td: React.CSSProperties = { padding: '9px 10px', borderTop: '1px solid var(--border)' }
const card: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 10, overflowX: 'auto' }
const tbl: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 14 }

/** garage: the one to start with ('' = all). onChanged: an invoice was ticked here. */
export default function FrontSummaryModal({ garage: initial = '', onChanged, onClose }: { garage?: string; onChanged?: () => void; onClose: () => void }) {
  const { profile } = useProfile()
  const { showToast } = useToast()
  const canEdit = !!profile?.isAdmin
  const [partners, setPartners]   = useState<PartnerName[]>([])
  const [partnerId, setPartnerId] = useState(initial)
  const [view, setView]   = useState<View>('all')
  const [month, setMonth] = useState(() => frontMonth(new Date().toISOString()))
  const [data, setData]   = useState<{ month: string; rows: FrontReferral[] | null } | null>(null)

  useEffect(() => {
    if (!month) return
    let stale = false
    Promise.all([api<FrontReferral[]>(`/api/yard/front?month=${month}`), api<PartnerName[]>('/api/yard/front/partners')])
      .then(([rows, names]) => { if (!stale) { setPartners(names); setData({ month, rows }) } })
      .catch(() => { if (!stale) setData({ month, rows: null }) })
    return () => { stale = true }
  }, [month])

  const cur    = data?.month === month ? data : null
  const all    = cur?.rows ?? []
  const nameOf = (id?: string | null) => partners.find(p => p.id === id)?.name ?? 'ללא מוסך'
  const rows   = all.filter(r => (!partnerId || r.partner_id === partnerId) && fits(r, view))
  const done   = rows.filter(r => r.status === 'done'), notDone = rows.filter(r => r.status === 'not_done')
  const filterText = view === 'all' ? '' : VIEWS.find(v => v.value === view)!.label

  // Whole month, whatever the filters: who still has to be invoiced
  const garages = [...new Set(all.map(r => r.partner_id ?? ''))].map(id => {
    const of = all.filter(r => (r.partner_id ?? '') === id), n = (v: View) => of.filter(r => fits(r, v)).length
    return { id, name: nameOf(id), done: n('done'), notDone: n('not_done'), invoiced: n('invoiced'), open: n('to_invoice') }
  }).sort((x, y) => y.done - x.done)

  async function setInvoiced(r: FrontReferral, invoiced: boolean) {
    try {
      const saved = await api<FrontReferral>(`/api/yard/front/${r.id}`, 'PATCH', { invoiced })
      setData(d => d && { ...d, rows: d.rows?.map(x => x.id === saved.id ? saved : x) ?? null })
      onChanged?.()
    } catch (e) { showToast((e as Error).message, 'error') }
  }

  function print() {
    const t = (profile?.tenant ?? {}) as Record<string, string | null | undefined>
    const head = letterheadHtml({
      name: t.name ?? '', sub: t.sub_title ?? '', phone: t.phone ?? '', address: t.address ?? '',
      logo: t.logo_base64 ?? '', license: t.license_number ?? '',
    })
    const [y, m] = month.split('-')
    const garage = partnerId ? null : (r: FrontReferral) => nameOf(r.partner_id)
    const who = partnerId ? ` – ${esc(nameOf(partnerId))}` : ''
    printHtml(`<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>סיכום פרונטים בהטבה${who} ${m}/${y}</title><style>
      @import url('https://fonts.googleapis.com/css2?family=Heebo:wght@400;600;700;900&display=swap');
      *{box-sizing:border-box;margin:0;padding:0}@page{size:A4 portrait;margin:14mm}
      body{font-family:Heebo,Arial,sans-serif;font-size:11pt;color:#000}
      h1{font-size:17pt;margin:6mm 0 2mm}.sum{font-size:12pt;font-weight:600}
      h2{font-size:12.5pt;margin:6mm 0 2mm;break-after:avoid}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:1.6mm 2.5mm;text-align:right}
      th{background:#eee}th:first-child,td:first-child{width:12mm;text-align:center}tr{break-inside:avoid}
      /* the letterhead is absolute (made for the free-document page) — put it in the flow here */
      .lh>div{position:static!important;zoom:1.3}</style></head><body><div class="lh">${head}</div>
      <h1>סיכום פרונטים בהטבה${who} – ${m}/${y}</h1>
      <p class="sum">${filterText ? `${filterText} · ` : ''}בוצעו: ${done.length} · לא בוצעו: ${notDone.length} · יצאה חשבונית: ${done.filter(r => r.invoiced).length}</p>
      ${table('בוצעו', done, garage)}${table('לא בוצעו', notDone, garage)}</body></html>`)
  }

  return (
    <Modal open guard={false} onClose={onClose} title="סיכום חודשי: פרונטים בהטבה" maxWidth={860}
      footer={<>
        <Button variant="secondary" onClick={onClose}>סגירה</Button>
        <Button onClick={print} disabled={!rows.length}>הדפסה</Button>
      </>}>
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'minmax(0, 1fr)' }}>
        <div className="flex gap-3 flex-wrap">
          <input id="fr-month" aria-label="חודש" type="month" className={inputCls} style={{ ...inputStyle, flex: '1 1 160px', width: 'auto', minWidth: 0 }} value={month} onChange={e => setMonth(e.target.value)} />
          <PartnerSelect partners={partners} value={partnerId} onChange={setPartnerId} empty="כל המוסכים" label="סינון לפי מוסך" style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }} />
          <PartnerSelect partners={VIEWS.slice(1).map(v => ({ id: v.value, name: v.label, is_active: true }))} value={view === 'all' ? '' : view} onChange={v => setView((v || 'all') as View)}
            empty="כל המצבים" label="סינון לפי מצב" style={{ flex: '1 1 160px', width: 'auto', minWidth: 0 }} />
        </div>

        {!month || !cur || !cur.rows || !all.length ? (
          <p role="status" style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-muted)' }}>
            {!month ? 'יש לבחור חודש' : !cur ? 'טוען...' : !cur.rows ? 'הסיכום לא נטען. סגרו ונסו שוב' : 'אין רישומים בחודש הזה'}
          </p>
        ) : <>
          <div style={card}>
            <table style={tbl} aria-label="סיכום לפי מוסך">
              <thead style={{ background: 'var(--bg-soft)' }}><tr>
                {['מוסך מפנה', 'בוצעו', 'לא בוצעו', 'יצאה חשבונית', 'בלי חשבונית'].map(h => <th key={h} style={th}>{h}</th>)}
              </tr></thead>
              <tbody>
                {garages.filter(g => !partnerId || g.id === partnerId).map(g => (
                  <tr key={g.id}>
                    <td style={{ ...td, fontWeight: 700 }}>{g.name}</td><td style={td}>{g.done}</td><td style={td}>{g.notDone}</td><td style={td}>{g.invoiced}</td>
                    <td style={{ ...td, fontWeight: 700, color: g.open ? 'var(--danger)' : 'var(--success)' }}>{g.open || '✓'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={card}>
            <table style={tbl} aria-label="פירוט הטפסים">
              <thead style={{ background: 'var(--bg-soft)' }}><tr>
                {['טופס', 'רכב', 'מוסך מפנה', 'תאריך', 'מצב', 'חשבונית'].map(h => <th key={h} style={th}>{h}</th>)}
              </tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td style={{ ...td, fontWeight: 700 }}>{formNo(r.form_no)}</td>
                    <td style={td}><bdi dir="ltr" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{formatPlate(r.plate)}</bdi>{r.vehicle && <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{r.vehicle}</div>}</td>
                    <td style={td}>{nameOf(r.partner_id)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDate(r.updated_at)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 600, color: r.status === 'done' ? 'var(--success)' : 'var(--danger)' }}>{r.status === 'done' ? '✓ בוצע' : '✗ לא בוצע'}</td>
                    <td style={td}>{canEdit
                      ? <input type="checkbox" aria-label={`יצאה חשבונית, טופס ${formNo(r.form_no)}`} checked={!!r.invoiced} onChange={e => setInvoiced(r, e.target.checked)} style={{ width: 18, height: 18 }} />
                      : r.invoiced ? '✓' : ''}</td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan={6} style={{ ...td, textAlign: 'center', color: 'var(--text-muted)' }}>אין רישומים מתאימים לסינון</td></tr>}
              </tbody>
            </table>
          </div>
        </>}
      </div>
    </Modal>
  )
}
