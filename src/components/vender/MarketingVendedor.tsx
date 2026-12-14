'use client'

import { useCiudad } from '@/lib/ciudad'
import { buscarCiudad, type CiudadId } from '@/data/ciudades'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '@/lib/auth'
import { formatoMoneda, paisDeCiudad } from '@/lib/mercado'
import TarjetaPublicacion from '@/components/marketing/TarjetaPublicacion'
import EstrategiaIA, { type ArmarPublicacion } from '@/components/vender/EstrategiaIA'
import GuionesVideo from '@/components/vender/GuionesVideo'
import { v } from '@/lib/estiloRegional'
import { REDES_MARKETING, TONOS_MARKETING, linkProducto, pctDescuento, textoPlantilla } from '@/lib/marketing'

// /vender → "📣 Marketing": el vendedor arma publicaciones para sus
// redes con sus productos: texto (IA o plantilla), imagen lista para
// post o estado, catálogo para WhatsApp e ideas para vender más.

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.clasiclick.com').replace(/\/$/, '')
const MAX_PRODUCTOS = 5

export default function MarketingVendedor({ misProductos, tienda, irA, ciudadTienda }: { misProductos: any[]; tienda: string; irA: (s: any) => void; ciudadTienda?: CiudadId }) {
  const { usuario, obtenerToken } = useAuth()
  const { ciudadId } = useCiudad()
  const ciudad = buscarCiudad(ciudadTienda || ciudadId)
  const activos = useMemo(() => misProductos.filter((p) => !p.estado || p.estado === 'activo'), [misProductos])
  const [elegidos, setElegidos] = useState<string[]>([])
  const [red, setRed] = useState<string>('facebook')
  const [tono, setTono] = useState<string>('cercano')
  const [texto, setTexto] = useState('')
  const [conIA, setConIA] = useState<boolean | null>(null)
  const [generando, setGenerando] = useState(false)
  const [copiado, setCopiado] = useState<string | null>(null)
  const [formato, setFormato] = useState<'cuadrado' | 'vertical'>('cuadrado')
  const [bajando, setBajando] = useState(false)
  const [error, setError] = useState('')
  const [buscar, setBuscar] = useState('')
  // La publicación que se está armando es una campaña con links rastreados (?c= + UTM).
  const [campana, setCampana] = useState<string | null>(null)
  const [publicaciones, setPublicaciones] = useState<any[] | null>(null)
  const [orden, setOrden] = useState<'recientes' | 'precio-menor' | 'precio-mayor' | 'nombre'>('recientes')
  const [desdeEstrategia, setDesdeEstrategia] = useState(false)
  const [pestana, setPestana] = useState<'publicar' | 'videos' | 'estrategia' | 'resultados' | 'catalogo'>('publicar')
  const crearRef = useRef<HTMLDivElement>(null)

  // En el orden en que se eligieron (el 1° es el de la imagen).
  const seleccion = elegidos.map((id) => activos.find((p) => p.id === id)).filter(Boolean) as any[]
  const visibles = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    return activos
      .filter((p) => !q || String(p.nombre || '').toLowerCase().includes(q))
      .sort((a, b) =>
        orden === 'precio-menor' ? Number(a.precio) - Number(b.precio)
        : orden === 'precio-mayor' ? Number(b.precio) - Number(a.precio)
        : orden === 'nombre' ? String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es')
        : String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  }, [activos, buscar, orden])
  const precio = (p: any) => formatoMoneda(Number(p.precio || 0), paisDeCiudad(ciudad.id))
  const principal = seleccion[0]
  const urlImagen = principal ? `/api/marketing/imagen/${principal.id}?formato=${formato}` : ''
  const linkTienda = usuario ? `${SITE}/tienda/${usuario.uid}?ref=whatsapp` : ''

  async function cargarPublicaciones() {
    try {
      const token = await obtenerToken()
      const d = await fetch('/api/marketing/publicaciones', { headers: { Authorization: `Bearer ${token}` } }).then((r) => r.json())
      setPublicaciones(d.publicaciones || [])
    } catch {
      setPublicaciones([])
    }
  }
  useEffect(() => {
    if (usuario) cargarPublicaciones()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuario])

  // Al copiar / compartir / descargar: queda como publicada (aparece en "Tus publicaciones").
  async function marcarPublicada(donde: string) {
    if (!campana) return
    try {
      const token = await obtenerToken()
      await fetch('/api/marketing/publicaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ campana, texto, donde, formato, imagenProductoId: principal?.id }),
      })
      cargarPublicaciones()
    } catch {}
  }

  // Dónde la publicó (grupo / página) y el link del post, para tener la referencia.
  async function guardarDetalle(id: string, c: { lugar: string; linkPost: string }) {
    try {
      const token = await obtenerToken()
      await fetch('/api/marketing/publicaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ campana: id, accion: 'editar', ...c }),
      })
      await cargarPublicaciones()
    } catch {}
  }

  // "Armar esta publicación" de un día de la estrategia: carga sus
  // productos, red y estilo, y lleva a "Crear publicación" (publicación nueva).
  function armarDesdeEstrategia(a: ArmarPublicacion) {
    const ids = a.productoIds.filter((id) => activos.some((p) => p.id === id)).slice(0, MAX_PRODUCTOS)
    if (!ids.length) return
    setElegidos(ids)
    if (REDES_MARKETING.some((r) => r.id === a.red)) setRed(a.red)
    if (TONOS_MARKETING.some((t) => t.id === a.tono)) setTono(a.tono)
    setTexto('')
    setConIA(null)
    setCampana(null)
    setError('')
    setDesdeEstrategia(true)
    // De la estrategia a la pestaña de publicación, ya cargada.
    setPestana('publicar')
    setTimeout(() => crearRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  function alternar(id: string) {
    setElegidos((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= MAX_PRODUCTOS ? prev : [...prev, id]))
  }

  async function copiar(valor: string, clave: string) {
    try {
      await navigator.clipboard.writeText(valor)
      setCopiado(clave)
      setTimeout(() => setCopiado(null), 2000)
    } catch {}
  }

  async function generar() {
    if (elegidos.length === 0) return
    setGenerando(true)
    setError('')
    try {
      const token = await obtenerToken()
      const res = await fetch('/api/marketing/texto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ productoIds: elegidos, red, tono, campana }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'No se pudo armar el texto.')
      setTexto(d.texto)
      setConIA(!!d.conIA)
      if (d.campana) setCampana(d.campana)
    } catch (err: any) {
      // Sin conexión con el servidor: al menos la plantilla.
      setTexto(textoPlantilla(seleccion as any, red, tienda, SITE, ciudad.id, campana))
      setConIA(false)
      setError(err?.message || '')
    } finally {
      setGenerando(false)
    }
  }

  async function bajarImagen(): Promise<File | null> {
    if (!urlImagen) return null
    const blob = await (await fetch(urlImagen)).blob()
    return new File([blob], `clasiclick-${principal.id}-${formato}.png`, { type: 'image/png' })
  }

  async function descargar() {
    setBajando(true)
    try {
      const f = await bajarImagen()
      if (!f) return
      const a = document.createElement('a')
      a.href = URL.createObjectURL(f)
      a.download = f.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 2000)
    } finally {
      setBajando(false)
    }
  }

  // En el celular: compartir imagen + texto directo a la app (WhatsApp,
  // Instagram, Facebook...). Si el navegador no puede, se descarga.
  async function compartirConImagen() {
    setBajando(true)
    try {
      const f = await bajarImagen()
      const nav = navigator as any
      if (f && nav.canShare?.({ files: [f] })) {
        await nav.share({ files: [f], text: texto || undefined })
      } else {
        await descargar()
        if (texto) await copiar(texto, 'texto')
        alert('Tu navegador no deja compartir la imagen directo: la descargamos y copiamos el texto para que lo pegues.')
      }
    } catch {
      // cancelado por el usuario
    } finally {
      setBajando(false)
    }
  }

  // Para los clientes: tuteo boliviano o voseo argentino según la ciudad de la tienda.
  const mensajeCatalogo =
    `¡Hola! 👋 Te comparto el catálogo de ${tienda || 'mi tienda'} en Clasi Click 🛍️\n\n` +
    activos
      .slice(0, 5)
      .map((p) => `• ${p.nombre} — ${precio(p)}`)
      .join('\n') +
    `${activos.length > 5 ? `\n…y ${activos.length - 5} productos más` : ''}\n\n` +
    v(ciudad.id, `👉 Mira todo y pide aquí: ${linkTienda}\nPagas con QR y te lo llevamos 🚚`, `👉 Mirá todo y pedí acá: ${linkTienda}\nPagás con QR y te lo llevamos 🚚`)

  const ideas = [
    activos.filter((p) => !p.imagenUrl).length > 0 && {
      t: `📷 ${activos.filter((p) => !p.imagenUrl).length} producto(s) sin foto`,
      d: 'Las publicaciones con foto venden mucho más. Subí una desde Publicaciones → Editar.',
      s: 'publicaciones',
    },
    activos.filter((p) => pctDescuento(p) > 0).length === 0 && activos.length > 0 && {
      t: '🔥 Probá una oferta',
      d: 'Poné un "precio antes" en algún producto: sale con el cartel de -% en el catálogo, en Ofertas y en la imagen para redes.',
      s: 'publicaciones',
    },
    activos.some((p) => typeof p.stock === 'number' && p.stock > 0 && p.stock <= 3) && {
      t: '⏳ Tenés productos con pocas unidades',
      d: 'Publicalos con "¡Últimas unidades!": la urgencia ayuda a decidir. La imagen ya lo muestra.',
      s: null,
    },
    activos.filter((p) => !p.descripcionCorta && !p.descripcionLarga).length > 0 && {
      t: `📝 ${activos.filter((p) => !p.descripcionCorta && !p.descripcionLarga).length} producto(s) sin descripción`,
      d: 'Contá material, medidas y para qué sirve: responde dudas antes de que pregunten.',
      s: 'publicaciones',
    },
    {
      t: '📅 Publicá seguido',
      d: 'Lo que mejor funciona: 1 publicación por día en tu estado de WhatsApp y 2–3 por semana en grupos de compra-venta de Facebook, en la tarde-noche (19–21 hs).',
      s: null,
    },
  ].filter(Boolean) as { t: string; d: string; s: string | null }[]

  if (activos.length === 0) {
    return (
      <div className="bg-panel border border-line rounded-xl p-5">
        <div className="font-body text-sm font-semibold text-ink mb-1">📣 Marketing</div>
        <div className="font-body text-sm text-inksoft mb-3">Primero publicá al menos un producto y acá te armamos las publicaciones para tus redes.</div>
        <button type="button" onClick={() => irA('publicar')} className="px-4 py-2 rounded-lg border-none bg-maroon text-white font-body text-sm font-semibold">➕ Publicar producto</button>
      </div>
    )
  }

  // Pestañas: una cosa a la vez (antes todo estaba apilado y confundía).
  const PESTANAS: { id: typeof pestana; label: string; ayuda: string }[] = [
    { id: 'publicar', label: '📣 Publicación', ayuda: 'Texto e imagen para tus redes' },
    { id: 'videos', label: '🎬 Videos', ayuda: 'Guiones para TikTok y Reels' },
    { id: 'estrategia', label: '🎯 Estrategia', ayuda: 'Plan de 7 días y fechas especiales' },
    { id: 'resultados', label: '📊 Resultados', ayuda: 'Qué publicaste y cuánto vendió' },
    { id: 'catalogo', label: '🛍️ Catálogo e ideas', ayuda: 'Tu link para WhatsApp y consejos' },
  ]

  return (
    <div className="grid gap-4 min-w-0" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <div className="bg-panel border border-line rounded-xl p-2 grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))' }} role="tablist" aria-label="Secciones de marketing">
        {PESTANAS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={pestana === t.id}
            onClick={() => setPestana(t.id)}
            className={`min-w-0 text-left px-3 py-2 rounded-lg border ${pestana === t.id ? 'border-ink bg-ink text-white' : 'border-line bg-panelalt text-ink'}`}
          >
            <div className="font-body text-sm font-semibold">{t.label}</div>
            <div className={`font-body text-[10px] leading-tight ${pestana === t.id ? 'text-white/70' : 'text-inksoft'}`}>{t.ayuda}</div>
          </button>
        ))}
      </div>

      {pestana === 'estrategia' && <EstrategiaIA productos={activos} precio={precio} onArmar={armarDesdeEstrategia} />}

      {pestana === 'videos' && <GuionesVideo productos={activos} precio={precio} />}

      {pestana === 'publicar' && (
      <div ref={crearRef} className="bg-panel border border-line rounded-xl p-5 scroll-mt-4">
        <div className="font-body text-sm font-semibold text-ink mb-1">📣 Crear publicación para redes</div>
        {desdeEstrategia && !texto && (
          <div className="font-body text-xs text-teal bg-tealsoft rounded-lg px-3 py-2 mb-3">🎯 Cargamos los productos, la red y el estilo de tu estrategia. Tocá “✨ Crear publicación” abajo.</div>
        )}
        <div className="font-body text-[12px] text-inksoft mb-4">Elegí hasta {MAX_PRODUCTOS} productos, la red y el estilo. Te armamos el texto y la imagen, listos para compartir.</div>

        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="font-body text-xs font-semibold text-ink">1. Productos <span className={elegidos.length >= MAX_PRODUCTOS ? 'text-maroon' : 'text-inksoft'}>({elegidos.length}/{MAX_PRODUCTOS} elegidos)</span></div>
          {elegidos.length > 0 && <button type="button" onClick={() => setElegidos([])} className="font-body text-[11px] text-inksoft underline">Quitar todos</button>}
        </div>

        {seleccion.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {seleccion.map((p, i) => (
              <span key={p.id} className="inline-flex items-center gap-2 pl-1 pr-2 py-1 rounded-full bg-tealsoft border border-teal/40 font-body text-xs text-ink max-w-[240px]">
                <span className="w-6 h-6 rounded-full overflow-hidden bg-panelalt shrink-0">
                  {(p.thumbUrl || p.imagenUrl) && <img src={p.thumbUrl || p.imagenUrl} alt="" className="w-full h-full object-cover" />}
                </span>
                <b className="text-teal">{i + 1}</b>
                <span className="truncate">{p.nombre}</span>
                <button type="button" onClick={() => alternar(p.id)} aria-label={`Quitar ${p.nombre}`} className="text-inksoft hover:text-maroon">✕</button>
              </span>
            ))}
            {seleccion.length > 0 && <span className="font-body text-[11px] text-inksoft self-center">El 1 sale en la imagen.</span>}
          </div>
        )}

        <div className="flex flex-wrap gap-2 mb-2">
          <input
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder={`🔍 Buscar entre tus ${activos.length} productos`}
            className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-line bg-panel font-body text-sm"
          />
          <select value={orden} onChange={(e) => setOrden(e.target.value as any)} className="px-2 py-2 rounded-lg border border-line bg-panel font-body text-xs" aria-label="Ordenar">
            <option value="recientes">Más nuevos</option>
            <option value="precio-menor">Menor precio</option>
            <option value="precio-mayor">Mayor precio</option>
            <option value="nombre">Nombre A-Z</option>
          </select>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 max-h-[460px] overflow-y-auto p-1 -m-1 mb-4" style={{ scrollbarWidth: 'thin' }}>
          {visibles.length === 0 && <div className="col-span-full font-body text-sm text-inksoft py-6 text-center">Ningún producto coincide con “{buscar}”.</div>}
          {visibles.map((p) => {
            const pos = elegidos.indexOf(p.id)
            const on = pos >= 0
            const lleno = !on && elegidos.length >= MAX_PRODUCTOS
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => alternar(p.id)}
                disabled={lleno}
                title={lleno ? `Ya elegiste ${MAX_PRODUCTOS}: quitá uno para cambiarlo` : p.nombre}
                className={`relative rounded-xl border-2 p-2 text-left transition ${on ? 'border-teal bg-tealsoft shadow-sm' : 'border-line bg-panel hover:border-teal/60'} ${lleno ? 'opacity-40 cursor-not-allowed' : ''}`}
              >
                <div className="w-full aspect-square rounded-lg bg-panelalt overflow-hidden mb-2">
                  {(p.thumbUrl || p.imagenUrl) ? <img src={p.thumbUrl || p.imagenUrl} alt="" loading="lazy" className="w-full h-full object-cover" /> : <div className="w-full h-full flex items-center justify-center text-2xl">🛍️</div>}
                </div>
                <div className="font-body text-xs text-ink leading-snug line-clamp-2 min-h-[2.5em]">{p.nombre}</div>
                <div className="font-display text-sm text-maroon font-bold mt-0.5">{precio(p)}</div>
                {on ? (
                  <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-teal text-white font-body text-sm font-bold flex items-center justify-center shadow">{pos + 1}</span>
                ) : (
                  !lleno && <span className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-white/90 border border-line text-inksoft text-base flex items-center justify-center">+</span>
                )}
              </button>
            )
          })}
        </div>

        <div className="font-body text-xs font-semibold text-ink mb-2">2. ¿Dónde lo vas a publicar?</div>
        <div className="flex flex-wrap gap-2 mb-4">
          {REDES_MARKETING.map((r) => (
            <button key={r.id} type="button" onClick={() => setRed(r.id)} className={`px-3.5 py-1.5 rounded-full border font-body text-sm ${red === r.id ? 'border-maroon bg-maroonsoft text-maroon font-semibold' : 'border-line bg-panel text-inksoft'}`}>
              {r.icono} {r.label}
            </button>
          ))}
        </div>

        <div className="font-body text-xs font-semibold text-ink mb-2">3. Estilo</div>
        <div className="flex flex-wrap gap-2 mb-4">
          {TONOS_MARKETING.map((t) => (
            <button key={t.id} type="button" onClick={() => setTono(t.id)} className={`px-3.5 py-1.5 rounded-full border font-body text-sm ${tono === t.id ? 'border-maroon bg-maroonsoft text-maroon font-semibold' : 'border-line bg-panel text-inksoft'}`}>
              {t.label}
            </button>
          ))}
        </div>

        <button type="button" onClick={generar} disabled={generando || elegidos.length === 0} className="px-5 py-2.5 rounded-lg border-none bg-maroon text-white font-body text-sm font-semibold disabled:opacity-50">
          {generando ? 'Escribiendo...' : texto ? '🔄 Crear otra versión' : '✨ Crear publicación'}
        </button>
        {elegidos.length === 0 && <span className="font-body text-xs text-inksoft ml-3">Elegí al menos un producto</span>}
        {error && <div className="font-body text-xs text-maroon mt-2">{error}</div>}

        {texto && (
          <div className="mt-5 grid gap-4 md:grid-cols-[1fr_280px]">
            <div>
              <div className="font-body text-xs font-semibold text-ink mb-1.5">
                Texto {conIA ? <span className="text-indigo-700 font-normal">· escrito con IA, podés editarlo</span> : <span className="text-inksoft font-normal">· podés editarlo</span>}
              </div>
              <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={11} className="w-full px-3 py-2.5 rounded-lg border border-line bg-panelalt font-body text-sm" />
              <div className="flex flex-wrap gap-2 mt-2">
                <button type="button" onClick={() => { copiar(texto, 'texto'); marcarPublicada('copiado') }} className="px-3.5 py-2 rounded-lg border-none bg-ink text-white font-body text-xs font-semibold">
                  {copiado === 'texto' ? '✓ Copiado' : '📋 Copiar texto'}
                </button>
                <a href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer" onClick={() => marcarPublicada('whatsapp')} className="px-3.5 py-2 rounded-lg bg-[#25D366] text-white font-body text-xs font-semibold">
                  💬 WhatsApp
                </a>
                {principal && (
                  <a
                    href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(linkProducto(SITE, principal.id, 'facebook', campana))}`}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => { copiar(texto, 'texto'); marcarPublicada('facebook') }}
                    className="px-3.5 py-2 rounded-lg bg-[#1877F2] text-white font-body text-xs font-semibold"
                    title="Se abre Facebook con el link; el texto queda copiado para pegarlo"
                  >
                    📘 Facebook
                  </a>
                )}
              </div>
              {red === 'instagram' || red === 'tiktok' ? (
                <div className="font-body text-[11px] text-inksoft mt-2">
                  {red === 'instagram' ? 'Instagram' : 'TikTok'} no deja publicar desde otra página: descargá la imagen, copiá el texto y pegalo al subirla desde la app.
                </div>
              ) : null}
            </div>

            {principal && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="font-body text-xs font-semibold text-ink">Imagen</div>
                  <div className="flex gap-1">
                    {(['cuadrado', 'vertical'] as const).map((f) => (
                      <button key={f} type="button" onClick={() => setFormato(f)} className={`px-2 py-0.5 rounded-md border font-body text-[11px] ${formato === f ? 'border-teal bg-tealsoft text-teal' : 'border-line text-inksoft'}`}>
                        {f === 'cuadrado' ? 'Post' : 'Estado / historia'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className={`bg-panelalt rounded-lg overflow-hidden border border-line ${formato === 'vertical' ? 'aspect-[9/16] max-h-[420px] mx-auto' : 'aspect-square'}`}>
                  <img key={urlImagen} src={urlImagen} alt={`Imagen para redes de ${principal.nombre}`} className="w-full h-full object-contain" />
                </div>
                {seleccion.length > 1 && <div className="font-body text-[10px] text-inksoft mt-1">Imagen del primer producto elegido.</div>}
                <div className="flex flex-wrap gap-2 mt-2">
                  <button type="button" onClick={() => { compartirConImagen(); marcarPublicada('compartir') }} disabled={bajando} className="px-3 py-2 rounded-lg border-none bg-teal text-white font-body text-xs font-semibold disabled:opacity-60">
                    📤 Compartir
                  </button>
                  <button type="button" onClick={() => { descargar(); marcarPublicada('descarga') }} disabled={bajando} className="px-3 py-2 rounded-lg border border-line font-body text-xs text-ink disabled:opacity-60">
                    {bajando ? 'Preparando...' : '⬇️ Descargar'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      )}

      {pestana === 'resultados' && <TusPublicaciones publicaciones={publicaciones} precio={(n) => formatoMoneda(n, paisDeCiudad(ciudad.id))} onGuardar={guardarDetalle} />}

      {pestana === 'catalogo' && (
      <>
      <div className="bg-panel border border-line rounded-xl p-5">
        <div className="font-body text-sm font-semibold text-ink mb-1">🛍️ Tu catálogo para WhatsApp</div>
        <div className="font-body text-[12px] text-inksoft mb-3">Un solo link con todos tus productos. Mandalo a tus contactos o ponelo en tu estado y en la bio de Instagram.</div>
        <div className="font-body text-sm text-ink bg-panelalt rounded-lg px-3 py-2.5 mb-3 whitespace-pre-line">{mensajeCatalogo}</div>
        <div className="flex flex-wrap gap-2">
          <a href={`https://wa.me/?text=${encodeURIComponent(mensajeCatalogo)}`} target="_blank" rel="noreferrer" className="px-3.5 py-2 rounded-lg bg-[#25D366] text-white font-body text-xs font-semibold">
            💬 Enviar por WhatsApp
          </a>
          <button type="button" onClick={() => copiar(mensajeCatalogo, 'catalogo')} className="px-3.5 py-2 rounded-lg border border-line font-body text-xs text-ink">
            {copiado === 'catalogo' ? '✓ Copiado' : '📋 Copiar mensaje'}
          </button>
          <button type="button" onClick={() => copiar(linkTienda.replace('?ref=whatsapp', '?ref=bio'), 'link')} className="px-3.5 py-2 rounded-lg border border-line font-body text-xs text-ink">
            {copiado === 'link' ? '✓ Copiado' : '🔗 Copiar solo el link'}
          </button>
        </div>
      </div>

      <div className="bg-panel border border-line rounded-xl p-5">
        <div className="font-body text-sm font-semibold text-ink mb-3">💡 Ideas para vender más</div>
        <div className="grid gap-2">
          {ideas.map((i) => (
            <div key={i.t} className="flex items-start gap-3 px-3 py-2.5 rounded-lg bg-panelalt">
              <div className="flex-1 min-w-0">
                <div className="font-body text-sm text-ink font-medium">{i.t}</div>
                <div className="font-body text-[12px] text-inksoft">{i.d}</div>
              </div>
              {i.s && (
                <button type="button" onClick={() => irA(i.s)} className="font-body text-xs text-teal font-semibold shrink-0 mt-0.5">Ir ›</button>
              )}
            </div>
          ))}
        </div>
      </div>
      </>
      )}
    </div>
  )
}


