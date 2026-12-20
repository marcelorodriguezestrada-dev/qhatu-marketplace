import { getDb } from '@/lib/firebaseAdmin'
import { diaBolivia } from '@/lib/fechaBolivia'
import { INVENTARIO_AGENTES, type DefinicionAgente } from '@/lib/agenteOrquestador'
import { generarPublicidad, rankingViral } from '@/lib/publicidadViral'
import { prospectarNegocios } from '@/lib/agenteProspeccion'
import { enviarTexto } from '@/lib/whatsappApi'
import { buscarCiudad, esCiudadId } from '@/data/ciudades'
import { cargarCiudadesServidor } from '@/lib/ciudadesServer'

// Centro de agentes (Admin → General → "🤖 Agentes"): qué hizo cada agente
// (sale de agenteVendedorEventos, lo que registra el bot de WhatsApp) y las
// TAREAS PROGRAMADAS que el admin les da. Las tareas viven en agentesTareas y
// cada corrida queda en agentesEjecuciones. Las corre /api/agentes/cron una
// vez por día (Vercel) o el botón "Ejecutar ahora".

export type TipoTarea = 'publicidad_viral' | 'resumen_plataforma' | 'prospeccion'
export type Frecuencia = 'diaria' | 'semanal' | 'manual'

export type Tarea = {
  id: string
  tipo: TipoTarea
  nombre: string
  activa: boolean
  frecuencia: Frecuencia
  diaSemana?: number // 0 = domingo … 6 = sábado (solo semanal)
  params: Record<string, any>
  avisarWhatsapp: boolean
  ultimaEjecucion?: string | null
  ultimoResultado?: string | null
  ultimoOk?: boolean | null
  createdAt: string
}

export type Ejecucion = {
  id: string
  tareaId: string | null
  tipo: TipoTarea
  agente: string
  nombre: string
  ok: boolean
  resumen: string
  detalle: any
  origen: 'cron' | 'manual'
  at: string
}

// Qué sabe hacer cada tipo de tarea (lo muestra el panel al crear una).
export const TIPOS_TAREA: Record<TipoTarea, { agente: string; nombre: string; ayuda: string }> = {
  publicidad_viral: {
    agente: 'marketing',
    nombre: '📣 Publicidad viral',
    ayuda: 'Mira las vistas, carritos, consultas y ventas de los últimos días, elige los productos con más potencial y escribe publicidad lista para redes.',
  },
  resumen_plataforma: {
    agente: 'administracion',
    nombre: '📊 Resumen de la plataforma',
    ayuda: 'Cuenta pedidos, ventas, usuarios y productos nuevos del día y de la semana.',
  },
  prospeccion: {
    agente: 'prospeccion',
    nombre: '🔎 Buscar tiendas nuevas',
    ayuda: 'El Agente Comercial busca negocios de un rubro en una ciudad y los guarda en Captar tiendas con el mensaje listo.',
  },
}

const db = () => getDb()

// A qué agente corresponde un evento del bot (por la acción que registró).
export function agenteDeEvento(e: { accion?: string; tipo?: string }): string {
  const a = String(e.accion || '')
  const m = a.match(/^orquestador:([a-z_]+):/)
  if (m && INVENTARIO_AGENTES.some((x) => x.id === m[1])) return m[1]
  if (a === 'prospeccion') return 'prospeccion'
  if (a === 'alta_vendedor' || a === 'seleccionar_tienda') return 'tienda'
  if (e.tipo === 'crear_producto' || e.tipo === 'foto_producto' || e.tipo === 'correccion') return 'catalogo'
  if (e.tipo === 'modificar_producto' || e.tipo === 'lista') return 'inventario'
  if (e.tipo === 'consulta') return 'consultas'
  return 'gerente_general'
}

export const definicionAgente = (id: string): DefinicionAgente | undefined => INVENTARIO_AGENTES.find((a) => a.id === id)

// ¿Le toca correr hoy? (diaria: una vez por día; semanal: su día de la semana).
export function leTocaHoy(t: Tarea, hoy = diaBolivia()): boolean {
  if (!t.activa || t.frecuencia === 'manual') return false
  if (t.ultimaEjecucion && diaBolivia(t.ultimaEjecucion) >= hoy) return false
  if (t.frecuencia === 'semanal') return new Date(`${hoy}T12:00:00Z`).getUTCDay() === Number(t.diaSemana ?? 1)
  return true
}

