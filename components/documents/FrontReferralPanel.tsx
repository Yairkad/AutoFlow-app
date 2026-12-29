'use client'

// Documents → הפניה לכיוון פרונט: pick the referring garage and how many forms; the numbers
// continue automatically, one sequence for all garages.
// Numbers are claimed in the DB before the print dialog opens, so none is ever printed twice.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/contexts/ProfileContext'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import Button from '@/components/ui/Button'
import { YARD_TRACKING_KEY } from '@/lib/yard/access'
import { printHtml } from '@/lib/print/printHtml'
import FrontSummaryModal from '@/components/yard-hub/FrontSummaryModal'
import FrontPartnerModal from './FrontPartnerModal'
import { bwLogo, type FrontPartner } from '@/lib/forms/frontPartners'
import {
  MAX_BATCH, MAX_NUMBER, formNo, frontReferralHtml, loadCounter, reserveNumbers, sheetPairs, type FrontCounter,
} from '@/lib/forms/frontReferral'

const SHEET_W = 297 / 25.4 * 96, SHEET_H = 210 / 25.4 * 96

/** A logo kept as a data URL → a short object URL, so 500 forms don't carry 500 copies of it. */
function shortUrl(logo: string | null): string | null {
  const m = logo?.match(/^data:([^;,]+);base64,(.*)$/)
  if (!m) return logo
  const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(m[2]), ch => ch.charCodeAt(0))], { type: m[1] }))
  setTimeout(() => URL.revokeObjectURL(url), 300_000)
  return url
}

