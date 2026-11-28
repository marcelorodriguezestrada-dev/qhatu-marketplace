export type AgenteEspecializado =
  | 'catalogo'
  | 'inventario'
  | 'consultas'
  | 'administracion'
  | 'tienda'
  | 'general'

export type SolicitudOrquestada = {
  texto: string
  esAdmin: boolean
  tienePendiente: boolean
  pendienteTipo?: 'crear' | 'modificar' | 'alta'
}

export type RutaOrquestada = {
  agente: AgenteEspecializado
  motivo: string
}

const normalizar = (texto: string) =>
  texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

// El orquestador decide qué subagente atiende antes de gastar el modelo
// general. Las coincidencias exactas siguen siendo deterministas y auditable.
export function orquestarSolicitud(solicitud: SolicitudOrquestada): RutaOrquestada {
  const texto = normalizar(solicitud.texto)

  if (/^(hola|buenas|ayuda|help|menu|menú|\?)\b/.test(texto)) {
    return { agente: 'tienda', motivo: 'ayuda_o_saludo' }
  }

  if (/^(lista|mis productos|productos|ver productos)\b/.test(texto)) {
    return { agente: 'inventario', motivo: 'listar_catalogo' }
  }

  if (/^(resumen|reporte|informe|estadisticas|como (me )?(fue|va)|como vamos|ventas|mis ventas|pedidos|mis pedidos)\b/.test(texto)) {
    return { agente: 'consultas', motivo: 'analitica_tienda' }
  }

  if (solicitud.esAdmin && /\b(usuarios|cuentas|registrados|iniciaron sesion|ingresaron|entraron)\b/.test(texto)) {
    return { agente: 'administracion', motivo: 'usuarios_plataforma' }
  }

  if (solicitud.esAdmin && /^(tienda|nueva tienda|alta|crear tienda|crear vendedor)\b/.test(texto)) {
    return { agente: 'tienda', motivo: 'administrar_tienda' }
  }

  if (solicitud.pendienteTipo === 'crear' && /\b(precio|precio antes|stock|talle|color|nombre|descripci[oó]n)\b/.test(texto)) {
    return { agente: 'catalogo', motivo: 'corregir_producto_pendiente' }
  }

  if (/\b(crear|publicar|nuevo producto|oferta|descuento|precio|stock|sin stock|ocultar|pausar|mostrar|activar)\b/.test(texto)) {
    return { agente: 'inventario', motivo: 'operacion_inventario' }
  }

  if (/^(cuanto|cuánto|como|cómo|que|qué|donde|dónde|cuando|cuándo)\b/.test(texto)) {
    return { agente: 'consultas', motivo: 'pregunta_tienda' }
  }

  return { agente: 'general', motivo: solicitud.tienePendiente ? 'interpretar_con_contexto' : 'interpretacion_general' }
}
