import { NextRequest, NextResponse } from 'next/server'
import { requireYard } from '@/lib/auth/yard-token'
import { createServiceClient } from '@/lib/supabase/service'

// PATCH /api/yard/front/[id] {status: done|not_done}
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireYard('yard_front')
  if ('error' in auth) return auth.error
  const { id } = await params
  const { status } = await req.json()
  if (!['done', 'not_done'].includes(status)) return NextResponse.json({ error: 'invalid status' }, { status: 400 })
  const { data, error } = await createServiceClient().from('front_referrals')
    .update({ status, updated_by_name: auth.user.name, updated_at: new Date().toISOString() })
    .eq('id', id).eq('tenant_id', auth.user.tenantId).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

// DELETE — a wrong number or plate: remove and enter again
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireYard('yard_front')
  if ('error' in auth) return auth.error
  const { id } = await params
  const { error } = await createServiceClient().from('front_referrals').delete()
    .eq('id', id).eq('tenant_id', auth.user.tenantId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
