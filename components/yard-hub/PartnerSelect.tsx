'use client'

import type { PartnerName } from '@/lib/yard/front'
import { inputCls, inputStyle } from './ui'

// Garage dropdown that looks like the text fields next to it (own chevron, muted placeholder).
const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%235B6478' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`

export default function PartnerSelect({ partners, value, onChange, empty, label, disabled, style }: {
  partners: PartnerName[]
  value: string
  onChange: (id: string) => void
  empty: string            // text of the '' option: a placeholder, or "all garages" in filters
  label?: string           // aria-label when there is no visible one
  disabled?: boolean
  style?: React.CSSProperties
}) {
  return (
    <select className={inputCls} aria-label={label} disabled={disabled} value={value} onChange={e => onChange(e.target.value)}
      style={{
        ...inputStyle, appearance: 'none', WebkitAppearance: 'none', cursor: 'pointer', textOverflow: 'ellipsis',
        paddingLeft: 34, backgroundImage: CHEVRON, backgroundRepeat: 'no-repeat', backgroundPosition: 'left 12px center',
        color: value ? 'var(--text)' : 'var(--text-muted)', ...style,
      }}>
      <option value="">{empty}</option>
      {partners.map(p => <option key={p.id} value={p.id} style={{ color: 'var(--text)' }}>{p.name}</option>)}
    </select>
  )
}
