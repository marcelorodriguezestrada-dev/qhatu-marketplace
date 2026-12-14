'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/lib/auth'
import { ESTILOS_VIDEO, REDES_VIDEO } from '@/lib/guionesVideoOpciones'

// Vender → Marketing → "🎬 Guiones para videos virales": elegís productos,
// red y estilo; la IA arma 3 guiones escena por escena (ver /api/marketing/guiones).

type Escena = { segundos: string; toma: string; textoPantalla: string; voz: string }
type Guion = { titulo: string; red: string; duracion: string; gancho: string; escenas: Escena[]; musica: string; cta: string; hashtags: string[]; porQue: string; consejo: string }

const MAX = 3

export default function GuionesVideo({ productos, precio }: { productos: any[]; precio: (p: any) => string }) {
  const { obtenerToken } = useAuth()
  const [elegidos, setElegidos] = useState<string[]>([])
  const [red, setRed] = useState<string>(REDES_VIDEO[0])
  const [estilo, setEstilo] = useState<string>(ESTILOS_VIDEO[0].id)
  const [guiones, setGuiones] = useState<Guion[]>([])
  const [quedan, setQuedan] = useState<number | null>(null)
  const [limite, setLimite] = useState<number | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const [copiado, setCopiado] = useState<number | null>(null)

  useEffect(() => {
    ;(async () => {
      const token = await obtenerToken()
      if (!token) return
      const d = await fetch('/api/marketing/guiones', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json()).catch(() => null)
      if (d && !d.error) {
        setGuiones(d.guiones || [])
        setQuedan(d.quedan)
        setLimite(d.limite)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const alternar = (id: string) => setElegidos((e) => (e.includes(id) ? e.filter((x) => x !== id) : e.length >= MAX ? e : [...e, id]))

  async function crear() {
    setCargando(true)
    setError('')
    try {
      const token = await obtenerToken()
      const d = await fetch('/api/marketing/guiones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ productoIds: elegidos, red, estilo }),
      }).then((r) => r.json())
      if (d.error) return setError(d.error)
      setGuiones(d.guiones || [])
      setQuedan(d.quedan)
      setLimite(d.limite)
    } catch {
      setError('No se pudieron armar los guiones. Probá de nuevo.')
    } finally {
      setCargando(false)
    }
  }

  const textoGuion = (g: Guion) =>
    [
      `🎬 ${g.titulo} (${g.red}, ${g.duracion})`,
      `Gancho: ${g.gancho}`,
      ...g.escenas.map((e) => `[${e.segundos} s] ${e.toma}${e.textoPantalla ? `\n   Texto: ${e.textoPantalla}` : ''}${e.voz ? `\n   Voz: ${e.voz}` : ''}`),
      `Música: ${g.musica}`,
      `Cierre: ${g.cta}`,
      g.hashtags.join(' '),
    ].join('\n')

  async function copiar(i: number, g: Guion) {
    try {
      await navigator.clipboard.writeText(textoGuion(g))
      setCopiado(i)
      setTimeout(() => setCopiado(null), 1500)
    } catch {}
  }

  return (
    <div className="bg-panel border border-line rounded-xl p-5 min-w-0">
      <div className="font-body text-sm font-semibold text-ink mb-1">🎬 Guiones para videos virales</div>
      <div className="font-body text-[12px] text-inksoft mb-4">
        Elegí hasta {MAX} productos, la red y el estilo: la IA te arma 3 guiones escena por escena para filmar con el celular.
        {quedan != null && limite != null && <> Te quedan <b>{quedan}</b> de {limite} por hoy.</>}
      </div>

      <div className="font-body text-xs font-semibold text-ink mb-1.5">1. Productos ({elegidos.length}/{MAX})</div>
      {/* Grilla que se acomoda al ancho (una fila infinita desbordaba la pantalla). */}
      <div className="grid gap-2 mb-3 max-h-72 overflow-y-auto pr-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))' }}>
        {productos.map((p) => {
          const si = elegidos.includes(p.id)
          return (
            <button key={p.id} type="button" onClick={() => alternar(p.id)} aria-pressed={si} className={`min-w-0 text-left rounded-lg border p-1.5 ${si ? 'border-maroon bg-maroonsoft' : 'border-line bg-panel'}`}>
              {(p.thumbUrl || p.imagenUrl) && <img src={p.thumbUrl || p.imagenUrl} alt="" className="w-full h-16 object-cover rounded-md mb-1" />}
              <div className="font-body text-[11px] text-ink leading-tight line-clamp-2">{p.nombre}</div>
              <div className="font-body text-[10px] text-inksoft">{precio(p)}</div>
            </button>
          )
        })}
      </div>

      <div className="font-body text-xs font-semibold text-ink mb-1.5">2. Red</div>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {REDES_VIDEO.map((r) => (
          <button key={r} type="button" onClick={() => setRed(r)} className={`px-3 py-1.5 rounded-lg border font-body text-xs ${red === r ? 'border-ink bg-ink text-white' : 'border-line bg-panel text-ink'}`}>{r}</button>
        ))}
      </div>

      <div className="font-body text-xs font-semibold text-ink mb-1.5">3. Estilo</div>
      <div className="grid gap-1.5 mb-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
        {ESTILOS_VIDEO.map((e) => (
          <button key={e.id} type="button" onClick={() => setEstilo(e.id)} className={`text-left px-3 py-2 rounded-lg border ${estilo === e.id ? 'border-maroon bg-maroonsoft' : 'border-line bg-panel'}`}>
            <div className="font-body text-xs font-semibold text-ink">{e.label}</div>
            <div className="font-body text-[10px] text-inksoft">{e.ayuda}</div>
          </button>
        ))}
      </div>

      {error && <div className="font-body text-xs text-maroon mb-3">{error}</div>}
      <button type="button" onClick={crear} disabled={!elegidos.length || cargando || quedan === 0} className="w-full py-2.5 rounded-lg border-none bg-maroon text-white font-body text-sm font-semibold disabled:opacity-50">
        {cargando ? '🎬 Escribiendo los guiones… (unos segundos)' : '🎬 Crear 3 guiones'}
      </button>

      {guiones.length > 0 && (
        <div className="grid gap-3 mt-5">
          {guiones.map((g, i) => (
            <div key={i} className="border border-line rounded-lg p-3.5">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <div className="font-body text-sm font-semibold text-ink">{g.titulo}</div>
                  <div className="font-body text-[11px] text-inksoft">{g.red} · {g.duracion}</div>
                </div>
                <button type="button" onClick={() => copiar(i, g)} className="font-body text-xs px-2.5 py-1 rounded-md border border-line bg-panelalt text-ink">{copiado === i ? '✓ Copiado' : '📋 Copiar guion'}</button>
              </div>
              <div className="font-body text-sm text-ink font-semibold mt-2">🪝 {g.gancho}</div>
              <ol className="mt-2 grid gap-1.5">
                {g.escenas.map((e, j) => (
                  <li key={j} className="font-body text-xs text-ink bg-panelalt rounded-md px-2.5 py-1.5 list-none">
                    <b className="tabular-nums">{e.segundos} s</b> · 🎥 {e.toma}
                    {e.textoPantalla && <div className="text-inksoft">🔤 Texto: “{e.textoPantalla}”</div>}
                    {e.voz && <div className="text-inksoft">🗣️ Decí: “{e.voz}”</div>}
                  </li>
                ))}
              </ol>
              <div className="font-body text-xs text-ink mt-2">🎵 {g.musica}</div>
              <div className="font-body text-xs text-ink">📣 {g.cta}</div>
              <div className="font-body text-xs text-inksoft">{g.hashtags.join(' ')}</div>
              {g.porQue && <div className="font-body text-[11px] text-teal mt-1.5">💡 {g.porQue}</div>}
              {g.consejo && <div className="font-body text-[11px] text-inksoft">📱 {g.consejo}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
