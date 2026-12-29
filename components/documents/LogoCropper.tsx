'use client'

// Crop a logo by dragging over the part to keep; everything outside is dimmed.

import { useRef, useState } from 'react'
import type { Crop } from '@/lib/forms/frontPartners'

const clamp = (n: number) => Math.min(1, Math.max(0, n))

export default function LogoCropper({ src, crop, onCrop }: { src: string; crop: Crop; onCrop: (c: Crop) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const [drag, setDrag] = useState<Crop | null>(null)
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  const c = drag ?? crop

  function end() {
    start.current = null
    setDrag(null)
    if (!drag || drag.w < .03 || drag.h < .03) return   // a tap, not a selection
    onCrop(drag)
    box.current?.dispatchEvent(new Event('input', { bubbles: true }))   // the window now has unsaved changes
  }

  return (
    <div style={{ display: 'flex', justifyContent: 'center', border: '1px solid var(--border)', borderRadius: 8, background: '#fff', padding: 8 }}>
      <div ref={box} aria-label="גרירה על הלוגו לבחירת האזור שיישאר" role="group"
        style={{ position: 'relative', overflow: 'hidden', cursor: 'crosshair', touchAction: 'none', userSelect: 'none', direction: 'ltr', lineHeight: 0 }}
        onPointerDown={e => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e) }}
        onPointerMove={e => {
          const s = start.current
          if (!s) return
          const p = at(e)
          setDrag({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) })
        }}
        onPointerUp={end} onPointerCancel={() => { start.current = null; setDrag(null) }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="הלוגו המלא" draggable={false} style={{ maxWidth: '100%', maxHeight: 220 }} />
        <div style={{ position: 'absolute', left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${c.h * 100}%`, outline: '2px dashed var(--primary)', outlineOffset: -2, boxShadow: '0 0 0 9999px rgba(9,12,23,.45)', pointerEvents: 'none' }} />
      </div>
    </div>
  )
}
