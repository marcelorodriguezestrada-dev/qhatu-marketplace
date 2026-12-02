export type AgenteEspecializado =
  | 'catalogo'
  | 'inventario'
  | 'consultas'
  | 'administracion'
  | 'marketing'
  | 'prospeccion'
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

export type DefinicionAgente = {
  id: string
  nombre: string
  tipo: 'orquestador' | 'subagente'
  hace: string
}

export const INVENTARIO_AGENTES: DefinicionAgente[] = [
  {
    id: 'gerente_general',
    nombre: 'Agente Orquestador',
    tipo: 'orquestador',
    hace: 'Recibe el mensaje, clasifica la intención y dirige el trabajo al subagente adecuado.',
  },
  {
    id: 'catalogo',
    nombre: 'Subagente de Catálogo',
    tipo: 'subagente',
    hace: 'Corrige datos de productos pendientes y genera propuestas de creación.',
  },
  {
    id: 'inventario',
    nombre: 'Subagente de Inventario',
    tipo: 'subagente',
    hace: 'Crea, modifica, oculta, publica y lista productos.',
  },
  {
    id: 'consultas',
    nombre: 'Subagente de Consultas',
    tipo: 'subagente',
    hace: 'Responde preguntas sobre ventas, pedidos, stock, actividad y publicaciones.',
  },
  {
    id: 'administracion',
    nombre: 'Subagente de Administración',
    tipo: 'subagente',
    hace: 'Consulta métricas globales, usuarios registrados y información sensible de la plataforma.',
  },
  {
    id: 'marketing',
    nombre: 'Subagente de Marketing',
    tipo: 'subagente',
    hace: 'Crea textos publicitarios listos para redes sociales y propone un calendario de publicaciones.',
  },
  {
    id: 'prospeccion',
    nombre: 'Agente Comercial',
    tipo: 'subagente',
    hace: 'Busca negocios por rubro y ciudad, los califica y prepara mensajes de contacto para revisión.',
  },
  {
    id: 'tienda',
    nombre: 'Subagente de Tiendas',
    tipo: 'subagente',
    hace: 'Gestiona ayuda, selección y alta de tiendas y usuarios.',
  },
  {
    id: 'general',
    nombre: 'Subagente General',
    tipo: 'subagente',
    hace: 'Interpreta mensajes ambiguos que no encajan claramente en una especialidad.',
  },
]

export function describirAgentes(): string {
  const subagentes = INVENTARIO_AGENTES.filter((agente) => agente.tipo === 'subagente')
  const filas = subagentes.map((agente, indice) =>
    `${indice + 1}. *${agente.nombre}:* ${agente.hace}`
  )
  return [
    `🤖 Hay *${INVENTARIO_AGENTES.length} agentes activos* en el flujo de WhatsApp: 1 orquestador y ${subagentes.length} subagentes.`,
    '',
    '*Gerente General:*',
    '• Recibe y valida cada solicitud.',
    '• Elige el subagente correcto.',
    '• Coordina las respuestas y mantiene el punto de aprobación humana.',
    '',
    '*Subagentes:*',
    ...filas,
  ].join('\n')
}

const normalizar = (texto: string) =>
  texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

// El orquestador decide qué subagente atiende antes de gastar el modelo
// general. Las coincidencias exactas siguen siendo deterministas y auditable.
export function orquestarSolicitud(solicitud: SolicitudOrquestada): RutaOrquestada {
  const texto = normalizar(solicitud.texto)

  if (solicitud.esAdmin && /\b(busca|buscar|buscame|prospeccion|prospecta|prospectar|encontra|encontrar|clientes potenciales|agente comercial)\b/.test(texto)) {
    return { agente: 'prospeccion', motivo: 'buscar_prospectos' }
  }

  if (/^(hola|buenas|ayuda|help|menu|menú|\?)\b/.test(texto)) {
    return { agente: 'tienda', motivo: 'ayuda_o_saludo' }
  }

  if (/^(lista|mis productos|productos|ver productos)\b/.test(texto)) {
    return { agente: 'inventario', motivo: 'listar_catalogo' }
  }

  if (/^(resumen|reporte|informe|estadisticas|como (me )?(fue|va)|como vamos|ventas|mis ventas|pedidos|mis pedidos)\b/.test(texto)) {
    return { agente: 'consultas', motivo: 'analitica_tienda' }
  }

  if (solicitud.esAdmin && /\b(agentes|subagentes|orquestador|que hacen|qué hacen|cuantos agentes|cuántos agentes)\b/.test(texto)) {
    return { agente: 'administracion', motivo: 'inventario_agentes' }
  }

  if (solicitud.esAdmin && /\b(usuarios|cuentas|registrados|iniciaron sesion|ingresaron|entraron)\b/.test(texto)) {
    return { agente: 'administracion', motivo: 'usuarios_plataforma' }
  }

  if (/\b(publicidad|publicar|publicaciones|estrategia|campana|campaña|redes sociales|facebook|instagram|tiktok|whatsapp|copy|caption|hashtags|reporte|rendimiento|resultados)\b/.test(texto)) {
    return { agente: 'marketing', motivo: 'crear_publicidad_estrategia' }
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
