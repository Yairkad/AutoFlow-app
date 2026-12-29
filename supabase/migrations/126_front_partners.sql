-- Garages that refer customers for a discounted front alignment. Each has its own name, logo and
-- price on the printed form; the form numbers stay one shared sequence for all of them.
CREATE TABLE IF NOT EXISTS front_partners (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name           text NOT NULL,
  logo           text,                              -- image data URL (or a path under /public)
  price_regular  numeric NOT NULL DEFAULT 350,
  price_deal     numeric NOT NULL DEFAULT 250,
  is_active      boolean NOT NULL DEFAULT true,     -- false = removed from the lists, old records keep the name
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_front_partners_tenant ON front_partners (tenant_id);

ALTER TABLE front_partners ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "front_partners_tenant" ON front_partners;
CREATE POLICY "front_partners_tenant" ON front_partners
  USING      (tenant_id = (SELECT tenant_id FROM profiles WHERE id = auth.uid()))
  WITH CHECK (tenant_id = (SELECT tenant_id FROM profiles WHERE id = auth.uid()));

ALTER TABLE front_referrals ADD COLUMN IF NOT EXISTS partner_id uuid REFERENCES front_partners(id);

-- בן גל is the first garage, and everything logged so far is theirs
INSERT INTO front_partners (tenant_id, name, logo)
SELECT t.id, 'בן גל', '/forms/front-bengal.png' FROM tenants t
WHERE t.id = 'c618f567-139b-4ce9-ac77-67affe93c27d'
  AND NOT EXISTS (SELECT 1 FROM front_partners p WHERE p.tenant_id = t.id);

UPDATE front_referrals r SET partner_id = p.id
FROM front_partners p
WHERE r.partner_id IS NULL AND p.tenant_id = r.tenant_id AND p.name = 'בן גל';

NOTIFY pgrst, 'reload schema';
