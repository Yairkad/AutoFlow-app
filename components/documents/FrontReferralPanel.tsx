'use client'

// Documents → הפניה לכיוון פרונט: pick how many forms, numbers continue automatically.
// Numbers are claimed in the DB before the print dialog opens, so none is ever printed twice.

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { useProfile } from '@/lib/contexts/ProfileContext'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import Button from '@/components/ui/Button'
import { YARD_TRACKING_KEY } from '@/lib/yard/access'
import { printHtml } from '@/lib/print/printHtml'
import {
  MAX_BATCH, MAX_NUMBER, formNo, frontReferralHtml, loadCounter, reserveNumbers, sheetPairs, type FrontCounter,
} from '@/lib/forms/frontReferral'

const SHEET_W = 297 / 25.4 * 96, SHEET_H = 210 / 25.4 * 96

export default function FrontReferralPanel() {
  const [sb] = useState(createClient)
  const { profile } = useProfile()
  const { showToast } = useToast()
  const { confirm } = useConfirm()
  const tenantId = profile?.tenantId
  const canTrack = !!profile && (profile.isAdmin || profile.allowedModules.includes(YARD_TRACKING_KEY))

  const [counter, setCounter] = useState<FrontCounter | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [from, setFrom]   = useState('1')
  const [count, setCount] = useState('100')
  const [stack, setStack] = useState(true)
  const [busy, setBusy]   = useState(false)

  const apply = useCallback((c: FrontCounter | null) => {
    setCounter(c)
    setFrom(String((c?.last ?? 0) + 1))
    setState('ready')
  }, [])

  const load = useCallback(async () => {
    if (!tenantId) return
    try { apply(await loadCounter(sb, tenantId)) } catch { setState('error') }
  }, [sb, tenantId, apply])
  useEffect(() => { const id = setTimeout(load, 0); return () => clearTimeout(id) }, [load])

  const next = (counter?.last ?? 0) + 1
  const a = Number(from), c = Number(count), to = a + c - 1
  const error =
    next > MAX_NUMBER ? `המספור הגיע ל-${MAX_NUMBER}.`
    : !Number.isInteger(a) || a < 1 || !Number.isInteger(c) || c < 1 ? 'יש להזין מספרים שלמים, מ-1 ומעלה.'
    : a < next ? `המספרים עד ${formNo(next - 1)} כבר הודפסו. אפשר להתחיל מ-${formNo(next)}.`
    : c > MAX_BATCH ? `אפשר להדפיס עד ${MAX_BATCH} טפסים בכל פעם.`
    : to > MAX_NUMBER ? `המספר האחרון האפשרי הוא ${MAX_NUMBER}.`
    : ''

  async function print() {
    if (!tenantId || error || busy) return
    setBusy(true)
    try {
      if (!(await confirm({ msg: `להדפיס טפסים ${formNo(a)} עד ${formNo(to)}? אחרי האישור לא יהיה אפשר להדפיס שוב את המספרים האלה.`, icon: '🖨️', variant: 'primary', confirmLabel: 'הדפסה' }))) return
      const saved = await reserveNumbers(sb, tenantId, a, c)
      if (!saved) {
        showToast('המספרים האלה כבר נלקחו במחשב אחר. המספר הבא עודכן, אפשר להדפיס שוב', 'error')
        await load()
        return
      }
      printHtml(frontReferralHtml(a, c, stack))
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
      <p style={{ marginBottom: 10 }}>לא הצלחנו לטעון את המספר האחרון שהודפס.</p>
      <Button variant="secondary" onClick={() => { setState('loading'); load() }}>נסה שוב</Button>
    </div>
  )

  const [first] = error ? [] : sheetPairs(a, c, stack)
  const preview = first && frontReferralHtml(first[1], first[0] === null ? 1 : 2, false)
    .replace(formNo(first[1] + 1), first[0] === null ? '' : formNo(first[0]))

  return (
    <div style={{ maxWidth: 760 }}>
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
        {canTrack && <Link href="/yard-tracking?tab=front" className="doc-back" style={{ marginInlineStart: 'auto', textDecoration: 'none' }}>📋 רישום וסיכום חודשי</Link>}
      </div>

      <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14, fontSize: 14 }}>
        <input type="checkbox" checked={stack} onChange={e => setStack(e.target.checked)} />
        סידור לחיתוך בערימה (החצי הימני ואחריו השמאלי, לפי הסדר)
      </label>

      <p role="status" style={{ marginTop: 12, fontWeight: 600, color: error ? 'var(--danger)' : 'var(--text)' }}>
        {error || `מספרים ${formNo(a)} עד ${formNo(to)} · ${Math.ceil(c / 2)} דפי A4`}
      </p>
      <p style={{ marginTop: 4, fontSize: 13, color: 'var(--text-muted)' }}>
        {counter && `הודפסו לאחרונה: ${formNo(counter.from)} עד ${formNo(counter.last)}, ${new Date(counter.at).toLocaleDateString('he-IL')}. `}
        בחלון ההדפסה: A4 לרוחב, קנה מידה 100%.
      </p>

      <div ref={boxRef} style={{ marginTop: 16, height: preview ? SHEET_H * scale : 0, overflow: 'hidden', background: '#fff', boxShadow: '0 0 0 1px var(--border)', direction: 'ltr' }}>
        {preview && <iframe title="תצוגה מקדימה של הדף הראשון" srcDoc={preview} tabIndex={-1} scrolling="no"
          style={{ width: SHEET_W, height: SHEET_H, border: 0, transform: `scale(${scale})`, transformOrigin: '0 0', pointerEvents: 'none' }} />}
      </div>
    </div>
  )
}
