// הפניה לכיוון פרונט (אוטו ליין × a referring garage): two numbered A5 forms per A4-landscape sheet.
// The design is the business's own file — it carries both logos, so no letterhead is added.
// Numbers are never handed out twice: the last one lives in a single `documents` row per tenant.

import QRCode from 'qrcode'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { FrontPartner } from './frontPartners'

export const MAX_NUMBER = 9999
export const MAX_BATCH = 500
export const formNo = (n: number) => String(n).padStart(4, '0')

const CSS = `
@font-face{font-family:HeeboFront;src:url(/forms/heebo-front.ttf);font-weight:100 900}
@page{size:297mm 210mm;margin:0}*{box-sizing:border-box;margin:0}
.pg{width:148.5mm;height:210mm;padding:10mm 11mm 7mm;font:400 11pt HeeboFront;color:#000;display:flex;flex-direction:column;-webkit-print-color-adjust:exact}
.logos{display:flex;justify-content:space-between;align-items:center;height:21mm}
.logos img{display:block}
h1{font-size:25pt;font-weight:800;line-height:1.1;color:#000;margin-top:5mm}
.sub{font-size:13pt;font-weight:500;margin-top:1mm}
.price{display:flex;justify-content:space-between;align-items:center;background:#000;color:#fff;border-radius:3mm;padding:2mm 6mm;margin-top:5mm}
.price .t{font-size:13pt;font-weight:500}.price .n{display:flex;align-items:baseline;gap:4mm}
.price b{font-size:29pt;font-weight:800;line-height:1.1;color:#f7e23c}.price s{font-size:14pt}
.row{display:flex;gap:7mm;margin-top:5mm}.f{flex:1;display:flex;align-items:flex-end;gap:2mm;font-weight:600;white-space:nowrap}
.f i{flex:1;border-bottom:.3mm solid #000;height:7mm}
.plate{display:flex;align-items:center;justify-content:space-between;margin-top:5.5mm;font-weight:700;font-size:14pt}
.p{direction:ltr;width:98mm;height:18mm;border:.5mm solid #000;border-radius:2mm;display:flex;overflow:hidden;background:#f7e23c}.p em{font-style:normal;flex:1}.p em.d{flex:0 0 4mm;text-align:center}
.p u{width:9mm;background:#000;color:#fff;font-size:9pt;text-decoration:none;display:flex;align-items:flex-end;justify-content:center;padding-bottom:1mm}.p span{flex:1;display:flex;align-items:center;justify-content:space-evenly;font-size:20pt}
.sign{margin-top:auto;border:.4mm solid #000;border-radius:3mm;padding:3.5mm 5mm 4mm}
.sign h2{font-size:12pt;font-weight:700}.sign .in{display:flex;gap:7mm;align-items:stretch;margin-top:1mm}
.sign .l{flex:1}.sign .l .f{margin-top:5mm}
.stamp{width:46mm;height:26mm;border:.3mm dashed #666;border-radius:2mm;text-align:center;font-size:9pt;color:#444;padding-top:1mm}
.note{font-size:9.5pt;margin-top:3mm}
.foot{margin-top:2.5mm;padding-top:2.5mm;border-top:.7mm solid #f2dd3b;display:flex;justify-content:space-between;font-size:11pt;font-weight:600}
body{width:297mm;height:210mm;display:flex;direction:ltr}.pg{direction:rtl}.pg+.pg{border-left:.2mm dashed #999}
.price{background:#fff;color:#000;border:.7mm solid #000}.price b{color:#000}.p{background:#fff}.foot{border-top-color:#000}
.sheet{width:297mm;height:210mm;display:flex;break-after:page}.sheet:last-child{break-after:auto}body{display:block;height:auto}.hd{display:flex;justify-content:space-between;align-items:flex-start}.no{direction:ltr;margin-top:6mm;font-size:17pt;font-weight:700}
.pg{flex:none}.pg.empty{border:0}.pname{max-width:58mm;font-size:18pt;font-weight:800;line-height:1.1}
.foot{align-items:center;line-height:1.45}.foot .waze{font-weight:800;font-size:12.5pt}.foot .q{display:flex;align-items:center;gap:3mm;text-align:left;line-height:1.25}.foot .q svg{width:20mm;height:20mm}`

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const WAZE_NAME = 'אוטו ליין בית שמש'

/** Where the barcode leads: the Waze link from the settings, or a Waze search for the name on the form. */
const wazeLink = (saved: unknown) => typeof saved === 'string' && /^https:\/\/([\w-]+\.)*waze\.com\//.test(saved.trim())
  ? saved.trim() : `https://waze.com/ul?q=${encodeURIComponent(WAZE_NAME)}&navigate=yes`

/** The barcode, once per document; every form points at it with <use>. */
function qrSprite(text: string) {
  const { size, data } = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules
  let d = ''
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (data[y * size + x]) d += `M${x} ${y}h1v1h-1z`
  return `<svg width="0" height="0" style="position:absolute"><symbol id="waze-qr" viewBox="0 0 ${size} ${size}"><path d="${d}" shape-rendering="crispEdges"/></symbol></svg>`
}