// 📊 Las publicaciones que compartió la tienda y lo que trajo cada una
// (visitas y pedidos de ESTA tienda que entraron por sus links).
function TusPublicaciones({ publicaciones, precio, onGuardar }: { publicaciones: any[] | null; precio: (n: number) => string; onGuardar: (id: string, c: { lugar: string; linkPost: string }) => Promise<void> }) {
  if (!publicaciones) return null
  const tot = publicaciones.reduce((t, p) => ({ visitas: t.visitas + (p.visitas || 0), pedidos: t.pedidos + (p.pedidos || 0), ventas: t.ventas + (p.ventasBs || 0) }), { visitas: 0, pedidos: 0, ventas: 0 })
  return (
    <div className="bg-panel border border-line rounded-xl p-5">
      <div className="font-body text-sm font-semibold text-ink mb-1">📊 Tus publicaciones</div>
      <div className="font-body text-[12px] text-inksoft mb-3">
        Cada publicación que armás acá lleva su propio link. Así sabés cuánta gente entró desde cada una y cuánto vendiste.
      </div>
      {publicaciones.length === 0 ? (
        <div className="font-body text-xs text-inksoft bg-panelalt rounded-lg px-3 py-3">Todavía no compartiste ninguna. Armá una arriba y tocá Copiar, WhatsApp, Facebook o Compartir.</div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 mb-3">
            {[['👀 Visitas', tot.visitas], ['🧾 Pedidos', tot.pedidos], ['💰 Vendido', precio(tot.ventas)]].map(([l, v]) => (
              <div key={String(l)} className="bg-panelalt rounded-lg p-2.5">
                <div className="font-body text-[11px] text-inksoft">{l}</div>
                <div className="font-display text-lg font-bold text-ink">{v}</div>
              </div>
            ))}
          </div>
          <div className="border border-line rounded-lg overflow-hidden">
            {publicaciones.map((p) => <TarjetaPublicacion key={p.id} p={p} precio={precio} onGuardar={(c) => onGuardar(p.id, c)} />)}
          </div>
          <div className="font-body text-[11px] text-inksoft mt-2">Cada visita cuenta una vez (si la misma persona vuelve otro día, suma de nuevo). Un pedido cuenta si la persona entró por tu link en los últimos 30 días.</div>
        </>
      )}
    </div>
  )
}
