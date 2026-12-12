'use client'

import { useState } from 'react'

// Botones para marcar talles o colores con un toque (y "+ Otro" para
// escribir uno que no está). Trabaja sobre el mismo texto "S, M, L" que
// guarda el formulario de Vender.
export default function ElegirVariantes({ titulo, ayuda, opciones, valor, onCambio }: { titulo: string; ayuda?: string; opciones: string[]; valor: string; onCambio: (v: string) => void }) {
  const elegidos = valor.split(',').map((x) => x.trim()).filter(Boolean)
  const [otro, setOtro] = useState('')
  const tiene = (o: string) => elegidos.some((e) => e.toLowerCase() === o.toLowerCase())
  const alternar = (o: string) => onCambio((tiene(o) ? elegidos.filter((e) => e.toLowerCase() !== o.toLowerCase()) : [...elegidos, o]).join(', '))
  const extras = elegidos.filter((e) => !opciones.some((o) => o.toLowerCase() === e.toLowerCase()))
  const agregarOtro = () => {
    const v = otro.trim()
    if (v && !tiene(v)) onCambio([...elegidos, v].join(', '))
    setOtro('')
  }
  return (
    <div className="mb-4">
      <div className="font-body text-sm font-semibold text-ink">{titulo}</div>
      {ayuda && <div className="font-body text-[11px] text-inksoft mb-1.5">{ayuda}</div>}
      <div className="flex flex-wrap gap-1.5">
        {[...opciones, ...extras].map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => alternar(o)}
            aria-pressed={tiene(o)}
            className={`min-w-[44px] px-3 py-2 rounded-lg border font-body text-sm ${tiene(o) ? 'border-maroon bg-maroonsoft text-maroon font-semibold' : 'border-line bg-panel text-ink'}`}
          >
            {o}
          </button>
        ))}
        <span className="inline-flex">
          <input
            value={otro}
            onChange={(e) => setOtro(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarOtro() } }}
            placeholder="+ Otro"
            className="w-24 px-2.5 py-2 rounded-l-lg border border-line font-body text-sm"
          />
          <button type="button" onClick={agregarOtro} className="px-2.5 rounded-r-lg border border-l-0 border-line bg-panelalt font-body text-sm">OK</button>
        </span>
      </div>
    </div>
  )
}
