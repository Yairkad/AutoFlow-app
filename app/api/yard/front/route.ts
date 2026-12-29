import { NextRequest, NextResponse } from 'next/server'
import { requireYard } from '@/lib/auth/yard-token'
import { createServiceClient } from '@/lib/supabase/service'
import { formatPlate } from '@/lib/yard/types'
import { isPartner } from '@/lib/yard/frontPartner'
import { frontVehicle } from '@/lib/yard/frontVehicle'
import { frontMonth, parseFrontReferral, type FrontReferral } from '@/lib/yard/front'

// GET /api/yard/front — front-alignment referral forms that came in, newest first
// GET /api/yard/front?month=YYYY-MM — every form marked in that month, by form number
export async function GET(req: NextRequest) {
  const auth = await requireYard('yard_front')
  if ('error' in auth) return auth.error
  const month = req.nextUrl.searchParams.get('month')
  if (month !== null) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: 'חודש לא תקין' }, { status: 400 })
    // A day of slack on both sides, then the exact cut by Israel time
    const [y, m] = month.split('-').map(Number), day = 86_400_000
    const rows: FrontReferral[] = []
    for (let at = 0; ; at += 1000) {
      const { data, error } = await createServiceClient().from('front_referrals').select('*')
        .eq('tenant_id', auth.user.tenantId)
        .gte('updated_at', new Date(Date.UTC(y, m - 1, 1) - day).toISOString())
        .lt('updated_at', new Date(Date.UTC(y, m, 1) + day).toISOString())
        .order('form_no').range(at, at + 999)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      rows.push(...data)
      if (data.length < 1000) break
    }
    return NextResponse.json(rows.filter(r => frontMonth(r.updated_at) === month))
  }
  const { data, error } = await createServiceClient().from('front_referrals').select('*')
    .eq('tenant_id', auth.user.tenantId)
    .order('created_at', { ascending: false }).limit(1000)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

// POST /api/yard/front {form_no, plate, status, partner_id}
export async function POST(req: NextRequest) {
  const auth = await requireYard('yard_front')
  if ('error' in auth) return auth.error
  const body = await req.json()
  const row = parseFrontReferral(body)
  if (typeof row === 'string') return NextResponse.json({ error: row }, { status: 400 })

  const sb = createServiceClient()
  if (!(await isPartner(sb, auth.user.tenantId, body.partner_id))) return NextResponse.json({ error: 'יש לבחור מוסך מפנה' }, { status: 400 })
  const { data, error } = await sb.from('front_referrals').insert({
    ...row, partner_id: body.partner_id, tenant_id: auth.user.tenantId, created_by_name: auth.user.name,
  }).select().single()
  if (error?.code === '23505') {
    const { data: old } = await sb.from('front_referrals').select('plate, created_at')
      .eq('tenant_id', auth.user.tenantId).eq('form_no', row.form_no).maybeSingle()
    const when = old ? ` (רכב ${formatPlate(old.plate)}, ${new Date(old.created_at).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' })})` : ''
    return NextResponse.json({ error: `טופס ${row.form_no} כבר נרשם${when}` }, { status: 409 })
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Vehicle details go in a separate step, so a registry problem never loses the entry itself
  const vehicle = await frontVehicle(row.plate)
  if (!vehicle) return NextResponse.json(data)
  const { data: full } = await sb.from('front_referrals').update({ vehicle }).eq('id', data.id).select().single()
  return NextResponse.json(full ?? data)
}
