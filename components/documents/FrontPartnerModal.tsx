'use client'

// Add / edit a referring garage: name, logo and the prices printed on its form.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { logoDataUrl, type FrontPartner } from '@/lib/forms/frontPartners'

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
  const [regular, setRegular] = useState(String(partner?.price_regular ?? 350))
  const [deal, setDeal]       = useState(String(partner?.price_deal ?? 250))
  const [busy, setBusy]       = useState(false)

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
    <Modal open onClose={() => { if (!busy) onClose() }} title={partner ? 'עריכת מוסך מפנה' : 'מוסך מפנה חדש'} maxWidth={420}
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
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ width: 130, height: 80, border: '1px solid var(--border)', borderRadius: 8, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 6, fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt="לוגו המוסך" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} /> : 'בלי לוגו יודפס שם המוסך'}
            </div>
            <Button size="sm" variant="secondary" onClick={() => document.getElementById('fp-logo')?.click()}>{logo ? 'החלפת לוגו' : 'העלאת לוגו'}</Button>
            {logo && <Button size="sm" variant="secondary" onClick={() => setLogo(null)}>בלי לוגו</Button>}
            <input id="fp-logo" type="file" accept="image/*" aria-label="קובץ לוגו" style={{ display: 'none' }} onChange={async e => {
              const input = e.currentTarget, f = input.files?.[0]
              if (!f) return
              try { setLogo(await logoDataUrl(f)) } catch (err) { showToast((err as Error).message, 'error') }
              input.value = ''
            }} />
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
