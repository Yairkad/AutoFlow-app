import { supplierEvents, paymentLedgerDate, monthOf } from '@/lib/debts/supplierLedger'

// Expected supplier payments for the Amir export. Suppliers are paid in a spread of checks on
// the 10th of the coming months, not invoice by invoice — so what is still owed, and has no
// check / transfer registered yet, is split into estimated payments. Registered future payments
// are exported on their own real date (file 2) and are taken off the debt here, so nothing is
// counted twice and every check that gets registered replaces part of the estimate.

export interface SpreadOptions {
  targetCheck: number   // the size of check to aim for
  singleUpTo: number    // a debt up to this amount goes out as one payment
  staleMonths: number   // what is unpaid on invoices older than this is left out
}
export const DEFAULT_SPREAD: SpreadOptions = { targetCheck: 6500, singleUpTo: 2500, staleMonths: 4 }
const MAX_CHECK = 9000
const PAY_DAY = 10

type Args = Parameters<typeof supplierEvents>
const iso = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d)).toISOString().slice(0, 10)
const round2 = (n: number) => Math.round(n * 100) / 100

/** Same day N months back, clamped to the end of a shorter month. */
export function monthsBack(today: string, n: number): string {
  const [y, m, d] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y, m - n, 0)).getUTCDate()
  return iso(y, m - 1 - n, Math.min(d, last))
}

/**
 * One supplier: `due` = debt to spread, `stale` = old debt left out. Oldest-first coverage would
 * hide a forgotten old debt (it always looks like the newest invoice), so here a payment covers
 * the way suppliers are really paid: the invoices of the month before it, then older ones, and
 * only then its own month. What stays uncovered on an invoice older than `staleMonths` is stale.
 */
export function openSupplierDebt(debts: Args[0], allocs: Args[1], payments: Args[2], today: string, staleMonths: number): { due: number; stale: number } {
  const events = supplierEvents(debts, allocs, payments, today)
  const counted = new Set(events.map(e => e.paymentId).filter(Boolean))
  const closed = new Set(debts.filter(d => d.is_closed).map(d => d.id))
  const charges = events.filter(e => e.kind === 'charge')
    .map(e => ({ id: e.debtId, date: e.date, left: e.amount, closed: closed.has(e.debtId ?? '') }))
  for (const e of events) {
    const c = e.kind === 'writeoff' && charges.find(x => x.id === e.debtId)
    if (c) c.left -= e.amount
  }
  // Payments / credits already in the balance + future ones registered but not counted there yet
  const reductions = [
    ...events.filter(e => e.kind === 'payment' || e.kind === 'credit').map(e => ({ date: e.date, amount: e.amount })),
    ...payments.filter(p => !p.allocation_ignored && !counted.has(p.id)).map(p => ({ date: paymentLedgerDate(p), amount: Number(p.amount) })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  for (const r of reductions) {
    const before = (c: { date: string }) => monthOf(c.date) < monthOf(r.date)
    const order = [
      ...charges.filter(c => c.closed), // closed by hand = already paid, never left open
      ...charges.filter(c => !c.closed && before(c)).sort((a, b) => b.date.localeCompare(a.date)),
      ...charges.filter(c => !c.closed && !before(c)).sort((a, b) => a.date.localeCompare(b.date)),
    ]
    let pool = r.amount
    for (const c of order) {
      if (pool <= 0) break
      const take = Math.min(c.left, pool)
      c.left -= take; pool -= take
    }
  }
  const cutoff = monthsBack(today, staleMonths)
  const sum = (old: boolean) => round2(charges.filter(c => (c.date < cutoff) === old).reduce((s, c) => s + c.left, 0))
  return { due: sum(false), stale: sum(true) }
}

/** Splits a debt into payments on the 10th, starting from the nearest 10th (today included). */
export function spreadDebt(amount: number, today: string, o: SpreadOptions): { date: string; amount: number }[] {
  if (amount < 0.005) return []
  const n = amount <= o.singleUpTo ? 1
    : Math.max(1, Math.round(amount / o.targetCheck), Math.ceil(amount / Math.max(MAX_CHECK, o.targetCheck)))
  const [y, m, d] = today.split('-').map(Number)
  const first = m - 1 + (d > PAY_DAY ? 1 : 0)
  const each = n === 1 ? amount : Math.floor(amount / n)
  return Array.from({ length: n }, (_, i) => ({
    date: iso(y, first + i, PAY_DAY),
    amount: i === n - 1 ? round2(amount - each * (n - 1)) : each, // the last one takes the remainder
  }))
}
