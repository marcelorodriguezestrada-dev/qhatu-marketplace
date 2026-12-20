import { NextRequest, NextResponse } from 'next/server'
import { esClaveAdmin } from '@/lib/adminAuth'
import { getDb } from '@/lib/firebaseAdmin'
import { INVENTARIO_AGENTES } from '@/lib/agenteOrquestador'
import { TIPOS_TAREA, agenteDeEvento, ejecutarTarea, leerTareas, type Frecuencia, type TipoTarea } from '@/lib/agentesCentro'
import { esCiudadId } from '@/data/ciudades'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const noAutorizado = () => NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })

// GET (admin): agentes con su actividad de 7 días, últimos eventos, tareas y ejecuciones.
export async function GET(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  const db = getDb()
  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString()
  try {
    const [eventosSnap, tareas, ejecSnap] = await Promise.all([
      db.collection('agenteVendedorEventos').where('createdAt', '>=', desde).orderBy('createdAt', 'desc').limit(400).get().catch(() => null),
      leerTareas(),
      db.collection('agentesEjecuciones').orderBy('at', 'desc').limit(25).get().catch(() => null),
    ])
    const eventos = (eventosSnap?.docs || []).map((d) => {
      const e = d.data() as any
      return { id: d.id, agente: agenteDeEvento(e), at: e.createdAt || e.actualizadoAt || '', actor: e.actor || '', tipo: e.tipo || '', estado: e.estado || '', accion: e.accion || '', tienda: e.tiendaNombre || '', error: !!e.error }
    })
    const ejecuciones = (ejecSnap?.docs || []).map((d) => ({ id: d.id, ...(d.data() as any) }))
    const agentes = INVENTARIO_AGENTES.map((a) => {
      const suyos = eventos.filter((e) => e.agente === a.id)
      const ejSuyas = ejecuciones.filter((e) => e.agente === a.id)
      return {
        ...a,
        eventos7d: suyos.length,
        errores7d: suyos.filter((e) => e.error || e.estado === 'error').length,
        ultimo: [suyos[0]?.at, ejSuyas[0]?.at].filter(Boolean).sort().pop() || null,
        tareas: tareas.filter((t) => TIPOS_TAREA[t.tipo]?.agente === a.id).length,
      }
    })
    return NextResponse.json({ agentes, eventos: eventos.slice(0, 80), tareas, ejecuciones, tipos: TIPOS_TAREA })
  } catch (err) {
    return NextResponse.json({ error: String((err as Error)?.message || err).slice(0, 200) }, { status: 500 })
  }
}

const TIPOS = Object.keys(TIPOS_TAREA) as TipoTarea[]
const FRECUENCIAS: Frecuencia[] = ['diaria', 'semanal', 'manual']

function sanearTarea(b: any) {
  const tipo = TIPOS.includes(b.tipo) ? (b.tipo as TipoTarea) : null
  if (!tipo) return null
  const params = typeof b.params === 'object' && b.params ? b.params : {}
  return {
    tipo,
    nombre: String(b.nombre || TIPOS_TAREA[tipo].nombre).trim().slice(0, 80),
    activa: b.activa !== false,
    frecuencia: FRECUENCIAS.includes(b.frecuencia) ? b.frecuencia : 'diaria',
    diaSemana: Math.min(6, Math.max(0, Number(b.diaSemana ?? 1))),
    avisarWhatsapp: b.avisarWhatsapp === true,
    params: {
      dias: Math.min(30, Math.max(1, Number(params.dias) || 7)),
      cuantos: Math.min(15, Math.max(1, Number(params.cuantos) || 4)),
      ...(Array.isArray(params.redes) ? { redes: params.redes.map(String).slice(0, 5) } : {}),
      ...(params.rubro ? { rubro: String(params.rubro).slice(0, 60) } : {}),
      ...(params.ciudad ? { ciudad: esCiudadId(params.ciudad) ? String(params.ciudad) : 'potosi' } : {}),
    },
  }
}

// POST (admin) { accion: 'crear' | 'editar' | 'borrar' | 'ejecutar', ... }
export async function POST(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  const b = await req.json().catch(() => ({}))
  const db = getDb()
  try {
    if (b.accion === 'crear') {
      const t = sanearTarea(b.tarea || {})
      if (!t) return NextResponse.json({ error: 'Tipo de tarea inválido.' }, { status: 400 })
      const ref = db.collection('agentesTareas').doc()
      await ref.set({ ...t, createdAt: new Date().toISOString(), ultimaEjecucion: null })
      return NextResponse.json({ ok: true, id: ref.id })
    }
    const id = String(b.id || '')
    if (b.accion === 'editar' && id) {
      const t = sanearTarea(b.tarea || {})
      if (!t) return NextResponse.json({ error: 'Tarea inválida.' }, { status: 400 })
      await db.collection('agentesTareas').doc(id).set(t, { merge: true })
      return NextResponse.json({ ok: true })
    }
    if (b.accion === 'activar' && id) {
      await db.collection('agentesTareas').doc(id).set({ activa: b.activa === true }, { merge: true })
      return NextResponse.json({ ok: true })
    }
    if (b.accion === 'borrar' && id) {
      await db.collection('agentesTareas').doc(id).delete()
      return NextResponse.json({ ok: true })
    }
    if (b.accion === 'ejecutar') {
      // Una tarea guardada (id) o una suelta (tarea) — "Ejecutar ahora".
      let t: any = null
      if (id) {
        const d = await db.collection('agentesTareas').doc(id).get()
        if (d.exists) t = { id: d.id, ...(d.data() as any) }
      } else t = sanearTarea(b.tarea || {})
      if (!t) return NextResponse.json({ error: 'Tarea no encontrada.' }, { status: 404 })
      const ej = await ejecutarTarea(t, 'manual')
      return NextResponse.json({ ok: true, ejecucion: ej })
    }
    return NextResponse.json({ error: 'Acción desconocida.' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: String((err as Error)?.message || err).slice(0, 200) }, { status: 500 })
  }
}
