import type { SupabaseClient } from '@supabase/supabase-js'

/** The id is a referring garage of this business (the service client bypasses RLS, so check it here). */
export async function isPartner(sb: SupabaseClient, tenantId: string, id: unknown): Promise<boolean> {
  if (typeof id !== 'string' || !id) return false
  const { data } = await sb.from('front_partners').select('id').eq('id', id).eq('tenant_id', tenantId).maybeSingle()
  return !!data
}