export type FormPartner = Pick<FrontPartner, 'name' | 'logo' | 'price_regular' | 'price_deal'>

const formHtml = (no: string, p: FormPartner, name = esc(p.name)) => `<div class="pg">
<div class="logos"><img src="/forms/front-autoline.png" alt="אוטו ליין" style="width:47mm">${p.logo
  ? `<img src="${esc(p.logo)}" alt="${name}" style="height:21mm;max-width:58mm;object-fit:contain;object-position:left">`
  : `<b class="pname">${name}</b>`}</div>
<div class="hd"><h1>הפניה לכיוון פרונט</h1><div class="no">№ ${no}</div></div><div class="sub">מחיר מיוחד ללקוחות ${name}</div>
<div class="price"><span class="t">כיוון פרונט באוטו ליין</span><span class="n">${Number(p.price_regular) > Number(p.price_deal) ? `<s>${Number(p.price_regular)} ₪</s>` : ''}<b>${Number(p.price_deal)} ₪</b></span></div>
<div class="plate">מס׳ רכב<div class="p"><u>IL</u><span><em></em><em class="d">-</em><em></em><em class="d">-</em><em></em></span></div></div>
<div class="row"><div class="f">שם הלקוח<i></i></div><div class="f">טלפון<i></i></div></div>
<div class="row"><div class="f">סוג רכב<i></i></div><div class="f">תאריך<i></i></div></div>
<div class="sign"><h2>אישור ${name}</h2><div class="in"><div class="l"><div class="f">שם הנציג<i></i></div><div class="f">חתימה<i></i></div></div><div class="stamp">חותמת</div></div></div>
<div class="note">ההנחה תינתן בהצגת טופס זה עם חתימה וחותמת של ${name}.</div>
<div class="foot"><div><div class="waze">חפשו בוויז: ${WAZE_NAME}</div><div>שד׳ יגאל אלון 34, בית שמש</div><div>טלפון / וואטסאפ: <bdi dir="ltr">02-5797754</bdi></div></div><div class="q">סרקו<br>לניווט<svg><use href="#waze-qr"/></svg></div></div>
</div>`

/** [left, right] numbers of each sheet (left = null when the count is odd). `stack` orders the
 *  sheets so that after one cut, the right pile followed by the left pile runs in sequence. */
export function sheetPairs(from: number, count: number, stack: boolean): [number | null, number][] {
  const sheets = Math.ceil(count / 2), to = from + count - 1
  return Array.from({ length: sheets }, (_, i) => {
    const right = stack ? from + i : from + 2 * i
    const left = stack ? right + sheets : right + 1
    return [left <= to ? left : null, right]
  })
}

/** partner.logo is repeated on every form — for a big batch pass a short URL, not a data URL. */
export function frontReferralHtml(from: number, count: number, stack: boolean, partner: FormPartner, wazeUrl?: unknown) {
  const sheets = sheetPairs(from, count, stack).map(([l, r]) =>
    `<div class="sheet">${l === null ? '<div class="pg empty"></div>' : formHtml(formNo(l), partner)}${formHtml(formNo(r), partner)}</div>`).join('')
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>הפניה לכיוון פרונט</title><style>${CSS}</style></head><body>${qrSprite(wazeLink(wazeUrl))}${sheets}</body></html>`
}

// ── Running number ────────────────────────────────────────────────────────────

const TYPE = 'front_referral_counter'
export interface FrontCounter { last: number; from: number; at: string; partner?: string }

export async function loadCounter(sb: SupabaseClient, tenantId: string): Promise<FrontCounter | null> {
  const { data, error } = await sb.from('documents').select('content')
    .eq('id', tenantId).eq('tenant_id', tenantId).eq('type', TYPE).maybeSingle()
  if (error) throw error
  return (data?.content as FrontCounter | undefined) ?? null
}

/** Claims from…from+count-1 before printing. Returns null when the numbers were already taken
 *  (e.g. another computer printed meanwhile); throws on a database error. */
export async function reserveNumbers(sb: SupabaseClient, tenantId: string, from: number, count: number, partner: string): Promise<FrontCounter | null> {
  const cur = await loadCounter(sb, tenantId)
  if (cur && from <= cur.last) return null
  const next: FrontCounter = { last: from + count - 1, from, at: new Date().toISOString(), partner }
  if (!cur) {
    // Row id = tenant id, so two computers racing on the first print can't both create it
    const { error } = await sb.from('documents')
      .insert({ id: tenantId, tenant_id: tenantId, name: 'מונה הפניות לפרונט', type: TYPE, content: next })
    if (error?.code === '23505') return null
    if (error) throw error
    return next
  }
  // Succeeds only if the counter is still what we just read
  const { data, error } = await sb.from('documents').update({ content: next })
    .eq('id', tenantId).eq('type', TYPE).eq('content->>last', String(cur.last)).select('id')
  if (error) throw error
  return data?.length ? next : null
}
