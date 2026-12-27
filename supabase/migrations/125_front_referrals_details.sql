-- Front referrals: vehicle details from the Ministry of Transport registry, the scanned form
-- (file on Drive), and whether an invoice was issued for the job.
ALTER TABLE front_referrals
  ADD COLUMN IF NOT EXISTS vehicle       text,
  ADD COLUMN IF NOT EXISTS invoiced      boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scan_file_id  text,
  ADD COLUMN IF NOT EXISTS scan_url      text;

NOTIFY pgrst, 'reload schema';
