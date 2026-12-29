import { NextRequest, NextResponse } from 'next/server'
import { requireYard } from '@/lib/auth/yard-token'
import { createServiceClient } from '@/lib/supabase/service'
import { parseFrontReferral } from '@/lib/yard/front'
import { isPartner } from '@/lib/yard/frontPartner'
import { frontVehicle } from '@/lib/yard/frontVehicle'

// Once logged, a form is changed or deleted by the business admin only — never from the yard terminal.
async function requireAdmin() {
  const auth = await requireYard('yard_front')
  if ('error' in auth) return auth
  if (!auth.user.isAdmin) return { error: NextResponse.json({ error: 'רק מנהל יכול לשנות רישום קיים' }, { status: 403 }) }
  return auth
}

// PATCH /api/yard/front/[id] {status?, plate?, form_no?, partner_id?, invoiced?, scan_file_id?, scan_url?}
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if ('error' in auth) return auth.error
  const { id } = await params
  const b = await req.json()
  const sb = createServiceClient()
  const { data: old } = await sb.from('front_referrals').select('*')
    .eq('id', id).eq('tenant_id', auth.user.tenantId).maybeSingle()
  if (!old) return NextResponse.json({ error: 'הרישום לא נמצא' }, { status: 404 })

  const row = parseFrontReferral({ form_no: b.form_no ?? old.form_no, plate: b.plate ?? old.plate, status: b.status ?? old.status })
  if (typeof row === 'string') return NextResponse.json({ error: row }, { status: 400 })
  const update: Record<string, unknown> = { ...row }
  // updated_at decides the month a form is counted in, so only a done / not done change moves it
  if (row.status !== old.status) { update.updated_at = new Date().toISOString(); update.updated_by_name = auth.user.name }
  if (row.plate !== old.plate) update.vehicle = await frontVehicle(row.plate)
  if (b.partner_id !== undefined && b.partner_id !== old.partner_id) {
    if (!(await isPartner(sb, auth.user.tenantId, b.partner_id))) return NextResponse.json({ error: 'יש לבחור מוסך מפנה' }, { status: 400 })
    update.partner_id = b.partner_id
  }
  if (typeof b.invoiced === 'boolean') update.invoiced = b.invoiced
  if (typeof b.scan_file_id === 'string' && /^https:\/\//.test(b.scan_url ?? '')) {
    update.scan_file_id = b.scan_file_id
    update.scan_url = b.scan_url
  }

  const { data, error } = await sb.from('front_referrals').update(update)
    .eq('id', id).eq('tenant_id', auth.user.tenantId).select().single()
  if (error?.code === '23505') return NextResponse.json({ error: `טופס ${row.form_no} כבר נרשם` }, { status: 409 })
  if (error?.code === 'PGRST204') return NextResponse.json({ error: 'צריך להריץ את עדכון מסד הנתונים 125' }, { status: 500 })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

// DELETE — the scan (if any) stays on Drive
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if ('error' in auth) return auth.error
  const { id } = await params
  const { error } = await createServiceClient().from('front_referrals').delete()
    .eq('id', id).eq('tenant_id', auth.user.tenantId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
