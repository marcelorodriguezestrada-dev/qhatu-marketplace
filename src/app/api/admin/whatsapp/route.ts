import { NextRequest, NextResponse } from 'next/server'
import { esClaveAdmin } from '@/lib/adminAuth'
import { getDb } from '@/lib/firebaseAdmin'

export const dynamic = 'force-dynamic'

type EventoAgenteDoc = {
  id: string
  createdAt?: unknown
  tiendaId?: unknown
  tiendaNombre?: unknown
  actor?: unknown
  tipo?: unknown
  estado?: unknown
  accion?: unknown
  huboPropuesta?: unknown
  aprobada?: unknown
  rechazada?: unknown
  ejecutada?: unknown
  error?: unknown
}

// GET (admin): qué variables del bot de WhatsApp están cargadas en el
// servidor (solo sí/no, nunca los valores) para Admin → Marketing.
export async function GET(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })
  const vars = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_APP_SECRET', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_ADMINS', 'GROQ_API_KEY', 'IMGBB_API_KEY', 'GEMINI_API_KEY']
  const estado = (await getDb().collection('config').doc('whatsappBot').get().catch(() => null))?.data() || {}
  const admins = Array.from(new Set(
    (process.env.WHATSAPP_ADMINS || '').split(/[,\s]+/).map((n) => n.replace(/\D/g, '')).filter(Boolean),
  ))
  const [actividadSnap, productosSnap, eventosAgenteSnap] = await Promise.all([
    getDb().collection('whatsappActividad').orderBy('at', 'desc').limit(100).get(),
    getDb().collection('productos').orderBy('createdAt', 'desc').limit(300).get(),
    getDb().collection('agenteVendedorEventos').orderBy('createdAt', 'desc').limit(500).get(),
  ])
  const actividad = new Map<string, Record<string, unknown>>()
  actividadSnap.docs.forEach((doc) => {
    const data = doc.data()
    actividad.set(doc.id, { id: doc.id, ...data })
  })
  productosSnap.docs.forEach((doc) => {
    const producto = doc.data()
    const numero = String(producto.cargadoPorWhatsapp || '').replace(/\D/g, '')
    if (!numero) return
    const mensajeId = String(producto.whatsappMensajeId || doc.id)
    const anterior = actividad.get(mensajeId) || {}
    actividad.set(mensajeId, {
      ...anterior,
      id: mensajeId,
      numero,
      esAdmin: typeof producto.cargadoPorWhatsappAdmin === 'boolean'
        ? producto.cargadoPorWhatsappAdmin
        : admins.includes(numero),
      estado: 'producto_creado',
      productoId: doc.id,
      productoNombre: String(producto.nombre || 'Producto sin nombre'),
      productoCreadoAt: producto.createdAt || null,
      tiendaId: producto.vendedorId || null,
      tiendaNombre: producto.tiendaNombre || producto.vendedor || null,
      at: anterior.at || producto.createdAt || null,
    })
  })
  const registros = Array.from(actividad.values())
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
    .slice(0, 100)
  const desde = Date.now() - 30 * 24 * 60 * 60 * 1000
  const eventos: EventoAgenteDoc[] = eventosAgenteSnap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() } as EventoAgenteDoc))
    .filter((evento) => {
      const fecha = Date.parse(typeof evento.createdAt === 'string' ? evento.createdAt : '')
      return Number.isFinite(fecha) && fecha >= desde
    })
  const tiendasActivas = new Set(eventos.map((evento) => evento.tiendaId).filter((id): id is string => typeof id === 'string' && !!id))
  const reporteAgente = {
    periodoDias: 30,
    limiteMuestra: 500,
    muestraLimitada: eventosAgenteSnap.size === 500,
    totalMensajes: eventos.length,
    tiendasActivas: tiendasActivas.size,
    consultas: eventos.filter((evento) => evento.tipo === 'consulta').length,
    fotosProducto: eventos.filter((evento) => evento.tipo === 'foto_producto').length,
    propuestas: eventos.filter((evento) => evento.huboPropuesta === true).length,
    aprobadas: eventos.filter((evento) => evento.aprobada === true).length,
    rechazadas: eventos.filter((evento) => evento.rechazada === true).length,
    ejecutadas: eventos.filter((evento) => evento.ejecutada === true).length,
    errores: eventos.filter((evento) => evento.error === true).length,
    eventos: eventos.slice(0, 100).map((evento) => ({
      id: evento.id,
      createdAt: typeof evento.createdAt === 'string' ? evento.createdAt : null,
      actor: evento.actor === 'admin' || evento.actor === 'vendedor' ? evento.actor : null,
      tipo: typeof evento.tipo === 'string' ? evento.tipo : 'mensaje',
      estado: typeof evento.estado === 'string' ? evento.estado : 'recibido',
      accion: typeof evento.accion === 'string' ? evento.accion : null,
      tiendaNombre: typeof evento.tiendaNombre === 'string' ? evento.tiendaNombre : null,
    })),
  }
  return NextResponse.json({
    variables: Object.fromEntries(vars.map((v) => [v, !!process.env[v]])),
    estado,
    admins,
    actividad: registros,
    reporteAgente,
  })
}
