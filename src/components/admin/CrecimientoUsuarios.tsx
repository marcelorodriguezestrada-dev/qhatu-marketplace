'use client'

import { useEffect, useMemo, useState } from 'react'
import { buscarCiudad } from '@/data/ciudades'

// Admin → Números → "👥 Nuevos usuarios": registros por día y el detalle de
// cada usuario para analizar (ver /api/admin/crecimiento).

type Usuario = { uid: string; email: string; nombre: string; dia: string; alta: string; ultimoIngreso: string | null; volvio: boolean; metodo: string; origen: string; pais: string; ciudad: string; tienda: string; esTienda: boolean; productos: number; compras: number; pausado: boolean }
type Conteo = { nombre: string; total: number }
type Datos = {
  dias: number; desde: string; hoy: string; totalUsuarios: number
  resumen: { nuevos: number; anterior: number; hoy: number; promedio: number; tiendas: number; compraron: number; volvieron: number }
  porDia: { dia: string; total: number; tiendas: number; compradores: number }[]
  porOrigen: Conteo[]; porMetodo: Conteo[]; porCiudad: Conteo[]; porPais: Conteo[]
  diaSemana: { dia: number; total: number }[]; horas: { hora: number; total: number }[]
  usuarios: Usuario[]
  error?: string
}

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
const METODO: Record<string, string> = { email: '✉️ Email', google: 'G Google', admin: '🛠️ Lo creaste vos' }
const PAIS: Record<string, string> = { BO: '🇧🇴 Bolivia', AR: '🇦🇷 Argentina', '—': 'Sin dato' }
const num = (n: number) => n.toLocaleString('es-BO')
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—')
const fechaCorta = (dia: string) => new Date(`${dia}T12:00:00Z`).toLocaleDateString('es-BO', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const cuando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

// Barras horizontales simples (una serie, el número escrito al lado).
function Ranking({ titulo, filas, etiqueta }: { titulo: string; filas: Conteo[]; etiqueta?: (n: string) => string }) {
  const max = Math.max(1, ...filas.map((f) => f.total))
  return (
    <div className="border border-line rounded-lg p-3">
      <div className="font-body text-xs font-semibold text-ink mb-2">{titulo}</div>
      {filas.length === 0 && <div className="font-body text-xs text-inksoft">Sin datos.</div>}
      {filas.slice(0, 8).map((f) => (
        <div key={f.nombre} className="mb-1.5">
          <div className="flex justify-between font-body text-xs text-ink"><span className="truncate pr-2">{etiqueta ? etiqueta(f.nombre) : f.nombre}</span><span className="tabular-nums text-inksoft">{f.total}</span></div>
          <div className="h-1.5 rounded-full bg-panelalt overflow-hidden"><div className="h-full bg-teal rounded-full" style={{ width: `${(f.total / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  )
}

export default function CrecimientoUsuarios({ password }: { password: string }) {
  const [dias, setDias] = useState(30)
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const [filtroDia, setFiltroDia] = useState('')
  const [filtroTipo, setFiltroTipo] = useState<'' | 'tiendas' | 'compradores' | 'compraron' | 'novolvieron'>('')
  const [buscar, setBuscar] = useState('')
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    if (!password) return
    setCargando(true)
    setFiltroDia('')
    fetch(`/api/admin/crecimiento?dias=${dias}`, { headers: { 'x-admin-password': password } })
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : (setDatos(d), setError(''))))
      .catch(() => setError('No se pudo cargar el reporte.'))
      .finally(() => setCargando(false))
  }, [password, dias])

  const lista = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    return (datos?.usuarios || []).filter((u) =>
      (!filtroDia || u.dia === filtroDia) &&
      (filtroTipo === 'tiendas' ? u.esTienda : filtroTipo === 'compradores' ? !u.esTienda : filtroTipo === 'compraron' ? u.compras > 0 : filtroTipo === 'novolvieron' ? !u.volvio : true) &&
      (!q || `${u.email} ${u.nombre} ${u.tienda} ${u.origen}`.toLowerCase().includes(q))
    )
  }, [datos, filtroDia, filtroTipo, buscar])

  function descargarCSV() {
    const col = ['Fecha de alta', 'Email', 'Nombre', 'Cómo entró', 'Origen', 'País', 'Ciudad', 'Tienda', 'Productos', 'Compras', 'Volvió', 'Último ingreso']
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const filas = lista.map((u) => [u.alta.slice(0, 16).replace('T', ' '), u.email, u.nombre, METODO[u.metodo] || u.metodo, u.origen, u.pais, u.ciudad ? buscarCiudad(u.ciudad).nombre : '', u.tienda, u.productos, u.compras, u.volvio ? 'sí' : 'no', u.ultimoIngreso ? u.ultimoIngreso.slice(0, 16).replace('T', ' ') : ''].map(esc).join(','))
    const blob = new Blob(['\ufeff' + [col.map(esc).join(','), ...filas].join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `usuarios-nuevos-${datos?.desde}-a-${datos?.hoy}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const r = datos?.resumen
  const variacion = r && r.anterior ? Math.round(((r.nuevos - r.anterior) / r.anterior) * 100) : null
  const maxDia = Math.max(1, ...(datos?.porDia || []).map((d) => d.total))
  const mejorDia = datos ? [...datos.porDia].sort((a, b) => b.total - a.total)[0] : null
  const mejorSemana = datos ? [...datos.diaSemana].sort((a, b) => b.total - a.total)[0] : null
  const mejorHora = datos ? [...datos.horas].sort((a, b) => b.total - a.total)[0] : null
  const mejorOrigen = datos?.porOrigen.find((o) => o.nombre !== 'directo')

  return (
    <div className="grid gap-5">
      <div className="bg-panel border border-line rounded-xl p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div className="font-display text-lg font-bold text-ink">👥 Nuevos usuarios</div>
            <div className="font-body text-xs text-inksoft">Cuántos se registran por día, de dónde vienen y qué hacen después.</div>
          </div>
          <div className="flex gap-1.5" role="group" aria-label="Período">
            {[7, 30, 90].map((n) => (
              <button key={n} onClick={() => setDias(n)} className={`font-body text-xs px-3 py-1.5 rounded-lg border ${dias === n ? 'border-ink bg-ink text-white' : 'border-line bg-panel text-ink'}`}>{n} días</button>
            ))}
          </div>
        </div>
        {error && <div className="font-body text-sm text-maroon mt-3">{error}</div>}
        {cargando && !datos && <div className="font-body text-sm text-inksoft mt-3">Cargando…</div>}

        {datos && r && (
          <>
            {/* Números principales */}
            <div className="grid gap-2.5 mt-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
              {[
                { t: `Nuevos (${dias} días)`, v: num(r.nuevos), s: variacion == null ? `${num(datos.totalUsuarios)} en total` : `${variacion >= 0 ? '▲' : '▼'} ${Math.abs(variacion)}% vs. los ${dias} días anteriores` },
                { t: 'Hoy', v: num(r.hoy), s: `promedio ${r.promedio.toFixed(1)} por día` },
                { t: 'Abrieron tienda', v: num(r.tiendas), s: `${pct(r.tiendas, r.nuevos)} de los nuevos` },
                { t: 'Compraron', v: num(r.compraron), s: `${pct(r.compraron, r.nuevos)} de los nuevos` },
                { t: 'Volvieron a entrar', v: num(r.volvieron), s: `${pct(r.volvieron, r.nuevos)} entró otro día` },
              ].map((k) => (
                <div key={k.t} className="border border-line rounded-lg p-3">
                  <div className="font-body text-[11px] text-inksoft">{k.t}</div>
                  <div className="font-display text-2xl font-bold text-ink tabular-nums">{k.v}</div>
                  <div className="font-body text-[10px] text-inksoft">{k.s}</div>
                </div>
              ))}
            </div>

            {/* Registros por día: tocá una barra para ver quiénes fueron */}
            <div className="font-body text-sm font-semibold text-ink mt-5 mb-1">Registros por día</div>
            <div className="font-body text-[11px] text-inksoft mb-2">Tocá una barra para ver quiénes se registraron ese día.</div>
            <div className="relative">
              <div className="flex items-end gap-[2px] h-36 border-b border-line">
                {datos.porDia.map((d, i) => (
                  <button
                    key={d.dia}
                    type="button"
                    onClick={() => setFiltroDia(filtroDia === d.dia ? '' : d.dia)}
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                    aria-label={`${fechaCorta(d.dia)}: ${d.total} registros`}
                    className="flex-1 h-full flex items-end bg-transparent border-none p-0 cursor-pointer"
                  >
                    <div className={`w-full rounded-t-[4px] ${filtroDia === d.dia ? 'bg-maroon' : 'bg-teal'}`} style={{ height: `${(d.total / maxDia) * 100}%`, minHeight: d.total ? 3 : 0, opacity: filtroDia && filtroDia !== d.dia ? 0.4 : 1 }} />
                  </button>
                ))}
              </div>
              {hover != null && (
                <div className="absolute -top-2 font-body text-[11px] bg-ink text-white rounded-md px-2 py-1 pointer-events-none whitespace-nowrap" style={hover < datos.porDia.length / 2 ? { left: `${(hover / datos.porDia.length) * 100}%` } : { right: `${(1 - (hover + 1) / datos.porDia.length) * 100}%` }}>
                  {fechaCorta(datos.porDia[hover].dia)}: <b>{datos.porDia[hover].total}</b> ({datos.porDia[hover].tiendas} tiendas, {datos.porDia[hover].compradores} compradores)
                </div>
              )}
            </div>
            <div className="flex justify-between font-body text-[10px] text-inksoft mt-1">
              <span>{fechaCorta(datos.porDia[0].dia)}</span>
              <span>{fechaCorta(datos.porDia[Math.floor(datos.porDia.length / 2)].dia)}</span>
              <span>Hoy</span>
            </div>

            {/* Lo que conviene mirar */}
            {r.nuevos > 0 && (
              <div className="bg-panelalt border border-line rounded-lg p-3 mt-4 font-body text-xs text-ink grid gap-1">
                <div className="font-semibold">💡 Para analizar</div>
                {mejorDia && mejorDia.total > 0 && <div>• Mejor día: <b>{fechaCorta(mejorDia.dia)}</b> con {mejorDia.total} registros. ¿Qué publicaste o pasó ese día?</div>}
                {mejorSemana && mejorSemana.total > 0 && <div>• Se registran más los <b>{DIAS[mejorSemana.dia].toLowerCase()}</b>{mejorHora && mejorHora.total > 0 ? <>, sobre todo cerca de las <b>{String(mejorHora.hora).padStart(2, '0')}:00</b></> : ''}: buen momento para publicar.</div>}
                {mejorOrigen && <div>• La campaña que más trajo: <b>{mejorOrigen.nombre}</b> ({mejorOrigen.total}).</div>}
                {r.nuevos - r.volvieron > 0 && <div>• {r.nuevos - r.volvieron} se registraron y no volvieron a entrar: un mensaje de bienvenida o un cupón puede traerlos de vuelta (filtrá &quot;No volvieron&quot; abajo).</div>}
              </div>
            )}
          </>
        )}
      </div>

      {datos && (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <Ranking titulo="📣 De dónde vinieron (campaña)" filas={datos.porOrigen} />
          <Ranking titulo="🔑 Cómo se registraron" filas={datos.porMetodo} etiqueta={(n) => METODO[n] || n} />
          <Ranking titulo="📍 Ciudad (tiendas y asignados)" filas={datos.porCiudad} etiqueta={(n) => (n === '—' ? 'Sin ciudad' : buscarCiudad(n).nombre)} />
          <Ranking titulo="🌎 País del celular" filas={datos.porPais} etiqueta={(n) => PAIS[n] || n} />
          <Ranking titulo="📅 Día de la semana" filas={datos.diaSemana.map((d) => ({ nombre: DIAS[d.dia], total: d.total })).sort((a, b) => b.total - a.total)} />
        </div>
      )}

      {datos && (
        <div className="bg-panel border border-line rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
            <div className="font-body text-sm font-semibold text-ink">
              Detalle ({lista.length}){filtroDia && <> · {fechaCorta(filtroDia)} <button onClick={() => setFiltroDia('')} className="font-body text-xs underline text-inksoft bg-transparent border-none">quitar día</button></>}
            </div>
            <div className="flex gap-2 flex-wrap">
              <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value as any)} className="px-2 py-1.5 rounded-md border border-line font-body text-xs bg-panel" aria-label="Filtrar">
                <option value="">Todos</option>
                <option value="tiendas">🏪 Abrieron tienda</option>
                <option value="compradores">🛒 Compradores</option>
                <option value="compraron">✅ Ya compraron</option>
                <option value="novolvieron">😴 No volvieron</option>
              </select>
              <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar email, tienda, campaña…" className="px-2.5 py-1.5 rounded-md border border-line font-body text-xs w-48" />
              <button onClick={descargarCSV} disabled={!lista.length} className="px-3 py-1.5 rounded-md border border-line bg-panelalt font-body text-xs text-ink disabled:opacity-50">⬇️ Descargar (Excel)</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full font-body text-xs">
              <thead>
                <tr className="text-left text-[11px] text-inksoft border-b border-line">
                  {['Alta', 'Usuario', 'Cómo / origen', 'Ciudad', 'Tienda', 'Compras', 'Último ingreso'].map((h) => <th key={h} className="py-1.5 pr-3 font-medium whitespace-nowrap">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, 300).map((u) => (
                  <tr key={u.uid} className="border-b border-line last:border-0 align-top">
                    <td className="py-2 pr-3 whitespace-nowrap text-inksoft">{cuando(u.alta)}</td>
                    <td className="py-2 pr-3"><div className="text-ink">{u.email || '—'}</div>{u.nombre && <div className="text-[10px] text-inksoft">{u.nombre}</div>}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{METODO[u.metodo] || u.metodo}<div className="text-[10px] text-inksoft">{u.origen}</div></td>
                    <td className="py-2 pr-3 whitespace-nowrap">{u.ciudad ? buscarCiudad(u.ciudad).nombre : '—'}{u.pais && <div className="text-[10px] text-inksoft">{u.pais}</div>}</td>
                    <td className="py-2 pr-3">{u.esTienda ? <>🏪 {u.tienda || 'sin nombre'}<div className="text-[10px] text-inksoft">{u.productos} producto(s)</div></> : <span className="text-inksoft">—</span>}</td>
                    <td className="py-2 pr-3 tabular-nums">{u.compras ? `✅ ${u.compras}` : '—'}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{cuando(u.ultimoIngreso)}{!u.volvio && <div className="text-[10px] text-maroon">no volvió</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {lista.length > 300 && <div className="font-body text-[11px] text-inksoft mt-2">Se muestran 300 de {lista.length}: descargá el Excel para verlos todos.</div>}
            {!lista.length && <div className="font-body text-sm text-inksoft py-4 text-center">Nadie con esos filtros.</div>}
          </div>
        </div>
      )}
    </div>
  )
}
