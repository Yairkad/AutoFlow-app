'use client'

// Admin only: fix a logged form's garage / plate / number, and scan (or replace the scan of) the paper form.

import { useState } from 'react'
import Button from '@/components/ui/Button'
import ScanPreview, { LinkBtn } from '@/components/ui/ScanPreview'
import ReceiptPicker from '@/components/expenses/ReceiptPicker'
import { useToast } from '@/components/ui/Toast'
import { uploadToDrive } from '@/lib/expenses/receipts'
import { formNo } from '@/lib/forms/frontReferral'
import { frontMonth, parseFrontReferral, type FrontReferral, type PartnerName } from '@/lib/yard/front'
import { formatPlate } from '@/lib/yard/types'
import { Field, Sheet, api, inputCls, inputStyle } from './ui'

export default function FrontEditSheet({ row, partners, tenantId, onSaved, onClose }: {
  row: FrontReferral
  partners: PartnerName[]
  tenantId: string
  onSaved: (r: FrontReferral) => void
  onClose: () => void
}) {
  const { showToast } = useToast()
  const [plate, setPlate] = useState(row.plate)
  const [no, setNo]       = useState(String(row.form_no))
  const [partnerId, setPartnerId] = useState(row.partner_id ?? '')
  const [file, setFile]   = useState<File | null>(null)
  const [busy, setBusy]   = useState(false)

  async function save() {
    const v = parseFrontReferral({ plate, form_no: no, status: row.status })
    if (typeof v === 'string') { showToast(v, 'error'); return }
    setBusy(true)
    try {
      // Details first: a duplicate number is refused before anything is uploaded
      let saved = row
      if (v.plate !== row.plate || v.form_no !== row.form_no || partnerId !== (row.partner_id ?? '')) {
        saved = await api<FrontReferral>(`/api/yard/front/${row.id}`, 'PATCH', { plate: v.plate, form_no: v.form_no, ...(partnerId ? { partner_id: partnerId } : {}) })
        onSaved(saved)
      }
      if (file) {
        const [y, m] = frontMonth(row.created_at).split('-')
        const up = await uploadToDrive(file, [formNo(v.form_no), partners.find(p => p.id === partnerId)?.name.replace(/[\\/:*?"<>|]/g, '_'), formatPlate(v.plate)].filter(Boolean).join(' – '), tenantId, ['פרונטים בהטבה', y, m])
        saved = await api<FrontReferral>(`/api/yard/front/${row.id}`, 'PATCH', { scan_file_id: up.id, scan_url: up.url })
        onSaved(saved)
        if (row.scan_file_id) {
          // The replaced scan; if this fails an extra file just stays on Drive
          fetch('/api/drive/delete', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tenant_id: tenantId, file_id: row.scan_file_id }) }).catch(() => {})
        }
      }
      showToast('נשמר ✓', 'success')
      onClose()
    } catch (e) { showToast((e as Error).message, 'error') }
    finally { setBusy(false) }
  }

  return (
    <Sheet title={`טופס ${formNo(row.form_no)}`} onClose={() => { if (!busy) onClose() }}>
      <Field label="מוסך מפנה">
        <select className={inputCls} style={inputStyle} value={partnerId} onChange={e => setPartnerId(e.target.value)}>
          {!partnerId && <option value="">בחירת מוסך...</option>}
          {partners.filter(p => p.is_active || p.id === row.partner_id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="מספר רכב">
        <input inputMode="numeric" className={inputCls} style={{ ...inputStyle, direction: 'ltr' }} value={formatPlate(plate)}
          onChange={e => setPlate(e.target.value.replace(/\D/g, '').slice(0, 8))} />
      </Field>
      <Field label="מספר טופס (№)">
        <input inputMode="numeric" className={inputCls} style={{ ...inputStyle, direction: 'ltr' }} value={no}
          onChange={e => setNo(e.target.value.replace(/\D/g, '').slice(0, 4))} />
      </Field>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-bold text-slate-600">
          סריקת הטופס {row.scan_url && <a href={row.scan_url} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)' }}>· פתיחת הסריקה השמורה</a>}
        </span>
        {file
          ? <ScanPreview file={file} caption={<b>{row.scan_url ? 'יחליף את הסריקה השמורה' : 'הסריקה מוכנה, לא נשמרה עדיין'}</b>}
              actions={<LinkBtn onClick={() => setFile(null)} danger>סריקה מחדש</LinkBtn>} />
          : <ReceiptPicker onFile={setFile} disabled={busy} label="הטופס" />}
      </div>
      <div className="flex gap-2 justify-end">
        <Button variant="secondary" onClick={onClose} disabled={busy}>ביטול</Button>
        <Button onClick={save} loading={busy}>שמירה</Button>
      </div>
    </Sheet>
  )
}
