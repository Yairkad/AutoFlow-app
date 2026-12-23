-- Front-alignment referral forms from בן גל (numbered paper forms, printed in Documents).
-- The yard records each form that came in: its printed number, the plate, and whether it was done.
CREATE TABLE IF NOT EXISTS front_referrals (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  form_no          int  NOT NULL CHECK (form_no BETWEEN 1 AND 9999),
  plate            text NOT NULL,
  status           text NOT NULL CHECK (status IN ('done', 'not_done')),
  created_by_name  text,
  updated_by_name  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, form_no)
);

CREATE INDEX IF NOT EXISTS idx_front_referrals_tenant ON front_referrals (tenant_id, created_at DESC);

ALTER TABLE front_referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "front_referrals_tenant" ON front_referrals;
CREATE POLICY "front_referrals_tenant" ON front_referrals
  USING      (tenant_id = (SELECT tenant_id FROM profiles WHERE id = auth.uid()))
  WITH CHECK (tenant_id = (SELECT tenant_id FROM profiles WHERE id = auth.uid()));

NOTIFY pgrst, 'reload schema';