export default function FrontReferralPanel() {
  const [sb] = useState(createClient)
  const { profile } = useProfile()
  const { showToast } = useToast()
  const { confirm } = useConfirm()
  const tenantId = profile?.tenantId
  const wazeUrl  = profile?.tenant?.public_info?.waze_url   // settings; the form has its own fallback
  const canTrack = !!profile && (profile.isAdmin || profile.allowedModules.includes(YARD_TRACKING_KEY))

  const [counter, setCounter] = useState<FrontCounter | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [from, setFrom]   = useState('1')
  const [count, setCount] = useState('100')
  const [stack, setStack] = useState(true)
  const [busy, setBusy]   = useState(false)
  const [partners, setPartners]   = useState<FrontPartner[]>([])
  const [partnerId, setPartnerId] = useState('')
  const [editing, setEditing]     = useState<FrontPartner | 'new' | null>(null)
  const [summary, setSummary]     = useState(false)
  // Nothing is picked for the user when there are several: the choice decides whose form is printed
  const partner = partners.find(p => p.id === partnerId) ?? (partners.length === 1 ? partners[0] : null)

  const apply = useCallback((c: FrontCounter | null) => {
    setCounter(c)
    setFrom(String((c?.last ?? 0) + 1))
    setState('ready')
  }, [])

  const load = useCallback(async () => {
    if (!tenantId) return
    try {
      const { data, error } = await sb.from('front_partners').select('*')
        .eq('tenant_id', tenantId).eq('is_active', true).order('created_at')
      if (error) throw error
      // Logos saved before black & white became the rule are converted here
      setPartners(await Promise.all((data as FrontPartner[]).map(async p =>
        p.logo?.startsWith('data:') ? { ...p, logo: await bwLogo(p.logo).catch(() => p.logo) } : p)))
      apply(await loadCounter(sb, tenantId))
    } catch { setState('error') }
  }, [sb, tenantId, apply])
  useEffect(() => { const id = setTimeout(load, 0); return () => clearTimeout(id) }, [load])

  const next = (counter?.last ?? 0) + 1
  const a = Number(from), c = Number(count), to = a + c - 1
  const error =
    !partner ? (partners.length ? 'יש לבחור מוסך מפנה.' : 'יש להוסיף מוסך מפנה.')
    : next > MAX_NUMBER ? `המספור הגיע ל-${MAX_NUMBER}.`
    : !Number.isInteger(a) || a < 1 || !Number.isInteger(c) || c < 1 ? 'יש להזין מספרים שלמים, מ-1 ומעלה.'
    : a < next ? `המספרים עד ${formNo(next - 1)} כבר הודפסו. אפשר להתחיל מ-${formNo(next)}.`
    : c > MAX_BATCH ? `אפשר להדפיס עד ${MAX_BATCH} טפסים בכל פעם.`
    : to > MAX_NUMBER ? `המספר האחרון האפשרי הוא ${MAX_NUMBER}.`
    : ''

  async function print() {
    if (!tenantId || !partner || error || busy) return
    setBusy(true)
    try {
      if (!(await confirm({ msg: `להדפיס טפסים ${formNo(a)} עד ${formNo(to)} עבור ${partner.name}? אחרי האישור לא יהיה אפשר להדפיס שוב את המספרים האלה.`, icon: '🖨️', variant: 'primary', confirmLabel: 'הדפסה' }))) return
      const saved = await reserveNumbers(sb, tenantId, a, c, partner.name)
      if (!saved) {
        showToast('המספרים האלה כבר נלקחו במחשב אחר. המספר הבא עודכן, אפשר להדפיס שוב', 'error')
        await load()
        return
      }
      printHtml(frontReferralHtml(a, c, stack, { ...partner, logo: shortUrl(partner.logo) }, wazeUrl))
      apply(saved)
    } catch {
      showToast('שגיאה בשמירת המספור — לא הודפס כלום', 'error')
    } finally {
      setBusy(false)
    }
  }

  // Preview of the first sheet, scaled to the available width
  const boxRef = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.6)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setScale(el.clientWidth / SHEET_W))
    ro.observe(el)
    return () => ro.disconnect()
  }, [state])

  if (state === 'loading') return <p style={{ color: 'var(--text-muted)' }}>טוען...</p>
  if (state === 'error') return (
    <div role="alert">
      <p style={{ marginBottom: 10 }}>לא הצלחנו לטעון את המוסכים המפנים ואת המספר האחרון שהודפס.</p>
      <Button variant="secondary" onClick={() => { setState('loading'); load() }}>נסה שוב</Button>
    </div>
  )

  const [first] = error ? [] : sheetPairs(a, c, stack)
  const preview = first && partner && frontReferralHtml(first[1], first[0] === null ? 1 : 2, false, partner, wazeUrl)
    .replace(`№ ${formNo(first[1] + 1)}`, first[0] === null ? '' : `№ ${formNo(first[0])}`)

  return (
    <div style={{ maxWidth: 760 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginBottom: 14 }}>
        <div style={{ flex: '0 1 260px' }}>
          <label className="form-label" htmlFor="fr-partner">מוסך מפנה</label>
          <select id="fr-partner" className="form-input" value={partner?.id ?? ''} onChange={e => setPartnerId(e.target.value)}>
            {!partner && <option value="">בחירת מוסך...</option>}
            {partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {partner && <Button variant="secondary" onClick={() => setEditing(partner)}>עריכת המוסך</Button>}
        <Button variant="secondary" onClick={() => setEditing('new')}>+ מוסך חדש</Button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-end' }}>
        <div>
          <label className="form-label" htmlFor="fr-count">כמה טפסים</label>
          <input id="fr-count" type="number" min={1} max={MAX_BATCH} className="form-input" style={{ width: 120 }}
            value={count} onChange={e => setCount(e.target.value)} />
        </div>
        <div>
          <label className="form-label" htmlFor="fr-from">החל ממספר</label>
          <input id="fr-from" type="number" min={next} max={MAX_NUMBER} className="form-input" style={{ width: 120 }}
            value={from} onChange={e => setFrom(e.target.value)} />
        </div>
        <Button onClick={print} loading={busy} disabled={!!error}>הדפסה</Button>
        {canTrack && <button type="button" className="doc-back" style={{ marginInlineStart: 'auto' }} onClick={() => setSummary(true)}>📊 סיכום חודשי</button>}
      </div>

      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14, fontSize: 14 }}>
        <input type="checkbox" checked={stack} onChange={e => setStack(e.target.checked)} />
        סידור לחיתוך בערימה (החצי הימני ואחריו השמאלי, לפי הסדר)
      </label>

      <p role="status" style={{ marginTop: 12, fontWeight: 600, color: error ? 'var(--danger)' : 'var(--text)' }}>
        {error || `מספרים ${formNo(a)} עד ${formNo(to)} · ${Math.ceil(c / 2)} דפי A4`}
      </p>
      <p style={{ marginTop: 4, fontSize: 13, color: 'var(--text-muted)' }}>
        {counter && `הודפסו לאחרונה: ${formNo(counter.from)} עד ${formNo(counter.last)}, ${new Date(counter.at).toLocaleDateString('he-IL')}${counter.partner ? `, ${counter.partner}` : ''}. `}
        בחלון ההדפסה: A4 לרוחב, קנה מידה 100%.
      </p>

      <div ref={boxRef} style={{ marginTop: 16, height: preview ? SHEET_H * scale : 0, overflow: 'hidden', background: '#fff', boxShadow: '0 0 0 1px var(--border)', direction: 'ltr' }}>
        {preview && <iframe title="תצוגה מקדימה של הדף הראשון" srcDoc={preview} tabIndex={-1} scrolling="no"
          style={{ width: SHEET_W, height: SHEET_H, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0', pointerEvents: 'none' }} />}
      </div>

      {summary && <FrontSummaryModal onClose={() => setSummary(false)} />}
      {editing && tenantId && (
        <FrontPartnerModal partner={editing === 'new' ? null : editing} tenantId={tenantId}
          others={partners.filter(p => editing === 'new' || p.id !== editing.id)}
          onClose={() => setEditing(null)}
          onSaved={p => {
            setPartners(list => !p.is_active ? list.filter(x => x.id !== p.id)
              : list.some(x => x.id === p.id) ? list.map(x => x.id === p.id ? p : x) : [...list, p])
            if (p.is_active) setPartnerId(p.id)
            setEditing(null)
          }} />
      )}
    </div>
  )
}
