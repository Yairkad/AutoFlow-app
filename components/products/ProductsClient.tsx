'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchLink } from '@/lib/hooks/useSearchLink'
import { createClient } from '@/lib/supabase/client'
import { getPageCache, setPageCache } from '@/lib/utils/pageCache'
import { useProfile } from '@/lib/contexts/ProfileContext'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import Modal from '@/components/ui/Modal'
import Button from '@/components/ui/Button'
import * as XLSX from 'xlsx'
import MoreMenu from '@/components/ui/MoreMenu'
import FilterBar from '@/components/ui/FilterBar'
import PageHeader from '@/components/ui/PageHeader'
import { progressStart, progressDone } from '@/components/ui/RouteProgress'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { fuzzyIncludes } from '@/lib/search/fuzzy'
import DuplicatesModal from '@/components/stock/DuplicatesModal'
import { findProductDuplicates, pickKeeper } from '@/lib/stock/duplicates'
import { printHtml } from '@/lib/print/printHtml'

// ── Types ──────────────────────────────────────────────────────────────────────

interface Product {
  id: string
  tenant_id: string
  name: string
  sku: string | null
  barcode: string | null
  category: string | null
  unit: string
  unit_qty: number
  qty: number
  buy_price: number | null
  sell_price: number | null
  margin: number
  min_qty: number
  supplier_id: string | null
  notes: string | null
  created_at: string
}

interface Movement {
  id: string
  product_id: string
  qty: number
  sold_date: string
  movement_type: 'sale' | 'order'
}

interface Supplier { id: string; name: string }

// ── Constants ──────────────────────────────────────────────────────────────────

const UNITS = ['יח׳', 'ליטר', 'ק״ג', 'מ״ל', 'זוג', 'קופסה']

