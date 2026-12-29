// Garages that refer customers with a numbered front-alignment form (table front_partners).

export interface FrontPartner {
  id: string
  name: string
  logo: string | null
  price_regular: number
  price_deal: number
  is_active: boolean
}

/** Part of the image to keep, as fractions of its size. */
export interface Crop { x: number; y: number; w: number; h: number }
export const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 }

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { throw new Error('לא הצלחנו לקרוא את התמונה. נסו קובץ PNG או JPG') }
  return img
}

/** The cropped image on a canvas, at most `max` px on its long side. */
function draw(img: HTMLImageElement, crop: Crop, max: number) {
  const iw = img.naturalWidth || 900, ih = img.naturalHeight || 600   // an SVG may have no size of its own
  const w = iw * crop.w, h = ih * crop.h
  const k = Math.min(1, max / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  // Scaled as a whole and shifted: works for an SVG without a size too
  ctx.drawImage(img, -iw * crop.x * k, -ih * crop.y * k, iw * k, ih * k)
  return { c, ctx, px: ctx.getImageData(0, 0, c.width, c.height) }
}

/** An uploaded file → PNG data URL to edit from: full colour, larger than print size so a crop stays sharp. */
export async function readLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try { return draw(await loadImage(url), FULL, 2400).c.toDataURL('image/png') } finally { URL.revokeObjectURL(url) }
}

/** Cropped, black & white logo at print size (PNG data URL). The darkest shade becomes black, so a pale colour still prints well. */
export async function bwLogo(src: string, crop: Crop = FULL): Promise<string> {
  const { c, ctx, px } = draw(await loadImage(src), crop, 900)
  const d = px.data, hist = new Array<number>(256).fill(0)
  let n = 0
  for (let i = 0; i < d.length; i += 4) {
    const l = Math.round(d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114)
    d[i] = d[i + 1] = d[i + 2] = l
    if (d[i + 3] > 200 && l < 245) { hist[l]++; n++ }
  }
  let dark = 0
  for (let seen = 0; n && dark < 200; dark++) { seen += hist[dark]; if (seen > n * .01) break }
  const k = n ? 255 / (255 - dark) : 1
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - (255 - d[i]) * k
  ctx.putImageData(px, 0, 0)
  return c.toDataURL('image/png')
}

/** The area without the empty margins (transparent, white, or the colour of the corner). */
export async function trimCrop(src: string): Promise<Crop> {
  const { c, px } = draw(await loadImage(src), FULL, 600)
  const d = px.data, W = c.width, H = c.height
  const near = (i: number, r: number, g: number, b: number) => Math.abs(d[i] - r) + Math.abs(d[i + 1] - g) + Math.abs(d[i + 2] - b) < 60
  const clear = d[3] < 25
  const blank = (i: number) => d[i + 3] < 25 || (clear ? near(i, 255, 255, 255) : near(i, d[0], d[1], d[2]))
  let x0 = W, y0 = H, x1 = -1, y1 = -1
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!blank((y * W + x) * 4)) {
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  if (x1 < 0) return FULL
  // One pixel of slack: the scan runs on a reduced image
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(W, x1 + 2); y1 = Math.min(H, y1 + 2)
  return { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H }
}
