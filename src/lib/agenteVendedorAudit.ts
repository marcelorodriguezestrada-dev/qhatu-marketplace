import { getDb } from '@/lib/firebaseAdmin'

export type EstadoEventoAgente =
  | 'recibido'
  | 'respondido'
  | 'propuesta'
  | 'aprobado'
  | 'rechazado'
  | 'ejecutado'
  | 'error'
  | 'sin_tienda'

export type TipoEventoAgente =
  | 'mensaje'
  | 'consulta'
  | 'lista'
  | 'ayuda'
  | 'foto_producto'
  | 'crear_producto'
  | 'modificar_producto'
  | 'alta_vendedor'
  | 'correccion'
  | 'otro'

export type CambiosEventoAgente = {
  createdAt?: string
  actor?: 'admin' | 'vendedor'
  tipo?: TipoEventoAgente
  estado?: EstadoEventoAgente
  accion?: string
  tiendaId?: string | null
  tiendaNombre?: string | null
  huboPropuesta?: boolean
  aprobada?: boolean
  rechazada?: boolean
  ejecutada?: boolean
  error?: boolean
  actualizadoAt?: string
}

export async function registrarEventoAgenteVendedor(
  mensajeId: string,
  cambios: CambiosEventoAgente,
) {
  try {
    const ahora = new Date().toISOString()
    await getDb().collection('agenteVendedorEventos').doc(mensajeId).set(
      { ...cambios, actualizadoAt: ahora },
      { merge: true },
    )
  } catch (err) {
    console.error('No se pudo registrar la auditoría del asistente de vendedores:', err)
  }
}
