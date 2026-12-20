'use client'

import { useEffect, useState } from 'react'
import { buscarCiudad } from '@/data/ciudades'
import { useTodasLasCiudades } from '@/lib/ciudad'

// Admin → General → "🤖 Agentes": los agentes del bot, qué hicieron (7 días),
// sus tareas programadas y los resultados (ver src/lib/agentesCentro.ts).

type Agente = { id: string; nombre: string; tipo: string; hace: string; eventos7d: number; errores7d: number; ultimo: string | null; tareas: number }
type Evento = { id: string; agente: string; at: string; actor: string; tipo: string; estado: string; accion: string; tienda: string; error: boolean }
type Tarea = { id: string; tipo: string; nombre: string; activa: boolean; frecuencia: 'diaria' | 'semanal' | 'manual'; diaSemana?: number; params: any; avisarWhatsapp: boolean; ultimaEjecucion?: string | null; ultimoResultado?: string | null; ultimoOk?: boolean | null }
type Ejecucion = { id: string; tareaId: string | null; tipo: string; agente: string; nombre: string; ok: boolean; resumen: string; detalle: any; origen: string; at: string }
type Datos = { agentes: Agente[]; eventos: Evento[]; tareas: Tarea[]; ejecuciones: Ejecucion[]; tipos: Record<string, { agente: string; nombre: string; ayuda: string }> }

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const REDES = ['Instagram', 'Facebook', 'TikTok', 'Estado de WhatsApp']
const cuando = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
const frecuenciaTexto = (t: Tarea) => (t.frecuencia === 'manual' ? 'Solo a mano' : t.frecuencia === 'semanal' ? `Cada ${DIAS[t.diaSemana ?? 1]} (09:00)` : 'Todos los días (09:00)')
const ESTADO: Record<string, string> = { recibido: '📥 recibido', respondido: '💬 respondió', propuesta: '📝 propuso', aprobado: '👍 aprobado', rechazado: '👎 rechazado', ejecutado: '✅ hecho', error: '⚠️ error', sin_tienda: '❔ sin tienda' }

const NUEVA = { tipo: 'publicidad_viral', nombre: '', frecuencia: 'semanal', diaSemana: 1, avisarWhatsapp: false, params: { dias: 7, cuantos: 4, redes: REDES, rubro: '', ciudad: 'potosi' } }

