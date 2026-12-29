// Garages that refer customers with a numbered front-alignment form (table front_partners).

export interface FrontPartner {
  id: string
  name: string
  logo: string | null
  price_regular: number
  price_deal: number
  is_active: boolean
}

/** Shrinks a logo to print size and returns a PNG data URL (keeps transparency). */
export async function logoDataUrl(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    try { await img.decode() } catch { throw new Error('לא הצלחנו לקרוא את התמונה. נסו קובץ PNG או JPG') }
    const w = img.naturalWidth || 900, h = img.naturalHeight || 600   // an SVG may have no size of its own
    const k = Math.min(1, 900 / Math.max(w, h))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/png')
  } finally { URL.revokeObjectURL(url) }
}
