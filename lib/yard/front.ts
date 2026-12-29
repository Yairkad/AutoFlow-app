// Discounted front alignments (פרונטים בהטבה) referred by partner garages: the printed number + plate, marked done / not done.

export type FrontStatus = 'done' | 'not_done'

export interface FrontReferral {
  id: string
  form_no: number
  plate: string
  status: FrontStatus
  created_by_name: string | null
  updated_by_name: string | null
  created_at: string
  updated_at: string
  partner_id?: string | null      // front_partners; null only on rows logged before migration 126
  // migration 125
  vehicle?: string | null
  invoiced?: boolean
  scan_file_id?: string | null
  scan_url?: string | null
}

/** A referring garage as the yard sees it (no logo / prices). */
export interface PartnerName { id: string; name: string; is_active: boolean }

export const vehicleLabel = (v: { make?: string | null; model?: string | null; year?: number | null } | null) =>
  v ? [v.make, v.model, v.year].filter(Boolean).join(' ') || null : null

/** Month (YYYY-MM, Israel time) a form counts in: when it was last marked done / not done. */
export const frontMonth = (iso: string) =>
  new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7)

/** Validated row, or the (Hebrew) reason it can't be saved. */
export function parseFrontReferral(b: { form_no?: unknown; plate?: unknown; status?: unknown }):
  { form_no: number; plate: string; status: FrontStatus } | string {
  const form_no = Number(b.form_no)
  const plate = String(b.plate ?? '').replace(/\D/g, '')
  if (plate.length < 5 || plate.length > 8) return 'מספר רכב לא תקין'
  if (!Number.isInteger(form_no) || form_no < 1 || form_no > 9999) return 'מספר טופס לא תקין'
  if (b.status !== 'done' && b.status !== 'not_done') return 'יש לבחור בוצע או לא בוצע'
  return { form_no, plate, status: b.status }
}
