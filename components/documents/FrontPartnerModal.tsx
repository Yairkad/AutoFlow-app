'use client'

// Add / edit a referring garage: name, logo and the prices printed on its form.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import LogoCropper from './LogoCropper'
import { FULL, bwLogo, readLogo, trimCrop, type Crop, type FrontPartner } from '@/lib/forms/frontPartners'

export default function FrontPartnerModal({ partner, others, tenantId, onSaved, onClose }: {
  partner: FrontPartner | null          // null = a new garage
  others: FrontPartner[]
  tenantId: string
  onSaved: (p: FrontPartner) => void
  onClose: () => void
}) {
  const [sb] = useState(createClient)
  const { showToast } = useToast()
  const { confirm } = useConfirm()
  const [name, setName]       = useState(partner?.name ?? '')
  const [logo, setLogo]       = useState(partner?.logo ?? null)
  // What the logo is cropped from: the file as uploaded, or the saved logo when editing
  const [source, setSource]   = useState(partner?.logo ?? null)
  const [crop, setCrop]       = useState<Crop>(FULL)
  const [regular, setRegular] = useState(String(partner?.price_regular ?? 350))
  const [deal, setDeal]       = useState(String(partner?.price_deal ?? 250))
  const [busy, setBusy]       = useState(false)

  async function applyCrop(src: string, area: Crop | 'auto') {
    try {
      const a = area === 'auto' ? await trimCrop(src) : area
      setLogo(await bwLogo(src, a)); setSource(src); setCrop(a)
    } catch (err) { showToast((err as Error).message, 'error') }
  }

  async function write(values: Partial<FrontPartner>) {
    setBusy(true)
    const { data, error } = partner
      ? await sb.from('front_partners').update(values).eq('id', partner.id).select().single()
      : await sb.from('front_partners').insert({ ...values, tenant_id: tenantId }).select().single()
    setBusy(false)
    if (error) { showToast('שגיאה בשמירה: ' + error.message, 'error'); return }
    showToast('נשמר ✓', 'success')
    onSaved(data as FrontPartner)
  }

  function save() {
    const n = name.trim(), r = Number(regular), d = Number(deal)
    if (!n) { showToast('יש להזין שם מוסך', 'error'); return }
    if (others.some(o => o.name === n)) { showToast('כבר יש מוסך בשם הזה', 'error'); return }
    if (!(d > 0) || !(r >= d)) { showToast('מחיר ההטבה צריך להיות גדול מ-0 ולא יותר מהמחיר הרגיל', 'error'); return }
    write({ name: n, logo, price_regular: r, price_deal: d })
  }

  async function remove() {
    if (!(await confirm({ msg: `להסיר את "${partner!.name}" מרשימת המוסכים? הרישומים הקיימים שלו יישארו.`, confirmLabel: 'הסרה' }))) return
    write({ is_active: false })
  }

  return (
    <Modal open onClose={() => { if (!busy) onClose() }} title={partner ? 'עריכת מוסך מפנה' : 'מוסך מפנה חדש'} maxWidth={480}
      footer={<>
        {partner && <Button variant="danger" onClick={remove} disabled={busy}>הסרה</Button>}
        <Button variant="secondary" onClick={onClose} disabled={busy}>ביטול</Button>
        <Button onClick={save} loading={busy}>שמירה</Button>
      </>}>
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <label className="form-label" htmlFor="fp-name">שם המוסך</label>
          <input id="fp-name" className="form-input" maxLength={40} value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div>
          <span className="form-label">לוגו</span>
          {source && <>
            <LogoCropper src={source} crop={crop} onCrop={c => applyCrop(source, c)} />
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: '6px 0 10px' }}>גררו על הלוגו כדי לבחור מה יישאר. ככל שיש פחות שטח ריק, הלוגו יודפס גדול יותר.</p>
          </>}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {source && <>
              <Button size="sm" variant="secondary" onClick={() => applyCrop(source, 'auto')}>חיתוך שטח ריק</Button>
              <Button size="sm" variant="secondary" onClick={() => applyCrop(source, FULL)}>כל התמונה</Button>
            </>}
            <Button size="sm" variant="secondary" onClick={() => document.getElementById('fp-logo')?.click()}>{logo ? 'החלפת לוגו' : 'העלאת לוגו'}</Button>
            {logo && <Button size="sm" variant="secondary" onClick={() => { setLogo(null); setSource(null) }}>בלי לוגו</Button>}
            <input id="fp-logo" type="file" accept="image/*" aria-label="קובץ לוגו" style={{ display: 'none' }} onChange={async e => {
              const input = e.currentTarget, f = input.files?.[0]
              if (!f) return
              try { await applyCrop(await readLogo(f), 'auto') } catch (err) { showToast((err as Error).message, 'error') }
              input.value = ''
            }} />
          </div>
          <span className="form-label" style={{ marginTop: 12 }}>כך יודפס בטופס (שחור-לבן, בגודל אמיתי בערך)</span>
          {/* the same box and fit as on the form: 58 × 21 mm */}
          <div style={{ width: '58mm', maxWidth: '100%', height: '21mm', background: '#fff', outline: '1px dashed var(--border)', direction: 'ltr', color: '#000', fontSize: '18pt', fontWeight: 800, lineHeight: 1.1, display: 'flex', alignItems: 'center' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo ? <img src={logo} alt="הלוגו כפי שיודפס" style={{ height: '100%', maxWidth: '100%', objectFit: 'contain', objectPosition: 'left' }} /> : name || 'שם המוסך'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <div>
            <label className="form-label" htmlFor="fp-reg">מחיר רגיל (₪)</label>
            <input id="fp-reg" type="number" min={1} className="form-input" style={{ width: 120 }} value={regular} onChange={e => setRegular(e.target.value)} />
          </div>
          <div>
            <label className="form-label" htmlFor="fp-deal">מחיר בהטבה (₪)</label>
            <input id="fp-deal" type="number" min={1} className="form-input" style={{ width: 120 }} value={deal} onChange={e => setDeal(e.target.value)} />
          </div>
        </div>
      </div>
    </Modal>
  )
}
