import { NextResponse } from 'next/server'
import { requireYard } from '@/lib/auth/yard-token'
import { createServiceClient } from '@/lib/supabase/service'

// GET /api/yard/front/partners — referring garages, names only (removed ones too, for old records)
export async function GET() {
  const auth = await requireYard('yard_front')
  if ('error' in auth) return auth.error
  const { data, error } = await createServiceClient().from('front_partners').select('id, name, is_active')
    .eq('tenant_id', auth.user.tenantId).order('created_at')
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}
