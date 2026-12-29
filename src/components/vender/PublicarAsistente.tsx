'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { leerCampana } from '@/lib/campana'
import { comprimirImagen } from '@/lib/comprimirImagen'
import { COLORES_RAPIDOS, TALLES_RAPIDOS, variantesDeProducto } from '@/lib/variantesProducto'
import { PUBLICOS_PRODUCTO, PUBLICO_PRODUCTO_FALLBACK } from '@/data/publicoProducto'
import { gruposDe, type CategoriaProducto } from '@/lib/arbolCategorias'
import ElegirVariantes from '@/components/vender/ElegirVariantes'
import { CAMPOS_INMUEBLE, CAMPOS_VEHICULO, CATEGORIA_DE_TIPO, OPERACIONES_INMUEBLE, filasAtributos, type CampoAtributo, type TipoPublicacion } from '@/lib/tiposPublicacion'

// Vender → Publicar: asistente paso a paso (como Mercado Libre). Pestañas
// Productos / Vehículos / Inmuebles / Servicios (ver src/lib/tiposPublicacion.ts):
// vehículos e inmuebles suman un paso con sus datos y no llevan stock. Primero
// "¿Qué producto querés publicar?", la IA sugiere la categoría, y después
// una pregunta por pantalla: foto, precio, talles/colores (solo si el
// producto los lleva), descripción y revisión. El formulario completo
// sigue disponible (y es el que se usa para editar).

type Paso = 'inicio' | 'categoria' | 'foto' | 'datos' | 'precio' | 'detalles' | 'descripcion' | 'revisar' | 'listo'
type Foto = { url: string; thumbUrl: string; viewerUrl: string; vista: string }

type Props = {
  categorias: CategoriaProducto[]
  ciudad: string
  simbolo: string
  obtenerToken: () => Promise<string | null>
  onPublicado: () => void
  onExcel: () => void
  onFormularioCompleto: () => void
  verMiTienda: string
}