async function correr(tipo: TipoTarea, params: Record<string, any>): Promise<{ ok: boolean; resumen: string; detalle: any }> {
  if (tipo === 'publicidad_viral') {
    const dias = Math.min(30, Math.max(1, Number(params.dias) || 7))
    const cuantos = Math.min(8, Math.max(1, Number(params.cuantos) || 4))
    const redes = (Array.isArray(params.redes) && params.redes.length ? params.redes : ['Instagram', 'Facebook', 'TikTok', 'Estado de WhatsApp']).map(String).slice(0, 5)
    const { ranking, desde } = await rankingViral(dias, cuantos)
    if (!ranking.length) return { ok: true, resumen: `Sin datos de visitas ni ventas desde ${desde}: todavía no hay productos para destacar.`, detalle: { ranking: [], publicidades: [] } }
    const publicidades = await generarPublicidad(ranking, redes)
    return {
      ok: publicidades.length > 0,
      resumen: `${publicidades.length} publicidades para: ${ranking.map((p) => p.nombre).join(', ')} (datos desde ${desde}).`,
      detalle: { ranking, publicidades },
    }
  }
  if (tipo === 'resumen_plataforma') {
    const hoy = diaBolivia()
    const d = new Date(`${hoy}T12:00:00Z`)
    d.setUTCDate(d.getUTCDate() - 6)
    const semana = d.toISOString().slice(0, 10)
    const contar = (col: string, desde: string) => db().collection(col).where('createdAt', '>=', desde).count().get().then((s) => s.data().count).catch(() => null)
    const pedidosSemana = (await db().collection('pedidos').where('createdAt', '>=', semana).get()).docs.map((x) => x.data() as any).filter((p) => !p.esPrueba && !['cancelado', 'rechazado'].includes(p.estado))
    const deHoy = pedidosSemana.filter((p) => String(p.createdAt).slice(0, 10) >= hoy)
    const [usuariosHoy, usuariosSemana, productosSemana] = await Promise.all([contar('usuarios', hoy), contar('usuarios', semana), contar('productos', semana)])
    const total = (ps: any[]) => Math.round(ps.reduce((t, p) => t + Number(p.total || 0), 0))
    const detalle = {
      hoy: { pedidos: deHoy.length, ventas: total(deHoy), usuarios: usuariosHoy },
      semana: { pedidos: pedidosSemana.length, ventas: total(pedidosSemana), usuarios: usuariosSemana, productos: productosSemana },
    }
    return {
      ok: true,
      resumen: `Hoy: ${deHoy.length} pedidos (${total(deHoy)}), ${usuariosHoy ?? '?'} usuarios nuevos. Semana: ${pedidosSemana.length} pedidos (${total(pedidosSemana)}), ${usuariosSemana ?? '?'} usuarios y ${productosSemana ?? '?'} productos nuevos.`,
      detalle,
    }
  }
  // prospeccion
  const rubro = String(params.rubro || '').trim().slice(0, 60)
  await cargarCiudadesServidor().catch(() => null)
  const ciudad = esCiudadId(params.ciudad) ? String(params.ciudad) : 'potosi'
  if (!rubro) return { ok: false, resumen: 'Falta el rubro a buscar.', detalle: null }
  const r = await prospectarNegocios(rubro, ciudad, Math.min(15, Number(params.cuantos) || 10))
  const conCelular = r.creados.filter((p) => p.tieneCelular).length
  return {
    ok: true,
    resumen: `${rubro} en ${buscarCiudad(ciudad).nombre}: ${r.encontrados} encontrados, ${r.creados.length} nuevos (${conCelular} con celular)${r.repetidos.length ? `, ${r.repetidos.length} repetidos` : ''}.`,
    detalle: { creados: r.creados.map((p) => ({ id: p.id, nombre: p.nombre, whatsapp: p.whatsapp, tieneCelular: p.tieneCelular, puntaje: p.puntajeProspeccion, mensaje: p.estrategia?.mensajeInicial || '' })), fuente: r.fuente },
  }
}

// Corre una tarea (guardada o suelta), guarda la ejecución y avisa por WhatsApp si se pidió.
export async function ejecutarTarea(t: Pick<Tarea, 'tipo' | 'nombre' | 'params'> & { id?: string; avisarWhatsapp?: boolean }, origen: 'cron' | 'manual'): Promise<Ejecucion> {
  const at = new Date().toISOString()
  let res: { ok: boolean; resumen: string; detalle: any }
  try {
    res = await correr(t.tipo, t.params || {})
  } catch (err) {
    res = { ok: false, resumen: `Error: ${(err as Error)?.message || err}`.slice(0, 300), detalle: null }
  }
  const ref = db().collection('agentesEjecuciones').doc()
  const ej: Ejecucion = { id: ref.id, tareaId: t.id || null, tipo: t.tipo, agente: TIPOS_TAREA[t.tipo].agente, nombre: t.nombre, ok: res.ok, resumen: res.resumen, detalle: res.detalle, origen, at }
  await ref.set(JSON.parse(JSON.stringify(ej)))
  if (t.id) await db().collection('agentesTareas').doc(t.id).set({ ultimaEjecucion: at, ultimoResultado: res.resumen, ultimoOk: res.ok }, { merge: true }).catch(() => {})
  if (t.avisarWhatsapp) {
    // Al admin (llega si le escribió al bot en las últimas 24 h: regla de WhatsApp).
    const admins = (process.env.WHATSAPP_ADMINS || '').split(/[,\s]+/).filter(Boolean)
    const texto = `🤖 *${t.nombre}* (${TIPOS_TAREA[t.tipo].nombre})\n${res.ok ? '✅' : '⚠️'} ${res.resumen}\n\nDetalle en Admin → Agentes.`
    await Promise.all(admins.map((n) => enviarTexto(n, texto).catch(() => null)))
  }
  return ej
}

export async function leerTareas(): Promise<Tarea[]> {
  const snap = await db().collection('agentesTareas').get()
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }) as Tarea).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
}
