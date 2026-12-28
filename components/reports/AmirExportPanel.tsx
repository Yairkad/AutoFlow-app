'use client'

import { useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/contexts/ProfileContext'
import Button from '@/components/ui/Button'
import { buildAmirFiles } from '@/lib/reports/amirExport'
import { DEFAULT_SPREAD, type SpreadOptions } from '@/lib/reports/supplierSpread'
import { saveFiles, canPickFolder, pickFolder } from '@/lib/utils/saveToFolder'

const FOLDER_KEY = 'amir-export'
const fmtDMY = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${y.slice(2)}` }
const today = () => new Date().toLocaleDateString('en-CA')

const fmtNIS = (n: number) => `₪${n.toLocaleString('he-IL', { maximumFractionDigits: 0 })}`

const SPREAD_FIELDS: { key: keyof SpreadOptions; label: string }[] = [
  { key: 'targetCheck', label: 'גודל שיק ממוצע (₪)' },
  { key: 'singleUpTo', label: 'תשלום אחד לחוב עד (₪)' },
  { key: 'staleMonths', label: 'לא לכלול חוב ישן מ־(חודשים)' },
]

const INPUT: React.CSSProperties = {
  padding: '6px 8px', fontSize: '13px', border: '1px solid var(--border)', borderRadius: '6px',
  background: '#fff', color: 'var(--text)', fontFamily: 'inherit',
}

/** One click → the three Excel files Amir Tazrim asked for, saved into a chosen folder. */
export default function AmirExportPanel({ tenantId }: { tenantId: string }) {
  const supabase = useRef(createClient()).current
  const { profile, refresh } = useProfile()
  const settings = (profile?.tenant?.settings ?? {}) as Record<string, unknown>
  const lastExport = typeof settings.amir_last_export === 'string' ? settings.amir_last_export : null

  const [from, setFrom] = useState('')  // empty = from today (future movements only)
  const [to, setTo] = useState('')
  const saved = (settings.amir_spread ?? {}) as Partial<SpreadOptions>
  // Only what was typed here; anything else comes from the last export, then the defaults
  const [typed, setTyped] = useState<Partial<Record<keyof SpreadOptions, string>>>({})
  const spreadText = (k: keyof SpreadOptions) => typed[k] ?? String(saved[k] ?? DEFAULT_SPREAD[k])
  const [stale, setStale] = useState<{ name: string; amount: number }[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)

  const run = async () => {
    setMsg(null); setStale([])
    const spread: SpreadOptions = {
      targetCheck: Number(spreadText('targetCheck')), singleUpTo: Number(spreadText('singleUpTo')), staleMonths: Number(spreadText('staleMonths')),
    }
    if (!(spread.targetCheck >= 500) || !(spread.singleUpTo >= 0) || !Number.isInteger(spread.staleMonths) || spread.staleMonths < 1) {
      setMsg({ ok: false, text: 'יש לבדוק את הגדרות הפריסה: גודל שיק לפחות 500 ₪, ומספר חודשים שלם מ־1 ומעלה' })
      return
    }
    setBusy(true)
    try {
      const { files, stale: left } = await buildAmirFiles(supabase, tenantId, from || null, to || null, spread)
      const folder = await saveFiles(FOLDER_KEY, files)
      const counts = files.map(f => `${f.name.replace('.xlsx', '')}: ${f.rows}`).join(' · ')
      setMsg({ ok: true, text: `${folder ? `נשמרו ${files.length} קבצים בתיקייה "${folder}"` : `הורדו ${files.length} קבצים`} — ${counts}` })
      setStale(left)
      const day = today()
      const { data: t } = await supabase.from('tenants').select('settings').eq('id', tenantId).single()
      await supabase.from('tenants').update({ settings: { ...(t?.settings ?? {}), amir_last_export: day, amir_spread: spread } }).eq('id', tenantId)
      refresh()
    } catch (e) {
      setMsg({ ok: false, text: 'הייצוא נכשל: ' + (e instanceof Error ? e.message : String(e)) })
    }
    setBusy(false)
  }

  return (
    <section aria-labelledby="amir-export-title" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
        <h2 id="amir-export-title" style={{ fontSize: '15px', fontWeight: 700, margin: 0 }}>ייצוא לאמיר תזרים</h2>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          3 קבצים: תשלומים צפויים לספקים · שיקים והעברות · תקבולים (חשבוניות לקוחות פתוחות)
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
          שיקים והעברות מתאריך (ריק = מהיום)
          <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={INPUT} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
          עד תאריך (לא חובה)
          <input type="date" value={to} onChange={e => setTo(e.target.value)} style={INPUT} />
        </label>
        {SPREAD_FIELDS.map(f => (
          <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px', color: 'var(--text-muted)' }}>
            {f.label}
            <input type="number" min={0} value={spreadText(f.key)} onChange={e => setTyped(t => ({ ...t, [f.key]: e.target.value }))} style={{ ...INPUT, width: '130px' }} />
          </label>
        ))}
        <Button onClick={run} loading={busy} loadingText="מייצא...">ייצא לאמיר</Button>
        {canPickFolder() && (
          <Button variant="ghost" size="sm" onClick={async () => { await pickFolder(FOLDER_KEY) }}>החלף תיקייה</Button>
        )}
        <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginRight: 'auto' }}>
          ייצוא אחרון: {lastExport ? fmtDMY(lastExport) : 'עדיין לא'}
        </span>
      </div>
      <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', margin: 0 }}>
        שיקים והעברות: רק תנועות עתידיות לפי תאריך פירעון. אפשר לבחור תאריך התחלה מוקדם יותר כדי לכלול גם תנועות שעברו. חשבוניות הלקוחות הן תמיד המצב הנוכחי.
        <br />
        תשלומים צפויים לספקים: מה שעוד אין עליו שיק או העברה רשומים, מחולק לתשלומים ב־10 לכל חודש. שיק שנרשם יוצא בתאריך שלו ומחליף את ההערכה.
        <br />
        שמות הקבצים קבועים: כל ייצוא לאותה תיקייה מחליף את הקבצים הקודמים.
      </p>
      {stale.length > 0 && (
        <details style={{ fontSize: '12.5px' }}>
          <summary style={{ cursor: 'pointer' }}>
            חוב ישן שלא נכלל בייצוא: {fmtNIS(stale.reduce((s, x) => s + x.amount, 0))} ({stale.length} ספקים)
          </summary>
          <ul style={{ margin: '6px 0 0', paddingInlineStart: '18px' }}>
            {stale.map((x, i) => <li key={i}>{x.name}: {fmtNIS(x.amount)}</li>)}
          </ul>
        </details>
      )}
      {msg && <p role="status" style={{ fontSize: '13px', margin: 0, color: msg.ok ? 'var(--success)' : 'var(--danger)' }}>{msg.text}</p>}
    </section>
  )
}