export default function PublicarAsistente({ categorias, ciudad, simbolo, obtenerToken, onPublicado, onExcel, onFormularioCompleto, verMiTienda }: Props) {
  const [paso, setPaso] = useState<Paso>('inicio')
  const [tipo, setTipo] = useState<TipoPublicacion | 'servicios'>('productos')
  const [atributos, setAtributos] = useState<Record<string, string>>({})
  const [operacion, setOperacion] = useState<string>('Venta')
  const [nombre, setNombre] = useState('')
  const [catId, setCatId] = useState('')
  const [rubroId, setRubroId] = useState('')
  const [sugerida, setSugerida] = useState<{ catId: string; rubroId: string } | null>(null)
  const [eligiendoOtra, setEligiendoOtra] = useState(false)
  const [detectando, setDetectando] = useState(false)
  const [foto, setFoto] = useState<Foto | null>(null)
  const [subiendo, setSubiendo] = useState(false)
  const [fondoBlanco, setFondoBlanco] = useState(false)
  const [precio, setPrecio] = useState('')
  const [enOferta, setEnOferta] = useState(false)
  const [precioAntes, setPrecioAntes] = useState('')
  const [stock, setStock] = useState('1')
  const [sinStock, setSinStock] = useState(false)
  const [publico, setPublico] = useState<string>(PUBLICO_PRODUCTO_FALLBACK)
  const [talles, setTalles] = useState('')
  const [colores, setColores] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [resumen, setResumen] = useState('')
  const [escribiendo, setEscribiendo] = useState(false)
  const [publicando, setPublicando] = useState(false)
  const [publicado, setPublicado] = useState<{ id: string; nombre: string } | null>(null)
  const [error, setError] = useState('')
  const fotoInicioRef = useRef<HTMLInputElement | null>(null)

  const esContacto = tipo === 'vehiculos' || tipo === 'inmuebles'
  const categoriasVisibles = esContacto ? categorias.filter((c) => c.id === CATEGORIA_DE_TIPO[tipo as 'vehiculos' | 'inmuebles']) : categorias
  const campos: CampoAtributo[] = tipo === 'vehiculos' ? CAMPOS_VEHICULO : tipo === 'inmuebles' ? CAMPOS_INMUEBLE : []
  const categoria = categorias.find((c) => c.id === catId)
  const rubro = categoria?.rubros.find((r) => r.id === rubroId)
  const textoCategoria = (c?: string, r?: string) => {
    const cat = categorias.find((x) => x.id === c)
    const rb = cat?.rubros.find((x) => x.id === r)
    return cat ? [cat.label, rb?.grupo, rb && !/^otros?$/i.test(rb.label) ? rb.label : ''].filter(Boolean).join(' › ') : ''
  }
  const variantes = variantesDeProducto(catId, rubroId, rubro?.label || '')
  const conDetalles = !esContacto && (!!variantes.talles || variantes.colores || variantes.publico)

  // Los pasos que se muestran (el de talles/colores solo si el producto los lleva).
  const pasos = useMemo<Paso[]>(
    () => (esContacto ? ['categoria', 'foto', 'datos', 'precio', 'descripcion', 'revisar'] : ['categoria', 'foto', 'precio', ...(conDetalles ? (['detalles'] as Paso[]) : []), 'descripcion', 'revisar']),
    [conDetalles, esContacto]
  )
  const numero = pasos.indexOf(paso) + 1
  const ir = (p: Paso) => { setError(''); setPaso(p); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const siguiente = () => ir(pasos[Math.min(pasos.length - 1, pasos.indexOf(paso) + 1)])
  const atras = () => (paso === 'categoria' ? ir('inicio') : ir(pasos[Math.max(0, pasos.indexOf(paso) - 1)]))

  // La IA mira el título (o la foto) y propone categoría, colores y descripción.
  async function sugerir(body: { nombre?: string; imagenUrl?: string; soloCategoria?: string }) {
    if (tipo === 'inmuebles') return // inmuebles: se elige tipo y operación con botones
    if (tipo === 'vehiculos') body = { ...body, soloCategoria: CATEGORIA_DE_TIPO.vehiculos }
    setDetectando(true)
    try {
      const token = await obtenerToken()
      const d = await fetch('/api/productos/detectar-categoria', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      }).then((r) => r.json())
      if (d.nombre) setNombre((n) => n || d.nombre)
      if (d.descripcion) setDescripcion((t) => t || d.descripcion)
      if (d.publico && PUBLICOS_PRODUCTO.some((p) => p.id === d.publico)) setPublico(d.publico)
      if (d.rubroId && d.categoriaId) {
        setSugerida({ catId: d.categoriaId, rubroId: d.rubroId })
        setCatId(d.categoriaId)
        setRubroId(d.rubroId)
        setEligiendoOtra(false)
        if (Array.isArray(d.colores) && d.colores.length && variantesDeProducto(d.categoriaId, d.rubroId).colores) setColores((c) => c || d.colores.slice(0, 4).join(', '))
      } else if (!catId) setEligiendoOtra(true)
    } catch {
      if (!catId) setEligiendoOtra(true)
    } finally {
      setDetectando(false)
    }
  }

  // Inmueble: el rubro sale del tipo (Casas, Departamentos…) y la operación
  // (Venta / Alquiler; anticrético va al "Otros" de ese tipo).
  function elegirInmueble(grupoId: string, op: string) {
    const cat = categoriasVisibles[0]
    const g = cat ? gruposDe(cat).find((x) => x.id === grupoId) : null
    if (!cat || !g) return
    const porOp = g.rubros.find((r) => r.label.toLowerCase() === op.toLowerCase())
    setCatId(cat.id)
    setRubroId(porOp?.id || g.rubros.find((r) => /^otros?$/i.test(r.label))?.id || g.rubros[0]?.id || grupoId)
  }

  function empezarConTitulo() {
    if (nombre.trim().length < 3) return setError('Escribí qué producto es (ej. Zapatillas deportivas blancas).')
    ir('categoria')
    if (!sugerida) sugerir({ nombre: nombre.trim() })
  }

  async function subirFoto(file: File | null, desdeInicio = false) {
    if (!file) return
    setSubiendo(true)
    setError('')
    try {
      const token = await obtenerToken()
      let archivo: File = (await comprimirImagen(file, 1200, 0.8)) || file
      // Fondo blanco con IA (si falla, sigue con la foto original).
      if (fondoBlanco) {
        try {
          const fd = new FormData()
          fd.append('image', archivo)
          const d = await fetch('/api/productos/quitar-fondo', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd }).then((r) => r.json())
          if (d.dataUrl) {
            const blob = await (await fetch(d.dataUrl)).blob()
            archivo = new File([blob], 'producto.jpg', { type: blob.type })
          }
        } catch {}
      }
      const fd = new FormData()
      fd.append('image', archivo)
      const chica = await comprimirImagen(archivo, 300, 0.6)
      if (chica) fd.append('thumb', chica)
      const d = await fetch('/api/upload-image', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd }).then((r) => r.json())
      if (d.error || !d.url) throw new Error(d.error || 'No se pudo subir la foto.')
      setFoto({ url: d.url, thumbUrl: d.thumbUrl || d.url, viewerUrl: d.urlViewer || '', vista: d.url })
      if (desdeInicio) {
        ir('categoria')
        sugerir({ imagenUrl: d.url })
      }
    } catch (e: any) {
      setError(e?.message || 'No se pudo subir la foto. Probá de nuevo.')
    } finally {
      setSubiendo(false)
    }
  }

  async function escribirConIA() {
    setEscribiendo(true)
    setError('')
    try {
      const d = await fetch('/api/generate-description', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre, categoria: textoCategoria(catId, rubroId), precio, imagenUrl: foto?.url || '', descripcionLarga: descripcion, variantes: 1 }),
      }).then((r) => r.json())
      const s = d.suggestions?.[0]
      if (!s) throw new Error()
      if (s.long) setDescripcion(s.long)
      if (s.short) setResumen(s.short)
    } catch {
      setError('La IA no pudo escribirla ahora. Escribila vos o probá en un rato.')
    } finally {
      setEscribiendo(false)
    }
  }

  async function publicar() {
    if (!nombre.trim() || !(Number(precio) > 0)) return setError('Falta el título o el precio.')
    if (!rubroId) return setError('Elegí la categoría.')
    if (enOferta && precioAntes && Number(precioAntes) <= Number(precio)) return setError('El precio anterior tiene que ser mayor al precio actual.')
    setPublicando(true)
    setError('')
    try {
      const token = await obtenerToken()
      const lista = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean)
      const d = await fetch('/api/productos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ciudad,
          campana: leerCampana(),
          nombre: nombre.trim(),
          rubro: rubroId,
          publico: variantes.publico ? publico : PUBLICO_PRODUCTO_FALLBACK,
          precio: Number(precio),
          icono: 'textile',
          imagenUrl: foto?.url || '',
          imagenViewerUrl: foto?.viewerUrl || '',
          thumbUrl: foto?.thumbUrl || '',
          precioOriginal: enOferta && precioAntes ? Number(precioAntes) : null,
          plan: 'basico',
          descripcionCorta: (resumen || descripcion.split('\n')[0] || '').slice(0, 140),
          descripcionLarga: descripcion,
          talles: variantes.talles ? lista(talles) : [],
          colores: variantes.colores ? lista(colores) : [],
          materiales: '',
          compraMinima: 1,
          stock: esContacto || sinStock ? null : Math.max(0, Number(stock) || 0),
          ...(esContacto ? { atributos: { ...atributos, ...(tipo === 'inmuebles' ? { operacion } : {}) } } : {}),
        }),
      }).then((r) => r.json())
      if (d.error) return setError(d.error)
      setPublicado({ id: d.id, nombre: nombre.trim() })
      ir('listo')
      onPublicado()
    } catch {
      setError('No se pudo publicar. Revisá tu conexión y probá de nuevo.')
    } finally {
      setPublicando(false)
    }
  }

  function otroProducto() {
    setNombre(''); setCatId(''); setRubroId(''); setSugerida(null); setEligiendoOtra(false); setFoto(null)
    setPrecio(''); setEnOferta(false); setPrecioAntes(''); setStock('1'); setSinStock(false)
    setPublico(PUBLICO_PRODUCTO_FALLBACK); setTalles(''); setColores(''); setDescripcion(''); setResumen('')
    setAtributos({}); setOperacion('Venta')
    setPublicado(null)
    ir('inicio')
  }

  const boton = 'px-5 py-2.5 rounded-lg border-none bg-teal text-white font-body text-sm font-semibold disabled:opacity-40'
  const tituloPaso = 'font-display text-xl font-bold text-ink mb-1'
  const ayuda = 'font-body text-sm text-inksoft mb-4'

  // ── Pantalla inicial: "¿Qué producto querés publicar?" ──
  if (paso === 'inicio') {
    return (
      <div className="py-2">
        <div className="flex justify-center gap-1 border-b border-line mb-6 overflow-x-auto" role="tablist" aria-label="Qué querés publicar">
          {([
            { id: 'productos', icono: '🛍️', label: 'Productos' },
            { id: 'vehiculos', icono: '🚗', label: 'Vehículos' },
            { id: 'inmuebles', icono: '🏠', label: 'Inmuebles' },
            { id: 'servicios', icono: '🛠️', label: 'Servicios' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tipo === t.id}
              onClick={() => { setTipo(t.id); setSugerida(null); setCatId(''); setRubroId(''); setAtributos({}); setError('') }}
              className={`shrink-0 px-4 sm:px-6 pt-2 pb-2.5 border-0 border-b-2 bg-transparent font-body text-sm font-semibold ${tipo === t.id ? 'border-teal text-teal' : 'border-transparent text-ink'}`}
            >
              <div className="text-lg leading-none mb-1">{t.icono}</div>
              {t.label}
            </button>
          ))}
        </div>

        {tipo === 'servicios' ? (
          <div className="bg-panel border border-line rounded-2xl shadow-sm p-6 max-w-2xl mx-auto text-center">
            <div className="font-display text-2xl font-bold text-ink mb-2">🛠️ Ofrecé tus servicios</div>
            <div className="font-body text-sm text-inksoft mb-5">Electricistas, plomeros, abogados, médicos, clases, diseño… Armá tu perfil profesional con tus trabajos, horarios y precios, y te contactan por WhatsApp o te reservan un turno.</div>
            <Link href="/publicar-servicio" className="inline-block px-5 py-3 rounded-lg bg-teal text-white font-body text-sm font-semibold no-underline">Crear mi perfil de servicios</Link>
          </div>
        ) : (
        <>
        <div className="text-center font-display text-2xl font-bold text-ink mb-5">✨ ¿Qué {tipo === 'vehiculos' ? 'vehículo' : tipo === 'inmuebles' ? 'inmueble' : 'producto'} querés publicar?</div>
        <div className="bg-panel border border-line rounded-2xl shadow-sm p-4 max-w-2xl mx-auto">
          <form onSubmit={(e) => { e.preventDefault(); empezarConTitulo() }} className="flex gap-2 items-center">
            <input
              autoFocus
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder={tipo === 'vehiculos' ? 'Ej: Toyota Corolla 2015' : tipo === 'inmuebles' ? 'Ej: Casa de 3 dormitorios con garaje' : 'Ej: Zapatillas deportivas blancas'}
              className="flex-1 min-w-0 px-2 py-3 border-none outline-none font-body text-base bg-transparent"
              aria-label="Título del producto"
            />
            <button type="submit" disabled={nombre.trim().length < 3} className={boton}>Continuar</button>
          </form>
          <div className="border-t border-line mt-2 pt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => fotoInicioRef.current?.click()} disabled={subiendo} className="px-3 py-2 rounded-full border border-line bg-panel font-body text-sm text-ink">
              {subiendo ? '⏳ Subiendo foto…' : '📷 Empezar con una foto'}
            </button>
            <input ref={fotoInicioRef} type="file" accept="image/*" className="hidden" onChange={(e) => { subirFoto(e.target.files?.[0] || null, true); e.target.value = '' }} />
            <span className="flex-1" />
            {tipo === 'productos' && <button type="button" onClick={onExcel} className="px-3 py-2 rounded-full border-none bg-transparent font-body text-sm text-ink">📊 Publicar varios (Excel)</button>}
          </div>
        </div>
        {error && <div className="font-body text-sm text-maroon text-center mt-3">{error}</div>}
        {tipo === 'productos' && (
          <div className="text-center mt-4">
            <button type="button" onClick={onFormularioCompleto} className="font-body text-xs text-inksoft underline bg-transparent border-none">Prefiero el formulario completo</button>
          </div>
        )}
        </>
        )}
      </div>
    )
  }

  // ── Publicado ──
  if (paso === 'listo' && publicado) {
    return (
      <div className="bg-panel border border-line rounded-2xl p-6 max-w-2xl mx-auto text-center">
        <div className="text-5xl mb-2">🎉</div>
        <div className="font-display text-xl font-bold text-ink">¡Listo! Ya publicaste “{publicado.nombre}”</div>
        <div className="font-body text-sm text-inksoft mb-5">Ya aparece en el catálogo y los compradores lo pueden ver y comprar.</div>
        <div className="flex flex-wrap justify-center gap-2">
          <Link href={`/producto/${publicado.id}`} className="px-4 py-2.5 rounded-lg border border-line bg-panel text-ink font-body text-sm font-semibold no-underline">👀 Ver cómo quedó</Link>
          <Link href={verMiTienda} className="px-4 py-2.5 rounded-lg border border-line bg-panel text-ink font-body text-sm font-semibold no-underline">🛍️ Ver mi tienda</Link>
          <button type="button" onClick={otroProducto} className={boton}>➕ Publicar otro</button>
        </div>
      </div>
    )
  }

  // ── Pasos con barra de progreso ──
  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center gap-3 mb-3">
        <button type="button" onClick={atras} className="font-body text-sm text-ink bg-transparent border-none">‹ Atrás</button>
        <div className="flex-1 h-1.5 rounded-full bg-panelalt overflow-hidden" role="progressbar" aria-valuemin={1} aria-valuemax={pasos.length} aria-valuenow={numero}>
          <div className="h-full bg-teal rounded-full transition-all" style={{ width: `${(numero / pasos.length) * 100}%` }} />
        </div>
        <span className="font-body text-xs text-inksoft whitespace-nowrap">Paso {numero} de {pasos.length}</span>
      </div>

      <div className="bg-panel border border-line rounded-2xl p-5 sm:p-6">
        {paso === 'categoria' && (
          <>
            <div className={tituloPaso}>Elegí la categoría</div>
            <div className={ayuda}>Así te encuentran los compradores. {foto ? '' : <>Producto: <b className="text-ink">{nombre}</b></>}</div>
            {foto && (
              <label className="block font-body text-xs text-inksoft mb-3">
                Título
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} className="w-full mt-1 px-3 py-2.5 rounded-lg border border-line font-body text-sm text-ink" placeholder="Ej: Buzo con capucha negro" />
              </label>
            )}
            {detectando && <div className="font-body text-sm text-teal mb-3">✨ Buscando la mejor categoría…</div>}
            {sugerida && !eligiendoOtra && (
              <div className="border-2 border-teal bg-tealsoft rounded-xl p-4 mb-3">
                <div className="font-body text-[11px] text-teal font-semibold mb-0.5">✨ CATEGORÍA SUGERIDA</div>
                <div className="font-body text-base text-ink font-semibold">{textoCategoria(sugerida.catId, sugerida.rubroId)}</div>
              </div>
            )}
            {tipo === 'inmuebles' && (
              <div className="mb-3">
                <div className="font-body text-sm font-semibold text-ink mb-1.5">¿Qué tipo de inmueble es?</div>
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {gruposDe(categoriasVisibles[0] || { id: '', label: '', rubros: [] }).map((g) => (
                    <button key={g.id} type="button" onClick={() => elegirInmueble(g.id, operacion)} className={`px-3.5 py-2 rounded-lg border font-body text-sm ${rubro?.grupoId === g.id || rubroId === g.id ? 'border-maroon bg-maroonsoft text-maroon font-semibold' : 'border-line bg-panel text-ink'}`}>{g.label}</button>
                  ))}
                </div>
                <div className="font-body text-sm font-semibold text-ink mb-1.5">¿Venta o alquiler?</div>
                <div className="flex flex-wrap gap-1.5">
                  {OPERACIONES_INMUEBLE.map((o) => (
                    <button key={o} type="button" onClick={() => { setOperacion(o); const g = rubro?.grupoId || rubroId; if (g) elegirInmueble(g, o) }} className={`px-3.5 py-2 rounded-lg border font-body text-sm ${operacion === o ? 'border-maroon bg-maroonsoft text-maroon font-semibold' : 'border-line bg-panel text-ink'}`}>{o}</button>
                  ))}
                </div>
              </div>
            )}
            {tipo !== 'inmuebles' && (eligiendoOtra || (!sugerida && !detectando)) && (
              <div className="grid gap-2 mb-3">
                <select value={catId} onChange={(e) => { setCatId(e.target.value); setRubroId(categorias.find((c) => c.id === e.target.value)?.rubros[0]?.id || '') }} className="px-3 py-2.5 rounded-lg border border-line font-body text-sm bg-panel" aria-label="Categoría">
                  <option value="">Elegí una categoría…</option>
                  {categoriasVisibles.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
                {categoria && (
                  <select value={rubroId} onChange={(e) => setRubroId(e.target.value)} className="px-3 py-2.5 rounded-lg border border-line font-body text-sm bg-panel" aria-label="Tipo de producto">
                    {categoria.rubros.filter((r) => !r.grupoId).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                    {gruposDe(categoria).map((g) => (
                      <optgroup key={g.id} label={g.label}>
                        {g.rubros.map((r) => <option key={r.id} value={r.id}>{r.label}{r.label === 'Otros' ? ` (${g.label})` : ''}</option>)}
                      </optgroup>
                    ))}
                  </select>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <button type="button" onClick={siguiente} disabled={!rubroId || detectando || !nombre.trim()} className={boton}>Continuar</button>
              {tipo !== 'inmuebles' && sugerida && !eligiendoOtra && <button type="button" onClick={() => setEligiendoOtra(true)} className="font-body text-sm text-teal underline bg-transparent border-none">No es esta, elegir otra</button>}
            </div>
          </>
        )}

        {paso === 'foto' && (
          <>
            <div className={tituloPaso}>Agregá una foto</div>
            <div className={ayuda}>Las publicaciones con buena foto se venden mucho más. Usá luz natural y fondo liso.</div>
            <label className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed cursor-pointer min-h-[200px] ${foto ? 'border-line bg-panel' : 'border-teal bg-tealsoft'}`}>
              {foto ? (
                <img src={foto.vista} alt="Foto del producto" className="max-h-56 object-contain rounded-lg" />
              ) : (
                <>
                  <span className="text-4xl">📷</span>
                  <span className="font-body text-sm font-semibold text-teal">{subiendo ? 'Subiendo…' : 'Sacar o elegir foto'}</span>
                </>
              )}
              <input type="file" accept="image/*" className="hidden" disabled={subiendo} onChange={(e) => { subirFoto(e.target.files?.[0] || null); e.target.value = '' }} />
            </label>
            {foto && !subiendo && <div className="font-body text-xs text-inksoft text-center mt-1">Tocá la foto para cambiarla</div>}
            {subiendo && foto && <div className="font-body text-xs text-teal text-center mt-1">Subiendo…</div>}
            <label className="flex items-center gap-2 font-body text-sm text-ink mt-3">
              <input type="checkbox" checked={fondoBlanco} onChange={(e) => setFondoBlanco(e.target.checked)} />
              🪄 Dejar la foto con fondo blanco (IA)
            </label>
            <div className="flex flex-wrap items-center gap-3 mt-4">
              <button type="button" onClick={siguiente} disabled={subiendo || !foto} className={boton}>Continuar</button>
              {!foto && <button type="button" onClick={siguiente} className="font-body text-sm text-inksoft underline bg-transparent border-none">Seguir sin foto</button>}
            </div>
          </>
        )}

        {paso === 'datos' && (
          <>
            <div className={tituloPaso}>{tipo === 'vehiculos' ? 'Datos del vehículo' : 'Datos del inmueble'}</div>
            <div className={ayuda}>Completá lo que sepas: con más datos te contactan los interesados de verdad.</div>
            <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
              {campos.map((c) => (
                <label key={c.id} className="font-body text-xs text-inksoft">
                  {c.label}{c.sufijo ? ` (${c.sufijo})` : ''}
                  {c.tipo === 'opciones' ? (
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {c.opciones!.map((o) => (
                        <button key={o} type="button" onClick={() => setAtributos({ ...atributos, [c.id]: atributos[c.id] === o ? '' : o })} className={`px-3 py-1.5 rounded-lg border font-body text-sm ${atributos[c.id] === o ? 'border-maroon bg-maroonsoft text-maroon font-semibold' : 'border-line bg-panel text-ink'}`}>{o}</button>
                      ))}
                    </div>
                  ) : (
                    <input
                      value={atributos[c.id] || ''}
                      onChange={(e) => setAtributos({ ...atributos, [c.id]: e.target.value })}
                      inputMode={c.tipo === 'numero' ? 'numeric' : undefined}
                      placeholder={c.ej ? `Ej: ${c.ej}` : ''}
                      className="w-full mt-1 px-3 py-2.5 rounded-lg border border-line font-body text-sm text-ink"
                    />
                  )}
                </label>
              ))}
            </div>
            <button type="button" onClick={siguiente} className={`${boton} mt-4`}>Continuar</button>
          </>
        )}

        {paso === 'precio' && (
          <>
            <div className={tituloPaso}>¿Cuánto cuesta?</div>
            <div className={ayuda}>{tipo === 'inmuebles' && operacion === 'Alquiler' ? 'El alquiler por mes.' : tipo === 'inmuebles' && operacion === 'Anticrético' ? 'El monto del anticrético.' : 'El precio final que paga el comprador.'}</div>
            <div className="flex items-center gap-2 border border-line rounded-xl px-4 py-3 mb-3 max-w-xs focus-within:border-teal">
              <span className="font-display text-xl text-inksoft">{simbolo}</span>
              <input type="number" inputMode="decimal" min={0} autoFocus value={precio} onChange={(e) => setPrecio(e.target.value)} placeholder="0" className="flex-1 min-w-0 border-none outline-none font-display text-2xl text-ink bg-transparent" aria-label="Precio" />
            </div>
            <label className="flex items-center gap-2 font-body text-sm text-ink mb-2">
              <input type="checkbox" checked={enOferta} onChange={(e) => setEnOferta(e.target.checked)} />
              🔥 Está en oferta (mostrar el precio anterior tachado)
            </label>
            {enOferta && (
              <div className="flex items-center gap-2 border border-line rounded-lg px-3 py-2 mb-3 max-w-xs">
                <span className="font-body text-sm text-inksoft">Antes {simbolo}</span>
                <input type="number" inputMode="decimal" min={0} value={precioAntes} onChange={(e) => setPrecioAntes(e.target.value)} className="flex-1 min-w-0 border-none outline-none font-body text-base text-ink bg-transparent" aria-label="Precio anterior" />
              </div>
            )}
            {!esContacto && (
            <>
            <div className="font-display text-lg font-bold text-ink mt-4 mb-1">¿Cuántas unidades tenés?</div>
            <div className="flex items-center gap-3 mb-2">
              <div className={`inline-flex items-center border border-line rounded-lg ${sinStock ? 'opacity-40' : ''}`}>
                <button type="button" disabled={sinStock} onClick={() => setStock(String(Math.max(0, (Number(stock) || 0) - 1)))} className="w-10 h-10 bg-transparent border-none text-lg" aria-label="Una menos">−</button>
                <input type="number" min={0} disabled={sinStock} value={stock} onChange={(e) => setStock(e.target.value)} className="w-14 text-center border-none outline-none font-body text-base bg-transparent" aria-label="Unidades" />
                <button type="button" disabled={sinStock} onClick={() => setStock(String((Number(stock) || 0) + 1))} className="w-10 h-10 bg-transparent border-none text-lg" aria-label="Una más">+</button>
              </div>
              <label className="flex items-center gap-1.5 font-body text-xs text-inksoft">
                <input type="checkbox" checked={sinStock} onChange={(e) => setSinStock(e.target.checked)} /> No llevar la cuenta
              </label>
            </div>
            <div className="font-body text-[11px] text-inksoft">Se descuenta solo con cada venta y avisa cuando se agota.</div>
            </>
            )}
            {esContacto && <div className="font-body text-[11px] text-inksoft mt-2">Los interesados te escriben por WhatsApp (no se compra con carrito).</div>}
            <button type="button" onClick={siguiente} disabled={!(Number(precio) > 0)} className={`${boton} mt-4`}>Continuar</button>
          </>
        )}

        {paso === 'detalles' && (
          <>
            <div className={tituloPaso}>Detalles del producto</div>
            <div className={ayuda}>Solo lo que tenés disponible.</div>
            {variantes.publico && (
              <div className="mb-4">
                <div className="font-body text-sm font-semibold text-ink mb-1.5">👤 ¿Para quién es?</div>
                <div className="flex flex-wrap gap-1.5">
                  {PUBLICOS_PRODUCTO.map((p) => (
                    <button key={p.id} type="button" onClick={() => setPublico(p.id)} className={`px-3.5 py-2 rounded-lg border font-body text-sm ${publico === p.id ? 'border-maroon bg-maroonsoft text-maroon font-semibold' : 'border-line bg-panel text-ink'}`}>
                      {p.id === 'unisex' ? 'Para todos' : p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {variantes.talles && (
              <ElegirVariantes titulo={variantes.talles === 'calzado' ? '📏 Números que tenés' : '📏 Talles que tenés'} ayuda="Tocá los que tenés disponibles." opciones={TALLES_RAPIDOS[variantes.talles]} valor={talles} onCambio={setTalles} />
            )}
            {variantes.colores && <ElegirVariantes titulo="🎨 Colores" ayuda="Opcional." opciones={COLORES_RAPIDOS} valor={colores} onCambio={setColores} />}
            <button type="button" onClick={siguiente} className={boton}>Continuar</button>
          </>
        )}

        {paso === 'descripcion' && (
          <>
            <div className={tituloPaso}>Describí tu producto</div>
            <div className={ayuda}>Material, medidas, estado, para qué sirve. Responde las dudas antes de que pregunten.</div>
            <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej: Buzo de algodón frizado, muy abrigado. Capucha con cordón y bolsillo canguro." className="w-full min-h-[140px] px-3.5 py-3 rounded-lg border border-line font-body text-sm" />
            <div className="flex flex-wrap items-center gap-3 mt-3">
              <button type="button" onClick={escribirConIA} disabled={escribiendo} className="px-4 py-2 rounded-lg border border-teal bg-tealsoft text-teal font-body text-sm font-semibold disabled:opacity-50">
                {escribiendo ? '✨ Escribiendo…' : descripcion ? '✨ Mejorarla con IA' : '✨ Escribirla con IA'}
              </button>
              <button type="button" onClick={siguiente} className={boton}>Continuar</button>
            </div>
          </>
        )}

        {paso === 'revisar' && (
          <>
            <div className={tituloPaso}>Revisá y publicá</div>
            <div className={ayuda}>Así lo van a ver los compradores. Tocá &quot;Cambiar&quot; para corregir algo.</div>
            <div className="flex gap-4 flex-wrap border border-line rounded-xl p-4 mb-4">
              <div className="w-32 h-32 rounded-lg bg-panelalt overflow-hidden flex items-center justify-center shrink-0">
                {foto ? <img src={foto.vista} alt="" className="w-full h-full object-cover" /> : <span className="text-3xl">📦</span>}
              </div>
              <div className="flex-1 min-w-[180px]">
                <div className="font-body text-xs text-inksoft">{textoCategoria(catId, rubroId)}</div>
                <div className="font-display text-lg font-bold text-ink leading-tight">{nombre}</div>
                {enOferta && precioAntes && <div className="font-body text-sm text-inksoft line-through">{simbolo} {Number(precioAntes).toLocaleString('es-BO')}</div>}
                <div className="font-display text-2xl font-bold text-ink">{simbolo} {Number(precio || 0).toLocaleString('es-BO')}</div>
                {esContacto && (
                  <div className="font-body text-xs text-ink mt-1">
                    {filasAtributos({ ...atributos, ...(tipo === 'inmuebles' ? { operacion } : {}) }).map((f) => `${f.label}: ${f.valor}`).join(' · ')}
                  </div>
                )}
                <div className="font-body text-xs text-inksoft mt-1">
                  {esContacto ? '💬 Te contactan por WhatsApp' : sinStock ? 'Sin control de stock' : `${Number(stock) || 0} disponible(s)`}
                  {variantes.talles && talles ? ` · ${variantes.talles === 'calzado' ? 'Números' : 'Talles'}: ${talles}` : ''}
                  {variantes.colores && colores ? ` · Colores: ${colores}` : ''}
                </div>
              </div>
            </div>
            {descripcion && <div className="font-body text-sm text-ink whitespace-pre-line bg-panelalt rounded-lg p-3 mb-4 max-h-40 overflow-y-auto">{descripcion}</div>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 mb-5 font-body text-xs">
              {pasos.filter((p) => p !== 'revisar').map((p) => (
                <button key={p} type="button" onClick={() => ir(p)} className="text-teal underline bg-transparent border-none p-0">
                  Cambiar {p === 'categoria' ? 'título o categoría' : p === 'foto' ? 'foto' : p === 'datos' ? 'datos' : p === 'precio' ? (esContacto ? 'precio' : 'precio o stock') : p === 'detalles' ? 'detalles' : 'descripción'}
                </button>
              ))}
            </div>
            <button type="button" onClick={publicar} disabled={publicando} className="w-full py-3 rounded-lg border-none bg-maroon text-white font-body text-base font-semibold disabled:opacity-60">
              {publicando ? 'Publicando…' : '🚀 Publicar'}
            </button>
          </>
        )}

        {error && <div className="font-body text-sm text-maroon mt-3">{error}</div>}
      </div>
    </div>
  )
}