const emptyForm = {
  name: '', sku: '', barcode: '', category: '', unit: 'יח׳', unit_qty: '1',
  buy_price: '', margin: '', sell_price: '', qty: '0', min_qty: '0',
  supplier_id: '', notes: '',
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function fmt(n: number) {
  return '₪' + Math.round(n).toLocaleString('he-IL', { useGrouping: true })
}
function fmtPrice(n: number | null) {
  if (!n) return '—'
  return '₪' + n.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
function thisMonthStart() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function ProductsClient() {
  const sb = useRef(createClient()).current
  const { profile } = useProfile()
  const tenantId = useRef<string>('')
  const { showToast } = useToast()
  const { confirm } = useConfirm()

  const [viewOnly, setViewOnly]       = useState(false)
  const [isAdmin,  setIsAdmin]        = useState(false)
  const [showPricelist, setShowPricelist] = useState(false)
  // Last loaded data (lib/utils/pageCache) — shown at once when coming back, refreshed in the background
  const cached = profile ? getPageCache<{ products: Product[]; suppliers: Supplier[]; movements: Movement[] }>(`products:${profile.tenantId}`) : undefined
  const [products, setProducts] = useState<Product[]>(cached?.products ?? [])
  const [suppliers, setSuppliers] = useState<Supplier[]>(cached?.suppliers ?? [])
  const [movements, setMovements] = useState<Movement[]>(cached?.movements ?? [])

  // Tabs
  // Stock movements live on the stock screen (/stock-count) now
  const tab = 'products' as const

  // Filters
  const [search, setSearch] = useState('')
  useSearchLink(({ q }) => { if (q) setSearch(q) }) // deep-link from the global search: ?q=<sku/name>
  const [filterCat, setFilterCat] = useState('')
  const [filterStock, setFilterStock] = useState('')

  // Add / Edit modal
  const [formOpen, setFormOpen] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)

  // Selection + per-row inline edit
  const [editingProductId,  setEditingProductId]  = useState<string | null>(null)
  const [editMap, setEditMap] = useState<Record<string, Partial<Product>>>({})

  const [isLoading,    setIsLoading]    = useState(!cached)

  // ── Load ────────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    progressStart()
    const [{ data: prods }, { data: sups }, { data: mvs }] = await Promise.all([
      sb.from('products')
        .select('id,tenant_id,name,sku,barcode,category,unit,unit_qty,qty,buy_price,sell_price,margin,min_qty,supplier_id,notes,created_at')
        .eq('tenant_id', tenantId.current).order('created_at', { ascending: false }),
      sb.from('suppliers').select('id,name').eq('tenant_id', tenantId.current).order('name'),
      sb.from('product_sales')
        .select('id,product_id,qty,sold_date,movement_type')
        .eq('tenant_id', tenantId.current).order('sold_date', { ascending: false }).limit(200),
    ])
    setProducts(prods || [])
    setSuppliers(sups || [])
    setMovements(mvs || [])
    setPageCache(`products:${tenantId.current}`, { products: prods || [], suppliers: sups || [], movements: mvs || [] })
    progressDone()
  }, [sb])

  useEffect(() => {
    if (!profile) return
    ;(async () => {
      tenantId.current = profile.tenantId
      const hasFull = profile.allowedModules.includes('products')
      const hasView = profile.allowedModules.includes('products_view')
      setIsAdmin(profile.isAdmin)
      setViewOnly(!profile.isAdmin && !hasFull && hasView)
      await load()
      setIsLoading(false)
    })()
  }, [profile, load])

  // ── Stats ───────────────────────────────────────────────────────────────────

  const totalItems     = products.length
  const inventoryValue = products.reduce((s, p) => s + (p.sell_price || 0) * p.qty, 0)
  const lowStock       = products.filter(p => p.min_qty > 0 && p.qty <= p.min_qty && p.qty > 0).length
  const outOfStock     = products.filter(p => p.qty === 0).length
  const monthStart     = thisMonthStart()
  const monthSales     = movements.filter(m => m.movement_type === 'sale' && m.sold_date >= monthStart)
  const soldThisMonth  = monthSales.reduce((s, m) => s + Number(m.qty), 0)
  const revenueMonth   = monthSales.reduce((s, m) => {
    const p = products.find(x => x.id === m.product_id)
    return s + (p?.sell_price || 0) * Number(m.qty)
  }, 0)

  // ── Filtered products ───────────────────────────────────────────────────────

  const cats = [...new Set(products.map(p => p.category).filter(Boolean) as string[])].sort()

  // Duplicates view: same name or same barcode/SKU, merged group by group
  const [dupsOpen, setDupsOpen] = useState(false)
  const dupGroups = findProductDuplicates(products)

  async function mergeGroup(targetId: string, sourceIds: string[]): Promise<boolean> {
    const res = await fetch('/api/stock/merge', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'product', target_id: targetId, source_ids: sourceIds }),
    })
    const out = await res.json().catch(() => ({}))
    showToast(res.ok ? `מוזג ✓ (${sourceIds.length + 1} → 1)` : out.error ?? 'שגיאה במיזוג', res.ok ? 'success' : 'error')
    await load()
    return res.ok
  }

  const filtered = products.filter(p => {
    if (filterCat && p.category !== filterCat) return false
    if (filterStock === 'out' && p.qty !== 0) return false
    if (filterStock === 'low' && !(p.min_qty > 0 && p.qty <= p.min_qty && p.qty > 0)) return false
    if (search) {
      const hay = [p.name, p.category, p.sku, p.barcode, p.notes, p.unit].join(' ')
      if (!fuzzyIncludes(hay, search)) return false
    }
    return true
  })

  // ── Form helpers ─────────────────────────────────────────────────────────────

  function setF(k: keyof typeof emptyForm, v: string) { setForm(p => ({ ...p, [k]: v })) }
  function setFMulti(u: Partial<typeof emptyForm>) { setForm(p => ({ ...p, ...u })) }

  function openAdd() { setEditId(null); setForm(emptyForm); setFormOpen(true) }

  function openDuplicate(p: Product) {
    setEditId(null)
    setForm({
      name: p.name + ' (עותק)',
      sku: p.sku || '', barcode: p.barcode || '', category: p.category || '',
      unit: p.unit || 'יח׳', unit_qty: String(p.unit_qty ?? 1),
      buy_price: p.buy_price != null ? String(p.buy_price) : '',
      margin: p.margin ? String(p.margin) : '',
      sell_price: p.sell_price != null ? String(p.sell_price) : '',
      qty: '0', min_qty: String(p.min_qty ?? 0),
      supplier_id: p.supplier_id || '', notes: p.notes || '',
    })
    setFormOpen(true)
  }

  function openEdit(p: Product) {
    setEditId(p.id)
    setForm({
      name: p.name, sku: p.sku || '', barcode: p.barcode || '', category: p.category || '',
      unit: p.unit || 'יח׳', unit_qty: String(p.unit_qty ?? 1),
      buy_price: p.buy_price != null ? String(p.buy_price) : '',
      margin: p.margin ? String(p.margin) : '',
      sell_price: p.sell_price != null ? String(p.sell_price) : '',
      qty: String(p.qty ?? 0), min_qty: String(p.min_qty ?? 0),
      supplier_id: p.supplier_id || '', notes: p.notes || '',
    })
    setFormOpen(true)
  }

  // ── Save product (add/edit modal) ───────────────────────────────────────────

  async function saveForm() {
    if (!form.name.trim()) return showToast('יש להזין שם מוצר', 'error')
    const payload = {
      name: form.name.trim(), sku: form.sku.trim() || null,
      barcode: form.barcode.trim() || null,
      category: form.category.trim() || null, unit: form.unit,
      unit_qty: parseFloat(form.unit_qty) || 1,
      buy_price: form.buy_price !== '' ? parseFloat(form.buy_price) : null,
      margin: form.margin !== '' ? parseFloat(form.margin) : 0,
      sell_price: form.sell_price !== '' ? parseFloat(form.sell_price) : null,
      qty: parseInt(form.qty) || 0, min_qty: parseInt(form.min_qty) || 0,
      supplier_id: form.supplier_id || null, notes: form.notes.trim() || null,
    }
    if (editId) {
      const prevProducts = products
      setProducts(prev => prev.map(p => p.id === editId ? { ...p, ...payload } : p))
      setFormOpen(false); setEditId(null)
      const { error } = await sb.from('products').update(payload).eq('id', editId)
      if (error) {
        setProducts(prevProducts)
        setEditId(editId); setFormOpen(true)
        showToast('שגיאה בעדכון', 'error')
      } else {
        showToast('המוצר עודכן ✓', 'success')
      }
    } else {
      const { error } = await sb.from('products').insert({ tenant_id: tenantId.current, ...payload })
      if (error) return showToast('שגיאה בשמירה', 'error')
      showToast('המוצר נשמר ✓', 'success')
      setFormOpen(false); setEditId(null); await load()
    }
  }

  // ── ESC + per-row inline edit ────────────────────────────────────────────────

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (editingProductId) { setEditingProductId(null); setEditMap({}) }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [editingProductId])

  function enterEditForRow(id: string) {
    const p = products.find(x => x.id === id)
    if (!p) return
    setEditMap({ [id]: { ...p } })
    setEditingProductId(id)
  }

  function setCell(id: string, field: keyof Product, value: string | number) {
    setEditMap(prev => ({ ...prev, [id]: { ...prev[id], [field]: value } }))
  }

  async function saveRowEdit(id: string) {
    const p = products.find(x => x.id === id)
    const e = editMap[id]
    if (!p || !e) { setEditingProductId(null); return }
    const payload = {
      name: e.name, sku: (e.sku as string) || null, category: (e.category as string) || null,
      unit: e.unit, buy_price: (e.buy_price as number) || null,
      sell_price: (e.sell_price as number) || null,
      supplier_id: (e.supplier_id as string) || null, notes: (e.notes as string) || null,
    }
    setProducts(prev => prev.map(x => x.id === id ? { ...x, ...payload } as Product : x))
    const { error } = await sb.from('products').update(payload).eq('id', id)
    if (error) { await load(); showToast('שגיאה בעדכון', 'error') }
    else showToast('המוצר עודכן ✓', 'success')
    setEditingProductId(null)
    setEditMap({})
  }

  // ── Delete ──────────────────────────────────────────────────────────────────

  async function deleteProduct(p: Product) {
    const ok = await confirm({ msg: `למחוק את "${p.name}"?` })
    if (!ok) return
    setProducts(prev => prev.filter(x => x.id !== p.id))
    const { error } = await sb.from('products').delete().eq('id', p.id)
    if (error) {
      setProducts(prev => [p, ...prev])
      showToast('שגיאה במחיקה', 'error')
    } else {
      showToast('נמחק ✓', 'success')
    }
  }

  // ── Stock movement ──────────────────────────────────────────────────────────

  // ── Excel ────────────────────────────────────────────────────────────────────

  function exportExcel() {
    if (products.length === 0) return showToast('אין נתונים לייצוא', 'error')
    const headers = ['מק"ט', 'ברקוד', 'שם מוצר', 'קטגוריה', 'יחידה', 'מחיר קנייה', 'מחיר מכירה', '% רווח', 'כמות', 'מינימום', 'ספק', 'הערות']
    const rows = products.map(p => [
      p.sku || '', p.barcode || '', p.name, p.category || '', p.unit,
      p.buy_price ?? '', p.sell_price ?? '', p.margin || '',
      p.qty, p.min_qty,
      suppliers.find(s => s.id === p.supplier_id)?.name || '',
      p.notes || '',
    ])
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'מוצרים')
    XLSX.writeFile(wb, 'מלאי-מוצרים.xlsx')
    showToast('הקובץ יוצא ✓', 'success')
  }

  function importExcel(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async ev => {
      const wb   = XLSX.read(ev.target?.result, { type: 'array', raw: true })
      const ws   = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' }) as unknown[][]
      if (rows.length < 2) return showToast('הקובץ ריק', 'error')

      const txt  = (v: unknown) => { const t = String(v ?? '').trim(); return t || null }
      const num  = (v: unknown) => { const n = parseFloat(String(v ?? '').replace(/[^\d.-]/g, '')); return isNaN(n) ? null : n }
      const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase()
      const supplierByName = new Map(suppliers.map(s => [norm(s.name), s.id]))

      type Row = Omit<Product, 'id' | 'tenant_id' | 'created_at' | 'unit_qty'>
      const parsed: Row[] = rows.slice(1).filter(r => txt(r[2])).map(r => ({
        sku:         txt(r[0]),
        barcode:     txt(r[1]),
        name:        txt(r[2])!,
        category:    txt(r[3]),
        unit:        txt(r[4]) ?? 'יח׳',
        buy_price:   num(r[5]),
        sell_price:  num(r[6]),
        margin:      num(r[7]) ?? 0,
        qty:         Math.trunc(num(r[8]) ?? 0),
        min_qty:     Math.trunc(num(r[9]) ?? 0),
        supplier_id: txt(r[10]) ? (supplierByName.get(norm(txt(r[10]))) ?? null) : null,
        notes:       txt(r[11]),
      }))
      if (parsed.length === 0) return showToast('לא נמצאו שורות תקינות', 'error')

      // Match existing products: SKU → barcode → name. Same key twice in the file → last row wins.
      const bySku = new Map<string, Product>(), byBarcode = new Map<string, Product>(), byName = new Map<string, Product>()
      for (const p of products) {
        if (p.sku)     bySku.set(norm(p.sku), p)
        if (p.barcode) byBarcode.set(norm(p.barcode), p)
        byName.set(norm(p.name), p)
      }
      const keyOf = (r: Row) => r.sku ? 's:' + norm(r.sku) : r.barcode ? 'b:' + norm(r.barcode) : 'n:' + norm(r.name)
      const uniq = [...new Map(parsed.map(r => [keyOf(r), r])).values()]

      const fields: (keyof Row)[] = ['sku', 'barcode', 'name', 'category', 'unit', 'buy_price', 'sell_price', 'margin', 'qty', 'min_qty', 'supplier_id', 'notes']
      const same = (a: unknown, b: unknown) =>
        typeof a === 'number' || typeof b === 'number' ? Number(a ?? 0) === Number(b ?? 0) : (a ?? '') === (b ?? '')

      const inserts: (Row & { tenant_id: string })[] = []
      const updates: { id: string; patch: Partial<Row> }[] = []
      let unchanged = 0
      for (const r of uniq) {
        const ex = (r.sku && bySku.get(norm(r.sku))) || (r.barcode && byBarcode.get(norm(r.barcode))) || byName.get(norm(r.name))
        if (!ex) { inserts.push({ ...r, tenant_id: tenantId.current }); continue }
        const patch: Partial<Row> = {}
        for (const f of fields) {
          // empty supplier cell in the file = keep the current supplier
          if (f === 'supplier_id' && !r.supplier_id) continue
          if (!same(r[f], ex[f])) (patch as Record<string, unknown>)[f] = r[f]
        }
        if (Object.keys(patch).length) updates.push({ id: ex.id, patch })
        else unchanged++
      }

      if (inserts.length === 0 && updates.length === 0)
        return showToast(`אין שינויים (${unchanged} מוצרים זהים)`, 'success')

      progressStart()
      let failed = 0
      if (inserts.length) {
        const { error } = await sb.from('products').insert(inserts)
        if (error) { console.error('import insert', error); failed += inserts.length }
      }
      for (const u of updates) {
        const { error } = await sb.from('products').update(u.patch).eq('id', u.id)
        if (error) { console.error('import update', error); failed++ }
      }
      progressDone()
      showToast(
        `נוספו ${inserts.length} · עודכנו ${updates.length} · ללא שינוי ${unchanged}` + (failed ? ` · ${failed} נכשלו` : ''),
        failed ? 'error' : 'success',
      )
      await load()
    }
    reader.readAsArrayBuffer(file)
    e.target.value = ''
  }

  // ── Styles ──────────────────────────────────────────────────────────────────


  const cellInp: React.CSSProperties = {
    width: '100%', padding: '4px 6px', border: '1px solid var(--accent)',
    borderRadius: '6px', fontSize: '13px', background: '#eff6ff', color: 'var(--text)',
    boxSizing: 'border-box',
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  return (
    <div style={{ direction: 'rtl' }}>

      <PageHeader
        icon={<svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>}
        iconBg="linear-gradient(135deg,#ec4899,#f472b6)"
        iconShadow="#ec489944"
        title="מוצרים"
        subtitle={viewOnly ? 'מצב צפיה בלבד' : undefined}
        actions={!viewOnly ? <Button onClick={openAdd}>מוצר חדש</Button> : <Button variant="outline" onClick={() => setShowPricelist(true)}>מחירון</Button>}
      />

      {/* Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <StatCard label='סה"כ פריטים'     value={totalItems} />
        <StatCard label='שווי מלאי'        value={fmt(inventoryValue)} color='blue' />
        <StatCard label='מלאי נמוך'        value={lowStock}            color='orange' />
        <StatCard label='פריטים שאזלו'     value={outOfStock}          color='red' />
        <StatCard label="יח' נמכרו החודש" value={soldThisMonth} />
        <StatCard label='הכנסות החודש'     value={fmt(revenueMonth)}   color='blue' />
      </div>


      {/* ══════════ TAB: PRODUCTS ══════════ */}
      {tab === 'products' && (
        <>
          {/* Search always visible; filters open from "סינון"; secondary actions in ⋯ */}
          <FilterBar storageKey="products" search={search} onSearch={setSearch} placeholder="חיפוש שם / מק״ט / ברקוד..."
            chips={[
              ...(filterCat ? [{ key: 'c', label: filterCat, onRemove: () => setFilterCat('') }] : []),
              ...(filterStock ? [{ key: 's', label: filterStock === 'out' ? 'אזל' : 'מלאי נמוך', onRemove: () => setFilterStock('') }] : []),
            ]}
            onClearAll={() => { setSearch(''); setFilterCat(''); setFilterStock('') }}
            end={!viewOnly ? <>
              {dupGroups.length > 0 && (
                <Button variant="outline" onClick={() => setDupsOpen(true)} style={{ fontSize: '13px', borderColor: 'var(--warning)', color: '#92400e' }}>
                  🔁 {dupGroups.length} כפילויות
                </Button>
              )}
              <MoreMenu
                excel={{ onExport: exportExcel, onImport: importExcel }}
                actions={[
                  { key: 'price', label: 'מחירון', icon: '🖨️', onClick: () => setShowPricelist(true) },
                  { key: 'dups', label: `כפילויות${dupGroups.length ? ` (${dupGroups.length})` : ''}`, icon: '🔁', onClick: () => setDupsOpen(true) },
                ]}
              />
            </> : undefined}>
            <select className="form-input" aria-label="קטגוריה" style={{ width: 'auto', margin: 0 }} value={filterCat} onChange={e => setFilterCat(e.target.value)}>
              <option value=''>כל הקטגוריות</option>
              {cats.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select className="form-input" aria-label="מלאי" style={{ width: 'auto', margin: 0 }} value={filterStock} onChange={e => setFilterStock(e.target.value)}>
              <option value=''>כל המלאי</option>
              <option value='low'>מלאי נמוך</option>
              <option value='out'>אזל</option>
            </select>
          </FilterBar>

          {/* Products table */}
          <div className="products-table-wrap" style={{ background: 'var(--bg-card)', borderRadius: '12px', border: '1px solid var(--border)', overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', tableLayout: 'fixed' }}>
                <thead>
                  <tr style={{ background: 'var(--bg)', borderBottom: '2px solid var(--border)' }}>
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>מק&quot;ט</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>שם מוצר</th>
                    <th className="hide-mobile" style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>קטגוריה</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>יחידה</th>
                    {isAdmin && <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>מחיר קנייה</th>}
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>מחיר מכירה</th>
                    {isAdmin && <th className="hide-mobile" style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>% רווח</th>}
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>כמות</th>
                    <th style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>ספק</th>
                    <th className="hide-mobile" style={{ padding: '10px 8px', textAlign: 'right', fontWeight: 600, whiteSpace: 'nowrap', color: 'var(--text-muted)', fontSize: '12px' }}>הערות</th>
                    <th style={{ padding: '10px 8px', width: '36px' }}></th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <>
                      {[...Array(6)].map((_, i) => (
                        <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                          {[58, 150, 100, 52, 76, 76, 48, 72, 96, 110, 30].map((w, j) => (
                            <td key={j} style={{ padding: '11px 8px' }}>
                              <div className="shimmer" style={{ height: 13, width: w }} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </>
                  ) : filtered.length === 0 ? (
                    <tr><td colSpan={12} style={{ textAlign: 'center', padding: '48px', color: 'var(--text-muted)' }}>
                      <div style={{ fontSize: '36px', marginBottom: '8px' }}>📦</div>
                      <div>אין מוצרים</div>
                    </td></tr>
                  ) : filtered.map(p => {
                    const e = editMap[p.id] ?? p
                    const isLow = p.min_qty > 0 && p.qty <= p.min_qty && p.qty > 0
                    const isOut = p.qty === 0
                    const qtyColor = isOut ? 'var(--danger)' : isLow ? 'var(--warning)' : 'var(--primary)'
                    const qtyBg   = isOut ? '#fef2f2' : isLow ? '#fffbeb' : 'var(--success-soft)'
                    const marginPct = p.margin ? p.margin + '%'
                      : (p.buy_price && p.sell_price ? Math.round((p.sell_price / p.buy_price - 1) * 100) + '%' : '—')
                    const suppName = suppliers.find(s => s.id === p.supplier_id)?.name || '—'
                    const unitLabel = Number(p.unit_qty) > 1 ? `${p.unit_qty} ${p.unit}` : p.unit

                    const isEditing = editingProductId === p.id
                    return (
                      <tr key={p.id}
                        style={{ borderBottom: '1px solid var(--border)', background: isEditing ? '#fafeff' : undefined }}>
                        <td style={{ padding: '8px 8px', color: 'var(--text-muted)', fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {isEditing
                            ? <input style={cellInp} value={String(e.sku ?? '')} onChange={ev => setCell(p.id, 'sku', ev.target.value)} />
                            : p.sku || '—'}
                        </td>
                        <td style={{ padding: '8px 12px', fontWeight: 700, minWidth: isEditing ? '150px' : '120px', maxWidth: isEditing ? undefined : '220px', wordBreak: 'break-word', whiteSpace: isEditing ? undefined : 'normal' }}>
                          {isEditing
                            ? <input style={cellInp} value={String(e.name ?? '')} onChange={ev => setCell(p.id, 'name', ev.target.value)} />
                            : p.name}
                        </td>
                        <td className="hide-mobile" style={{ padding: '8px 12px', minWidth: isEditing ? '110px' : undefined, maxWidth: isEditing ? undefined : '120px', overflow: isEditing ? undefined : 'hidden', textOverflow: isEditing ? undefined : 'ellipsis', whiteSpace: isEditing ? undefined : 'nowrap' }}
                            title={isEditing ? undefined : (p.category || undefined)}>
                          {isEditing
                            ? <input style={cellInp} value={String(e.category ?? '')} onChange={ev => setCell(p.id, 'category', ev.target.value)} list="cat-list-inline" />
                            : <span style={{ color: 'var(--text-muted)' }}>{p.category || '—'}</span>}
                        </td>
                        <td style={{ padding: '8px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {isEditing
                            ? <select style={cellInp} value={String(e.unit ?? 'יח׳')} onChange={ev => setCell(p.id, 'unit', ev.target.value)}>
                                {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                              </select>
                            : unitLabel}
                        </td>
                        {isAdmin && <td style={{ padding: '8px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {isEditing
                            ? <input style={cellInp} type="number" value={String(e.buy_price ?? '')} onChange={ev => setCell(p.id, 'buy_price', parseFloat(ev.target.value) || 0)} />
                            : p.buy_price ? (
                              <><div>{fmtPrice(p.buy_price)}</div>
                              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{(p.buy_price * 1.18).toFixed(2)} עם מע&quot;מ</div></>
                            ) : '—'}
                        </td>}
                        <td style={{ padding: '8px 12px', fontWeight: 700, color: 'var(--primary)', minWidth: isEditing ? '90px' : undefined }}>
                          {isEditing
                            ? <input style={cellInp} type="number" value={String(e.sell_price ?? '')} onChange={ev => setCell(p.id, 'sell_price', parseFloat(ev.target.value) || 0)} />
                            : fmtPrice(p.sell_price)}
                        </td>
                        {isAdmin && <td className="hide-mobile" style={{ padding: '8px 12px', color: 'var(--text-muted)' }}>{marginPct}</td>}
                        <td style={{ padding: '8px 12px' }}>
                          <span style={{ background: qtyBg, color: qtyColor, borderRadius: '6px', padding: '3px 8px', fontWeight: 600, fontSize: '12px', whiteSpace: 'nowrap' }}>
                            {isOut ? 'אזל' : `${p.qty} ${Number(p.unit_qty) > 1 ? 'יח׳' : p.unit}`}
                          </span>
                        </td>
                        <td style={{ padding: '8px 8px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            title={isEditing ? undefined : (suppName !== '—' ? suppName : undefined)}>
                          {isEditing
                            ? <select style={cellInp} value={String(e.supplier_id ?? '')} onChange={ev => setCell(p.id, 'supplier_id', ev.target.value)}>
                                <option value=''>—</option>
                                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                              </select>
                            : suppName}
                        </td>
                        <td className="hide-mobile" style={{ padding: '8px 12px', color: 'var(--text-muted)', maxWidth: isEditing ? undefined : '130px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: isEditing ? undefined : 'nowrap', minWidth: isEditing ? '120px' : undefined }}>
                          {isEditing
                            ? <input style={cellInp} value={String(e.notes ?? '')} onChange={ev => setCell(p.id, 'notes', ev.target.value)} />
                            : p.notes || '—'}
                        </td>
                        <td style={{ padding: '8px 8px', textAlign: 'center' }}>
                          {isEditing ? (
                            <div style={{ display: 'flex', gap: '4px', justifyContent: 'center' }}>
                              <button onClick={() => saveRowEdit(p.id)} title="שמור" style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '14px' }}>💾</button>
                              <button onClick={() => { setEditingProductId(null); setEditMap({}) }} title="ביטול" style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: '14px', color: 'var(--text-muted)' }}>✕</button>
                            </div>
                          ) : (
                            <RowActionsMenu actions={[
                              ...(!viewOnly ? [{ key: 'quick', label: 'עריכה מהירה', icon: '⚡', onClick: () => enterEditForRow(p.id) }] : []),
                              { key: 'edit', label: 'ערוך', icon: '✏️', onClick: () => openEdit(p) },
                              { key: 'dup', label: 'שכפל', icon: '📋', onClick: () => openDuplicate(p) },
                              { key: 'delete', label: 'מחק', icon: '🗑', danger: true, onClick: () => deleteProduct(p) },
                            ]} />
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <datalist id="cat-list-inline">{cats.map(c => <option key={c} value={c} />)}</datalist>
            </div>
          </div>
        </>
      )}


      {/* ── Add / Edit Modal ── */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)}
        title={editId ? '✏️ עריכת מוצר' : '➕ הוספת מוצר'} maxWidth={640}
        footer={<>
          <Button variant="secondary" onClick={() => setFormOpen(false)}>ביטול</Button>
          <Button onClick={saveForm}>{editId ? 'שמור שינויים' : 'שמור מוצר'}</Button>
        </>}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', direction: 'rtl' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">שם מוצר <span style={{ color: 'var(--danger)' }}>*</span></label>
            <input className="form-input" value={form.name} onChange={e => setF('name', e.target.value)} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">קטגוריה</label>
            <input className="form-input" value={form.category} onChange={e => setF('category', e.target.value)} list="cat-list" />
            <datalist id="cat-list">{cats.map(c => <option key={c} value={c} />)}</datalist>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">יחידה</label>
            <select className="form-input" value={form.unit} onChange={e => setF('unit', e.target.value)}>
              {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">כמות ליחידה</label>
            <input className="form-input" type="number" value={form.unit_qty} onChange={e => setF('unit_qty', e.target.value)} min="0.01" step="0.01" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">מחיר קנייה (₪ לפני מע&quot;מ)</label>
            <input className="form-input" type="number" value={form.buy_price} min="0" step="0.01" placeholder="0.00"
              onChange={e => {
                const updates: Partial<typeof emptyForm> = { buy_price: e.target.value }
                if (form.margin && parseFloat(e.target.value) > 0)
                  updates.sell_price = (parseFloat(e.target.value) * (1 + parseFloat(form.margin) / 100)).toFixed(2)
                setFMulti(updates)
              }} />
            {form.buy_price && !isNaN(parseFloat(form.buy_price)) && (
              <span style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px' }}>
                כולל מע&quot;מ: ₪{(parseFloat(form.buy_price) * 1.18).toFixed(2)}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">% רווח</label>
            <input className="form-input" type="number" value={form.margin} min="0" step="1" placeholder="20"
              onChange={e => {
                const updates: Partial<typeof emptyForm> = { margin: e.target.value }
                if (form.buy_price && parseFloat(form.buy_price) > 0)
                  updates.sell_price = (parseFloat(form.buy_price) * (1 + parseFloat(e.target.value) / 100)).toFixed(2)
                setFMulti(updates)
              }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">מחיר מכירה (₪)</label>
            <input className="form-input" type="number" value={form.sell_price} onChange={e => setF('sell_price', e.target.value)} min="0" step="0.01" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">כמות במלאי</label>
            <input className="form-input" type="number" value={form.qty} onChange={e => setF('qty', e.target.value)} min="0" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">כמות מינימום</label>
            <input className="form-input" type="number" value={form.min_qty} onChange={e => setF('min_qty', e.target.value)} min="0" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">ספק</label>
            <select className="form-input" value={form.supplier_id} onChange={e => setF('supplier_id', e.target.value)}>
              <option value=''>— ללא ספק —</option>
              {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">מק״ט</label>
            <input className="form-input" value={form.sku} onChange={e => setF('sku', e.target.value)} placeholder="קוד פנימי" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <label className="form-label">ברקוד</label>
            <input className="form-input" value={form.barcode} onChange={e => setF('barcode', e.target.value)} placeholder="סרוק או הקלד ברקוד" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gridColumn: '1 / -1' }}>
            <label className="form-label">הערות</label>
            <input className="form-input" value={form.notes} onChange={e => setF('notes', e.target.value)} />
          </div>
        </div>
      </Modal>

      <DuplicatesModal<Product>
        open={dupsOpen} onClose={() => setDupsOpen(false)} title="🔁 כפילויות מוצרים"
        groups={dupGroups} keeperOf={pickKeeper} onMerge={mergeGroup}
        columns={[
          { label: 'שם', render: p => p.name },
          { label: 'קטגוריה', render: p => p.category || '—' },
          ...(isAdmin ? [{ label: 'מחיר קנייה', render: (p: Product) => p.buy_price ? `₪${p.buy_price}` : '—' }] : []),
          { label: 'מחיר מכירה', render: p => p.sell_price ? `₪${p.sell_price}` : <span style={{ color: 'var(--danger)' }}>חסר</span> },
          { label: 'מק״ט', render: p => p.sku || '—' },
          { label: 'ברקוד', render: p => p.barcode || '—' },
          { label: 'כמות', render: p => p.qty },
          { label: 'נוצר', render: p => p.created_at?.slice(0, 10) },
        ]}
      />

      {/* ── Price List Overlay ─────────────────────────────────────────────── */}
      {showPricelist && (
        <PriceListOverlay products={products} onClose={() => setShowPricelist(false)} />
      )}
    </div>
  )
}

// ── Price List ──────────────────────────────────────────────────────────────────

function buildPricelistHtml(products: Product[]): string {
  const today = new Date().toLocaleDateString('he-IL', { year: 'numeric', month: 'long', day: 'numeric' })
  const grouped = products
    .filter(p => (p.sell_price ?? 0) > 0)
    .reduce<Record<string, Product[]>>((acc, p) => {
      const cat = p.category || 'כללי'
      if (!acc[cat]) acc[cat] = []
      acc[cat].push(p)
      return acc
    }, {})
  const cats = Object.keys(grouped).sort((a, b) =>
    a === 'כללי' ? 1 : b === 'כללי' ? -1 : a.localeCompare(b, 'he')
  )
  const total = products.filter(p => (p.sell_price ?? 0) > 0).length

  const catsHtml = cats.map(cat => {
    const rows = grouped[cat].map((p, i) => `
      <tr style="background:${i % 2 === 0 ? '#fff' : '#f8fafc'}">
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9">${p.name}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;color:#64748b;font-family:monospace">${p.sku || '—'}</td>
        <td style="padding:7px 10px;border-bottom:1px solid #f1f5f9;font-weight:700;color:#1a2a6c;text-align:left">
          ₪${Number(p.sell_price).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </td>
      </tr>`).join('')
    return `
      <div style="margin-bottom:20px;break-inside:avoid;page-break-inside:avoid">
        <div style="background:#1a2a6c;color:#fff;padding:6px 12px;border-radius:6px;font-weight:700;font-size:13px;margin-bottom:8px">${cat}</div>
        <table style="width:100%;border-collapse:collapse;font-size:13px">
          <thead>
            <tr style="background:#f8fafc">
              <th style="padding:7px 10px;text-align:right;font-weight:700;border-bottom:2px solid #e2e8f0;font-size:12px;color:#475569">שם המוצר</th>
              <th style="padding:7px 10px;text-align:right;font-weight:700;border-bottom:2px solid #e2e8f0;font-size:12px;color:#475569;width:130px">מקט</th>
              <th style="padding:7px 10px;text-align:left;font-weight:700;border-bottom:2px solid #e2e8f0;font-size:12px;color:#475569;width:110px">מחיר מכירה</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`
  }).join('')

  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="UTF-8">
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  @page{size:A4 portrait;margin:15mm}
  body{font-family:Arial,'Heebo',sans-serif;direction:rtl;background:#fff;color:#111;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  table{break-inside:auto}
  thead{display:table-header-group}
  tr{break-inside:avoid;page-break-inside:avoid}
</style>
</head>
<body>
<div style="text-align:center;margin-bottom:24px;border-bottom:2px solid #1a2a6c;padding-bottom:14px">
  <h1 style="font-size:22px;font-weight:800;color:#1a2a6c;margin:0 0 4px">מחירון מוצרים</h1>
  <div style="font-size:12px;color:#64748b">תאריך הפקה: ${today}</div>
</div>
${catsHtml}
<div style="margin-top:24px;border-top:1px solid #e2e8f0;padding-top:12px;text-align:center;font-size:11px;color:#94a3b8">
  ${total} מוצרים · המחירים כוללים מע"מ
</div>
<script>window.onload=function(){window.print()}<\/script>
</body></html>`
}

function PriceListOverlay({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const today = new Date().toLocaleDateString('he-IL', { year: 'numeric', month: 'long', day: 'numeric' })

  const grouped = products
    .filter(p => (p.sell_price ?? 0) > 0)
    .reduce<Record<string, Product[]>>((acc, p) => {
      const cat = p.category || 'כללי'
      if (!acc[cat]) acc[cat] = []
      acc[cat].push(p)
      return acc
    }, {})
  const cats = Object.keys(grouped).sort((a, b) =>
    a === 'כללי' ? 1 : b === 'כללי' ? -1 : a.localeCompare(b, 'he')
  )

  function doPrint() {
    printHtml(buildPricelistHtml(products))
  }

  return (
    <>
      {/* Backdrop */}
      <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 400 }} />

      {/* Panel */}
      <div style={{
        position: 'fixed', top: '40px', left: '50%', transform: 'translateX(-50%)',
        width: 'min(800px, 95vw)', maxHeight: 'calc(100vh - 80px)',
        background: '#fff', borderRadius: '16px', boxShadow: '0 20px 60px rgba(0,0,0,.25)',
        zIndex: 401, overflowY: 'auto', direction: 'rtl',
      }}>
        {/* Toolbar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid #e2e8f0', position: 'sticky', top: 0, background: '#fff', zIndex: 1 }}>
          <span style={{ fontWeight: 700, fontSize: '16px' }}>מחירון מוצרים</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={doPrint}
              style={{ padding: '8px 20px', background: 'var(--primary)', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 700, fontSize: '13px', cursor: 'pointer', fontFamily: 'inherit' }}
            >
              הדפס / שמור PDF
            </button>
            <button onClick={onClose} style={{ padding: '8px 14px', border: '1px solid #e2e8f0', borderRadius: '8px', background: 'transparent', cursor: 'pointer', fontSize: '13px' }}>✕</button>
          </div>
        </div>

        {/* Preview content */}
        <div style={{ padding: '24px 28px' }}>
          <div style={{ textAlign: 'center', marginBottom: '24px', borderBottom: '2px solid #1a2a6c', paddingBottom: '14px' }}>
            <h1 style={{ fontSize: '22px', fontWeight: 800, color: '#1a2a6c', margin: '0 0 4px' }}>מחירון מוצרים</h1>
            <div style={{ fontSize: '12px', color: '#64748b' }}>תאריך הפקה: {today}</div>
          </div>

          {cats.map(cat => (
            <div key={cat} style={{ marginBottom: '24px' }}>
              <div style={{ background: '#1a2a6c', color: '#fff', padding: '6px 12px', borderRadius: '6px', fontWeight: 700, fontSize: '13px', marginBottom: '8px' }}>
                {cat}
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                <thead>
                  <tr style={{ background: '#f8fafc' }}>
                    <th style={thSt}>שם המוצר</th>
                    <th style={{ ...thSt, width: '130px' }}>מקט</th>
                    <th style={{ ...thSt, width: '110px', textAlign: 'left' }}>מחיר מכירה</th>
                  </tr>
                </thead>
                <tbody>
                  {grouped[cat].map((p, i) => (
                    <tr key={p.id} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}>
                      <td style={tdSt}>{p.name}</td>
                      <td style={{ ...tdSt, color: '#64748b', fontFamily: 'monospace' }}>{p.sku || '—'}</td>
                      <td style={{ ...tdSt, fontWeight: 700, color: '#1a2a6c', textAlign: 'left' }}>
                        ₪{Number(p.sell_price).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {cats.length === 0 && (
            <div style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>אין מוצרים עם מחיר מכירה</div>
          )}

          <div style={{ marginTop: '24px', borderTop: '1px solid #e2e8f0', paddingTop: '12px', textAlign: 'center', fontSize: '11px', color: '#94a3b8' }}>
            {products.filter(p => (p.sell_price ?? 0) > 0).length} מוצרים · המחירים כוללים מע&quot;מ
          </div>
        </div>
      </div>
    </>
  )
}

const thSt: React.CSSProperties = {
  padding: '7px 10px', textAlign: 'right', fontWeight: 700,
  borderBottom: '2px solid #e2e8f0', fontSize: '12px', color: '#475569',
}
const tdSt: React.CSSProperties = {
  padding: '7px 10px', borderBottom: '1px solid #f1f5f9',
}

// ── Stat Card ──────────────────────────────────────────────────────────────────

function StatCard({ label, value, color }: { label: string; value: string | number; color?: 'blue' | 'orange' | 'red' }) {
  const colors = { blue: 'var(--accent)', orange: 'var(--warning)', red: 'var(--danger)' }
  const bgs    = { blue: '#eff6ff',       orange: '#fffbeb',        red: '#fef2f2' }
  return (
    <div style={{ background: color ? bgs[color] : 'var(--success-soft)', borderRadius: '10px', padding: '14px', textAlign: 'center' }}>
      <div style={{ fontSize: '20px', fontWeight: 900, color: color ? colors[color] : 'var(--primary)' }}>{value}</div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{label}</div>
    </div>
  )
}
