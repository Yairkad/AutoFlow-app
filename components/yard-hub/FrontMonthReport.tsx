'use client'

// Monthly summary of the discounted front alignments, for one garage or all of them: how many were done, for which cars, with print.

import { useEffect, useState } from 'react'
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

/** rows: the panel's list — any change in it refetches the month. */
export default function FrontMonthReport({ rows: trigger, partners }: { rows: FrontReferral[] | null; partners: PartnerName[] }) {
  const { profile } = useProfile()
  const [partnerId, setPartnerId] = useState('')   // '' = all garages
  const [month, setMonth] = useState(() => frontMonth(new Date().toISOString()))
  const [data, setData]   = useState<{ month: string; rows: FrontReferral[] | null } | null>(null)

  useEffect(() => {
    if (!month) return
    let stale = false
    api<FrontReferral[]>(`/api/yard/front?month=${month}`)
      .then(rows => { if (!stale) setData({ month, rows }) })
      .catch(() => { if (!stale) setData({ month, rows: null }) })
    return () => { stale = true }
  }, [month, trigger])

  const cur  = data?.month === month ? data : null
  const rows = (cur?.rows ?? []).filter(r => !partnerId || r.partner_id === partnerId)
  const nameOf = (id?: string | null) => partners.find(p => p.id === id)?.name ?? ''
  const of   = (s: FrontStatus) => rows.filter(r => r.status === s)
  const done = of('done'), notDone = of('not_done')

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
      <p class="sum">בוצעו: ${done.length} · לא בוצעו: ${notDone.length}</p>
      ${table('בוצעו', done, garage)}${table('לא בוצעו', notDone, garage)}</body></html>`)
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl flex items-center gap-3 flex-wrap" style={{ padding: 14 }}>
      <label htmlFor="fr-month" className="font-bold text-slate-600">סיכום חודשי</label>
      <input id="fr-month" type="month" className={inputCls} style={{ ...inputStyle, width: 180 }} value={month} onChange={e => setMonth(e.target.value)} />
      {partners.length > 1 && <PartnerSelect partners={partners} value={partnerId} onChange={setPartnerId} empty="כל המוסכים" label="סיכום לפי מוסך" style={{ flex: '0 1 190px', width: 'auto' }} />}
      <span role="status" style={{ flex: 1, minWidth: 160, fontWeight: 600 }}>
        {!month ? 'יש לבחור חודש' : !cur ? 'טוען...' : !cur.rows ? 'הסיכום לא נטען' : `בוצעו ${done.length} · לא בוצעו ${notDone.length}`}
      </span>
      <Button variant="secondary" onClick={print} disabled={!rows.length}>הדפסה</Button>
    </div>
  )
}
