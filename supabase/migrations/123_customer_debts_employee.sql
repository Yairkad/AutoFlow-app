-- A payslip deduction marked "לא נוכה" (employee keeps the full salary) becomes an open
-- debt on the /debts page, tagged as an employee debt.
ALTER TABLE customer_debts ADD COLUMN IF NOT EXISTS employee_id uuid REFERENCES employees(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS customer_debts_employee_idx ON customer_debts (employee_id) WHERE employee_id IS NOT NULL;