export default function AgentesCentro({ password }: { password: string }) {
  const ciudades = useTodasLasCiudades()
  const [datos, setDatos] = useState<Datos | null>(null)
  const [vista, setVista] = useState<'agentes' | 'actividad' | 'tareas' | 'resultados'>('agentes')
  const [filtroAgente, setFiltroAgente] = useState('')
  const [nueva, setNueva] = useState<any>(null)
  const [trabajando, setTrabajando] = useState<string | null>(null)
  const [abierta, setAbierta] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [copiado, setCopiado] = useState('')

  const h = { 'x-admin-password': password }
  const cargar = () =>
    fetch('/api/admin/agentes', { headers: h })
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : (setDatos(d), setError(''))))
      .catch(() => setError('No se pudo cargar.'))
  useEffect(() => {
    if (password) cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [password])

  async function accion(body: any, clave: string) {
    setTrabajando(clave)
    setError('')
    try {
      const d = await fetch('/api/admin/agentes', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())
      if (d.error) setError(d.error)
      else if (d.ejecucion) {
        setAbierta(d.ejecucion.id)
        setVista('resultados')
      }
      await cargar()
      return d
    } finally {
      setTrabajando(null)
    }
  }

  const nombreAgente = (id: string) => datos?.agentes.find((a) => a.id === id)?.nombre || id
  const copiar = (clave: string, texto: string) => {
    navigator.clipboard?.writeText(texto).then(() => { setCopiado(clave); setTimeout(() => setCopiado(''), 1500) }).catch(() => {})
  }

  const pestaña = (id: typeof vista, label: string) => (
    <button onClick={() => setVista(id)} className={`font-body text-sm px-3 py-1.5 rounded-lg border ${vista === id ? 'border-ink bg-ink text-white' : 'border-line bg-panel text-ink'}`}>{label}</button>
  )

  return (
    <div className="bg-panel border border-line rounded-xl p-5 mb-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
        <div>
          <div className="font-display text-lg font-bold text-ink">🤖 Centro de agentes</div>
          <div className="font-body text-xs text-inksoft">Qué hace cada agente, qué hizo en los últimos 7 días y las tareas que les programás.</div>
        </div>
        <button onClick={cargar} className="font-body text-xs px-3 py-1.5 rounded-lg border border-line bg-panelalt text-ink">↻ Actualizar</button>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-4">
        {pestaña('agentes', '🤖 Agentes')}
        {pestaña('actividad', '📋 Actividad')}
        {pestaña('tareas', `⏰ Tareas${datos ? ` (${datos.tareas.length})` : ''}`)}
        {pestaña('resultados', '📄 Resultados')}
      </div>
      {error && <div className="font-body text-sm text-maroon bg-panelalt border border-line rounded-lg p-3 mb-3">{error}</div>}
      {!datos && !error && <div className="font-body text-sm text-inksoft">Cargando…</div>}

      {datos && vista === 'agentes' && (
        <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
          {datos.agentes.map((a) => (
            <div key={a.id} className={`border rounded-lg p-3 ${a.tipo === 'orquestador' ? 'border-ink bg-panelalt' : 'border-line'}`}>
              <div className="font-body text-sm font-semibold text-ink">{a.tipo === 'orquestador' ? '🧭 ' : ''}{a.nombre}</div>
              <div className="font-body text-[11px] text-inksoft mt-0.5 mb-2">{a.hace}</div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 font-body text-[11px] text-ink">
                <span><b className="tabular-nums">{a.eventos7d}</b> acciones (7 días)</span>
                {a.errores7d > 0 && <span className="text-maroon">⚠️ {a.errores7d} errores</span>}
                {a.tareas > 0 && <span>⏰ {a.tareas} tarea(s)</span>}
              </div>
              <div className="font-body text-[10px] text-inksoft mt-1">Última vez: {cuando(a.ultimo)}</div>
              <button onClick={() => { setFiltroAgente(a.id); setVista('actividad') }} className="font-body text-[11px] underline text-inksoft mt-1.5 bg-transparent border-none p-0">Ver qué hizo →</button>
            </div>
          ))}
        </div>
      )}

      {datos && vista === 'actividad' && (
        <>
          <select value={filtroAgente} onChange={(e) => setFiltroAgente(e.target.value)} className="font-body text-sm border border-line rounded-md px-2 py-1.5 bg-panel mb-2">
            <option value="">Todos los agentes</option>
            {datos.agentes.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
          <div className="border border-line rounded-lg overflow-hidden">
            {datos.eventos.filter((e) => !filtroAgente || e.agente === filtroAgente).map((e) => (
              <div key={e.id} className="px-3 py-2 border-b border-line last:border-0 font-body text-xs flex flex-wrap gap-x-2 items-baseline">
                <span className="text-inksoft tabular-nums">{cuando(e.at)}</span>
                <span className="font-semibold text-ink">{nombreAgente(e.agente)}</span>
                <span className="text-ink">{ESTADO[e.estado] || e.estado}</span>
                <span className="text-inksoft">{e.accion.replace(/^orquestador:[a-z_]+:/, '').replace(/_/g, ' ') || e.tipo.replace(/_/g, ' ')}</span>
                {e.tienda && <span className="text-inksoft">· {e.tienda}</span>}
                <span className="text-inksoft">· {e.actor === 'admin' ? 'vos' : 'vendedor'}</span>
              </div>
            ))}
            {!datos.eventos.some((e) => !filtroAgente || e.agente === filtroAgente) && <div className="font-body text-sm text-inksoft p-4 text-center">Sin actividad en los últimos 7 días.</div>}
          </div>
          <div className="font-body text-[11px] text-inksoft mt-1.5">Lo que pasó por el bot de WhatsApp en los últimos 7 días (hasta 80). Las tareas programadas están en Resultados.</div>
        </>
      )}

      {datos && vista === 'tareas' && (
        <>
          {datos.tareas.length === 0 && !nueva && (
            <div className="bg-panelalt border border-line rounded-lg p-3 mb-3 font-body text-sm text-ink">
              Todavía no hay tareas. Te sugiero empezar con una:
              <button
                onClick={() => accion({ accion: 'crear', tarea: { ...NUEVA, nombre: 'Publicidad viral de los lunes', frecuencia: 'semanal', diaSemana: 1 } }, 'sugerida')}
                disabled={!!trabajando}
                className="block mt-2 font-body text-xs px-3 py-1.5 rounded-md border border-teal text-teal bg-tealsoft"
              >
                ✨ Crear &quot;Publicidad viral&quot; todos los lunes
              </button>
            </div>
          )}
          {datos.tareas.map((t) => (
            <div key={t.id} className="border border-line rounded-lg p-3 mb-2">
              <div className="flex items-start gap-3 flex-wrap">
                <div className="flex-1 min-w-[200px]">
                  <div className="font-body text-sm font-semibold text-ink">{t.nombre}</div>
                  <div className="font-body text-[11px] text-inksoft">
                    {datos.tipos[t.tipo]?.nombre} · {nombreAgente(datos.tipos[t.tipo]?.agente)} · {frecuenciaTexto(t)}
                    {t.tipo === 'prospeccion' && t.params?.rubro ? ` · ${t.params.rubro} en ${buscarCiudad(t.params.ciudad || 'potosi').nombre}` : ''}
                    {t.avisarWhatsapp ? ' · avisa por WhatsApp' : ''}
                  </div>
                  <div className={`font-body text-[11px] mt-1 ${t.ultimoOk === false ? 'text-maroon' : 'text-ink'}`}>
                    {t.ultimaEjecucion ? `Última vez (${cuando(t.ultimaEjecucion)}): ${t.ultimoResultado}` : 'Todavía no corrió.'}
                  </div>
                </div>
                <label className="font-body text-xs flex items-center gap-1.5">
                  <input type="checkbox" checked={t.activa} disabled={!!trabajando} onChange={(e) => accion({ accion: 'activar', id: t.id, activa: e.target.checked }, `a-${t.id}`)} />
                  Activa
                </label>
                <button onClick={() => accion({ accion: 'ejecutar', id: t.id }, `e-${t.id}`)} disabled={!!trabajando} className="font-body text-xs px-3 py-1.5 rounded-md bg-ink text-white border-none disabled:opacity-50">
                  {trabajando === `e-${t.id}` ? 'Trabajando…' : '▶ Ejecutar ahora'}
                </button>
                <button onClick={() => confirm(`¿Borrar la tarea "${t.nombre}"?`) && accion({ accion: 'borrar', id: t.id }, `b-${t.id}`)} disabled={!!trabajando} className="font-body text-xs px-2 py-1.5 rounded-md border border-line bg-panel text-maroon">Borrar</button>
              </div>
            </div>
          ))}

          {!nueva ? (
            <button onClick={() => setNueva(JSON.parse(JSON.stringify(NUEVA)))} className="font-body text-xs px-3 py-1.5 rounded-md border border-line bg-panelalt text-ink mt-1">＋ Nueva tarea</button>
          ) : (
            <div className="border border-ink rounded-lg p-3 mt-2">
              <div className="font-body text-sm font-semibold text-ink mb-2">Nueva tarea</div>
              <select value={nueva.tipo} onChange={(e) => setNueva({ ...nueva, tipo: e.target.value })} className="w-full font-body text-sm border border-line rounded-md px-2 py-2 bg-panel mb-1">
                {Object.entries(datos.tipos).map(([id, x]) => <option key={id} value={id}>{x.nombre} — {nombreAgente(x.agente)}</option>)}
              </select>
              <div className="font-body text-[11px] text-inksoft mb-2">{datos.tipos[nueva.tipo]?.ayuda}</div>
              <input value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} placeholder="Nombre (ej. Publicidad del fin de semana)" className="w-full font-body text-sm border border-line rounded-md px-2 py-2 mb-2" />
              <div className="flex flex-wrap gap-2 mb-2 items-center">
                <select value={nueva.frecuencia} onChange={(e) => setNueva({ ...nueva, frecuencia: e.target.value })} className="font-body text-sm border border-line rounded-md px-2 py-2 bg-panel">
                  <option value="diaria">Todos los días</option>
                  <option value="semanal">Una vez por semana</option>
                  <option value="manual">Solo cuando yo la ejecute</option>
                </select>
                {nueva.frecuencia === 'semanal' && (
                  <select value={nueva.diaSemana} onChange={(e) => setNueva({ ...nueva, diaSemana: Number(e.target.value) })} className="font-body text-sm border border-line rounded-md px-2 py-2 bg-panel">
                    {DIAS.map((d, i) => <option key={d} value={i}>los {d}</option>)}
                  </select>
                )}
                {nueva.frecuencia !== 'manual' && <span className="font-body text-[11px] text-inksoft">a las 09:00 de Bolivia</span>}
              </div>
              {nueva.tipo === 'publicidad_viral' && (
                <div className="mb-2">
                  <div className="flex flex-wrap gap-2 items-center font-body text-xs mb-1.5">
                    Mirar los últimos
                    <select value={nueva.params.dias} onChange={(e) => setNueva({ ...nueva, params: { ...nueva.params, dias: Number(e.target.value) } })} className="border border-line rounded-md px-1.5 py-1 bg-panel">
                      {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} días</option>)}
                    </select>
                    y escribir para los
                    <select value={nueva.params.cuantos} onChange={(e) => setNueva({ ...nueva, params: { ...nueva.params, cuantos: Number(e.target.value) } })} className="border border-line rounded-md px-1.5 py-1 bg-panel">
                      {[3, 4, 5, 6, 8].map((d) => <option key={d} value={d}>{d} mejores</option>)}
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-3 font-body text-xs">
                    {REDES.map((r) => (
                      <label key={r} className="flex items-center gap-1">
                        <input type="checkbox" checked={nueva.params.redes.includes(r)} onChange={(e) => setNueva({ ...nueva, params: { ...nueva.params, redes: e.target.checked ? [...nueva.params.redes, r] : nueva.params.redes.filter((x: string) => x !== r) } })} />
                        {r}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {nueva.tipo === 'prospeccion' && (
                <div className="flex flex-wrap gap-2 mb-2">
                  <input value={nueva.params.rubro} onChange={(e) => setNueva({ ...nueva, params: { ...nueva.params, rubro: e.target.value } })} placeholder="Rubro (ej. ropa, celulares)" className="font-body text-sm border border-line rounded-md px-2 py-2" />
                  <select value={nueva.params.ciudad} onChange={(e) => setNueva({ ...nueva, params: { ...nueva.params, ciudad: e.target.value } })} className="font-body text-sm border border-line rounded-md px-2 py-2 bg-panel">
                    {ciudades.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                </div>
              )}
              <label className="flex items-center gap-2 font-body text-xs text-ink mb-3">
                <input type="checkbox" checked={nueva.avisarWhatsapp} onChange={(e) => setNueva({ ...nueva, avisarWhatsapp: e.target.checked })} />
                Avisarme por WhatsApp cuando termine (llega si le escribiste al bot en las últimas 24 h)
              </label>
              <div className="flex gap-2">
                <button
                  disabled={!!trabajando || (nueva.tipo === 'prospeccion' && !nueva.params.rubro.trim())}
                  onClick={async () => { const d = await accion({ accion: 'crear', tarea: nueva }, 'crear'); if (d?.ok) setNueva(null) }}
                  className="font-body text-xs px-3 py-1.5 rounded-md bg-ink text-white border-none disabled:opacity-50"
                >
                  Guardar tarea
                </button>
                <button
                  disabled={!!trabajando || (nueva.tipo === 'prospeccion' && !nueva.params.rubro.trim())}
                  onClick={() => accion({ accion: 'ejecutar', tarea: { ...nueva, nombre: nueva.nombre || datos.tipos[nueva.tipo]?.nombre } }, 'probar')}
                  className="font-body text-xs px-3 py-1.5 rounded-md border border-line bg-panel text-ink disabled:opacity-50"
                >
                  {trabajando === 'probar' ? 'Trabajando…' : '▶ Probar ahora (sin guardar)'}
                </button>
                <button onClick={() => setNueva(null)} className="font-body text-xs underline text-inksoft bg-transparent border-none">Cancelar</button>
              </div>
            </div>
          )}
        </>
      )}

      {datos && vista === 'resultados' && (
        <div>
          {datos.ejecuciones.length === 0 && <div className="font-body text-sm text-inksoft">Todavía no corrió ninguna tarea. Andá a ⏰ Tareas y tocá &quot;Ejecutar ahora&quot;.</div>}
          {datos.ejecuciones.map((e) => (
            <div key={e.id} className="border border-line rounded-lg mb-2">
              <button onClick={() => setAbierta(abierta === e.id ? null : e.id)} className="w-full text-left px-3 py-2 bg-transparent border-none">
                <div className="font-body text-sm text-ink"><b>{e.ok ? '✅' : '⚠️'} {e.nombre}</b> <span className="text-inksoft text-xs">· {nombreAgente(e.agente)} · {cuando(e.at)} · {e.origen === 'cron' ? 'automática' : 'a mano'}</span></div>
                <div className="font-body text-xs text-inksoft">{e.resumen}</div>
              </button>
              {abierta === e.id && e.detalle && (
                <div className="px-3 pb-3">
                  {e.tipo === 'publicidad_viral' && (e.detalle.publicidades || []).map((p: any, i: number) => {
                    const completo = `${p.gancho}\n\n${p.texto}\n\n${p.link}\n\n${(p.hashtags || []).join(' ')}`
                    return (
                      <div key={i} className="border border-line rounded-lg p-3 mb-2 flex gap-3">
                        {p.imagenUrl && <img src={p.imagenUrl} alt="" className="w-16 h-16 object-cover rounded-md border border-line shrink-0" />}
                        <div className="min-w-0 flex-1">
                          <div className="font-body text-xs text-inksoft">{p.producto} · <b className="text-ink">{p.red}</b> · {p.horario}</div>
                          <div className="font-body text-[11px] text-teal mb-1">💡 {p.porQue}</div>
                          <div className="font-body text-sm text-ink font-semibold">{p.gancho}</div>
                          <div className="font-body text-sm text-ink whitespace-pre-line">{p.texto}</div>
                          <div className="font-body text-xs text-inksoft mt-1">{(p.hashtags || []).join(' ')}</div>
                          {p.ideaVisual && <div className="font-body text-[11px] text-inksoft mt-1">📸 {p.ideaVisual}</div>}
                          <div className="flex gap-2 mt-2">
                            <button onClick={() => copiar(`${e.id}-${i}`, completo)} className="font-body text-xs px-2.5 py-1 rounded-md border border-line bg-panelalt text-ink">{copiado === `${e.id}-${i}` ? '✓ Copiado' : '📋 Copiar texto'}</button>
                            <a href={p.link} target="_blank" rel="noreferrer" className="font-body text-xs px-2.5 py-1 rounded-md border border-line bg-panel text-ink no-underline">Ver producto</a>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                  {e.tipo === 'publicidad_viral' && e.detalle.ranking?.length > 0 && (
                    <div className="font-body text-[11px] text-inksoft mt-1">
                      Ranking: {e.detalle.ranking.map((r: any) => `${r.nombre} (${r.vistas} vistas, ${r.carrito} carrito, ${r.contactos} consultas, ${r.vendidas} vendidas)`).join(' · ')}
                    </div>
                  )}
                  {e.tipo === 'prospeccion' && (e.detalle.creados || []).map((c: any) => (
                    <div key={c.id} className="font-body text-xs text-ink py-1 border-b border-line last:border-0">
                      <b>{c.nombre}</b> · potencial {c.puntaje ?? '?'}/10 {c.tieneCelular && c.whatsapp ? <a href={`https://wa.me/${c.whatsapp}?text=${encodeURIComponent(c.mensaje || '')}`} target="_blank" rel="noreferrer">📱 escribirle</a> : '☎️ sin celular'}
                    </div>
                  ))}
                  {e.tipo === 'resumen_plataforma' && (
                    <div className="font-body text-xs text-ink">
                      Hoy: {e.detalle.hoy?.pedidos} pedidos · ventas {e.detalle.hoy?.ventas} · {e.detalle.hoy?.usuarios ?? '?'} usuarios nuevos<br />
                      Semana: {e.detalle.semana?.pedidos} pedidos · ventas {e.detalle.semana?.ventas} · {e.detalle.semana?.usuarios ?? '?'} usuarios · {e.detalle.semana?.productos ?? '?'} productos nuevos
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
