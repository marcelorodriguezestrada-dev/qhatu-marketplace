import { getDb, getAuthAdmin } from '@/lib/firebaseAdmin'
import { buscarCiudad, ciudadDe, todasLasCiudades } from '@/data/ciudades'
import { cargarCiudadesServidor } from '@/lib/ciudadesServer'
import { construirArbolCategoriasProductos } from '@/lib/categoriasProductosServer'
import { CATEGORIAS_PRODUCTOS_BASE } from '@/data/categoriasProductos'
import { analizarFotoProducto, leerCapturaCatalogo, leerPrecio } from '@/lib/fotoProductoIA'
import { etiquetasParaProducto } from '@/lib/etiquetasProducto'
import { evaluarConIA, textoMarketingIA } from '@/lib/moderacionIA'
import { formatoMoneda, paisDeCiudad } from '@/lib/mercado'
import { guiaIdioma, v } from '@/lib/estiloRegional'
import { SITE_URL } from '@/lib/sitio'
import { datosDeTienda, responderConsulta } from '@/lib/whatsappConsultas'
import { achicarParaIA, bajarMedia, enviarBotones, enviarImagen, recortarFoto, enviarTexto, esAdminWhatsapp, registrarEstadoBot, soloDigitos, subirAImgbb } from '@/lib/whatsappApi'
import { fondoBlanco } from '@/lib/fondoBlancoIA'
import { crearUsuarioAdmin, ErrorAlta } from '@/lib/crearUsuarioAdmin'
import { registrarEventoAgenteVendedor } from '@/lib/agenteVendedorAudit'
import { describirAgentes, orquestarSolicitud } from '@/lib/agenteOrquestador'
import { diaBolivia, fechaLegibleBolivia } from '@/lib/fechaBolivia'
import { calendarioIA, leerConfigLanzamiento } from '@/lib/lanzamientoServer'
import { calendarioPlantilla } from '@/lib/lanzamiento'
import { codigoCampana } from '@/lib/campanas'
import { leerDiasUsuario } from '@/lib/estadisticasUsuario'
import { proximasFechas, type FechaAdmin } from '@/lib/fechasEspeciales'
import { prospectarNegocios } from '@/lib/agenteProspeccion'
import { linkWhatsapp } from '@/lib/prospectos'
import { fetchIA } from '@/lib/medidorIA'

// Bot de WhatsApp de Clasi Click: el vendedor (o el admin) le escribe al
// número del bot y se cargan o cambian productos en su tienda.
//   📷 Foto + texto ("Remera oversize 15000 talles S M L stock 5") → producto nuevo
//   ✍️ "precio buzo 14000", "sin stock jean", "ocultar remera", "oferta campera 20%"
//   📋 "lista" → sus productos · "ayuda" → cómo se usa
//   🪄 Producto nuevo con foto: botón "Quitar fondo" (Gemini lo pone sobre blanco)
//   🛠️ Admin: "tienda Creaciones Liz" elige en qué tienda trabaja
//   🆕 Admin: "nueva tienda Creaciones Liz, liz@gmail.com, 1125952486, Buenos Aires" la da de alta
// Nada se guarda sin confirmar: el bot muestra el resumen y espera ✅ Sí.
// Estado de cada conversación: whatsappSesiones/{número}.

type Producto = { id: string; nombre: string; precio: number; precioOriginal?: number | null; stock?: number | null; estado?: string; rubro?: string; descripcionCorta?: string; talles?: string[]; colores?: string[] }
type Nuevo = { nombre: string; precio: number | null; precioOriginal: number | null; stock: number | null; talles: string[]; colores: string[]; descripcionCorta: string; publico: string; rubro: string; imagenUrl: string; thumbUrl: string; whatsappMensajeId?: string; fondoQuitado?: boolean }
type Cambios = Partial<Pick<Producto, 'nombre' | 'precio' | 'precioOriginal' | 'stock' | 'descripcionCorta' | 'talles' | 'colores'>> & { estado?: 'activo' | 'oculto' }
type Alta = { nombreNegocio: string; nombre: string; email: string; whatsapp: string; ciudad: string }
type Pendiente = (
  | { tipo: 'crear'; datos: Nuevo }
  | { tipo: 'modificar'; productoId: string; nombre: string; cambios: Cambios }
  | { tipo: 'alta'; datos: Alta }
) & { auditoriaId?: string }
type Sesion = { tiendaId?: string; pendiente?: Pendiente | null }
type Tienda = { id: string; nombreNegocio?: string; ciudad?: string; email?: string; logoUrl?: string; tiposVenta?: any; envioPropio?: any; visibleEn?: string[] }

// Confirmaciones: el mensaje entero tiene que ser "sí", "ok", "dale"…
// (así "publicar remera" es un pedido nuevo y no un "sí" a lo pendiente).
const limpiar = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim()
const SIS = new Set(['si', 'sii', 'siii', 'si si', 'ok', 'okay', 'dale', 'listo', 'confirmo', 'confirmar', 'guardar', 'guardalo', 'publicalo', 'publicar', 'yes', 'si dale', 'si guardalo', 'si publicalo'])
const NOS = new Set(['no', 'nop', 'cancelar', 'cancela', 'descartar', 'nada', 'no gracias', 'mejor no'])
const esSi = (t: string) => SIS.has(limpiar(t)) || /^(✅|👍)\s*$/u.test(t.trim())
const esNo = (t: string) => NOS.has(limpiar(t)) || /^❌\s*$/u.test(t.trim())
const pideFondo = (t: string) => /^(fondo|quitar fondo|quita(r|le)? el fondo|sin fondo|fondo blanco|sacar fondo|saca(r|le)? el fondo)$/.test(limpiar(t)) || t.trim() === '🪄'
// Nombres que no dicen nada: mejor preguntarlo.
const nombreGenerico = (n: string | undefined) => !n || /^(producto|productos|articulo|item|foto|imagen|sin nombre|nuevo producto|producto nuevo)$/.test(limpiar(n))

const db = () => getDb()
const sesionRef = (numero: string) => db().collection('whatsappSesiones').doc(numero)

async function leerSesion(numero: string): Promise<Sesion> {
  return ((await sesionRef(numero).get()).data() || {}) as Sesion
}

async function usuariosDePlataforma(texto: string): Promise<string> {
  const usuarios: Array<{
    creationTime?: string
    lastSignInTime?: string
  }> = []

  let pageToken: string | undefined
  do {
    const pagina = await getAuthAdmin().listUsers(1000, pageToken)
    usuarios.push(...pagina.users.map((u) => ({
      creationTime: u.metadata.creationTime,
      lastSignInTime: u.metadata.lastSignInTime,
    })))
    pageToken = pagina.pageToken
  } while (pageToken)

  const hoy = diaBolivia()
  const desde7 = diaBolivia(new Date(Date.now() - 7 * 86_400_000))
  const desde30 = diaBolivia(new Date(Date.now() - 30 * 86_400_000))
  const creadosHoy = usuarios.filter((u) => u.creationTime && diaBolivia(u.creationTime) === hoy).length
  const activosHoy = usuarios.filter((u) => u.lastSignInTime && diaBolivia(u.lastSignInTime) === hoy).length
  const creados7 = usuarios.filter((u) => u.creationTime && diaBolivia(u.creationTime) >= desde7).length
  const creados30 = usuarios.filter((u) => u.creationTime && diaBolivia(u.creationTime) >= desde30).length

  const pideHoy = /\b(hoy|dia de hoy|día de hoy)\b/i.test(texto)
  const pideSemana = /\b(semana|7 dias|7 días)\b/i.test(texto)
  const pideMes = /\b(mes|30 dias|30 días)\b/i.test(texto)

  if (pideHoy) {
    return [
      `👥 *Usuarios al ${fechaLegibleBolivia(new Date()).slice(0, 10)}*`,
      `• Registrados hoy: *${creadosHoy}*`,
      `• Con ingreso hoy: *${activosHoy}*`,
    ].join('\n')
  }
  if (pideSemana) {
    return `👥 Usuarios registrados en los últimos 7 días: *${creados7}* (total histórico: *${usuarios.length}*).`
  }
  if (pideMes) {
    return `👥 Usuarios registrados en los últimos 30 días: *${creados30}* (total histórico: *${usuarios.length}*).`
  }
  return `👥 Hay *${usuarios.length}* usuarios registrados en total.\n• Registrados hoy: *${creadosHoy}*\n• Con ingreso hoy: *${activosHoy}*`
}

async function reportePublicaciones(tiendaId: string): Promise<string> {
  const snap = await db().collection('campanas').where('vendedorId', '==', tiendaId).get()
  const publicaciones = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as any) }))
    .filter((p) => p.estado === 'publicada')
    .sort((a, b) => String(b.publicadaAt || b.createdAt || '').localeCompare(String(a.publicadaAt || a.createdAt || '')))
  if (!publicaciones.length) {
    return '📊 Todavía no hay publicaciones rastreadas.\nCuando compartas una con el link generado por WhatsApp, acá veremos visitas, pedidos y ventas.'
  }
  const mejor = [...publicaciones].sort((a, b) =>
    (b.pedidos || 0) - (a.pedidos || 0) ||
    (b.visitas || 0) - (a.visitas || 0)
  )[0]
  const visitas = publicaciones.reduce((n, p) => n + Number(p.visitas || 0), 0)
  const pedidos = publicaciones.reduce((n, p) => n + Number(p.pedidos || 0), 0)
  const ventas = publicaciones.reduce((n, p) => n + Number(p.ventasBs || 0), 0)
  const recientes = publicaciones.slice(0, 5).map((p) =>
    `• ${p.nombre || p.canal || 'Publicación'}: ${p.visitas || 0} visitas, ${p.pedidos || 0} pedidos`
  ).join('\n')
  const plata = formatoMoneda(Math.round(ventas * 100) / 100, paisDeCiudad(ciudadDe(await db().collection('vendedores').doc(tiendaId).get().then((d) => d.data() as any))))
  return [
    '📊 *Reporte de publicaciones*',
    `• Visitas totales: *${visitas}*`,
    `• Pedidos atribuidos: *${pedidos}*`,
    `• Ventas atribuidas: *${plata}*`,
    '',
    'Recientes:',
    recientes,
    '',
    `🏆 Mejor publicación: *${mejor.nombre || mejor.canal || 'Sin nombre'}* (${mejor.visitas || 0} visitas, ${mejor.pedidos || 0} pedidos).`,
  ].join('\n')
}

async function crearPublicidadYEstrategia(
  texto: string,
  tienda: Tienda | null,
  productos: Producto[],
  ciudadId: string,
  admin: boolean,
): Promise<string> {
  if (/\b(reporte|rendimiento|resultados|como fue|cómo fue)\b/i.test(texto)) {
    if (!tienda) return 'Primero elegí una tienda para consultar su reporte.'
    return reportePublicaciones(tienda.id)
  }

  const pideCampanaPlataforma = admin && /\b(lanzamiento|plataforma|marketplace|clasi click|vendedores|profesionales)\b/i.test(texto)
  if (pideCampanaPlataforma) {
    const cfg = await leerConfigLanzamiento()
    const desde = diaBolivia()
    const dias = /\b(semana|7 dias|7 días)\b/i.test(texto) ? 7 : 7
    const ia = await calendarioIA(cfg, desde, dias, texto)
    const plan = ia?.length ? ia : calendarioPlantilla(cfg, desde, dias)

    const primerDia = plan[0]
    const copy = primerDia?.texto
      ? String(primerDia.texto).replace(/\{LINK\}/g, `${SITE_URL}${primerDia.objetivo === 'vendedores' ? '/vender' : primerDia.objetivo === 'profesionales' ? '/publicar-servicio' : '/'}`)
      : `Descubrí Clasi Click en ${buscarCiudad(cfg.ciudad).nombre}: productos locales, profesionales y anuncios en un solo lugar.\n\n${SITE_URL}\n\n#ClasiClick #${buscarCiudad(cfg.ciudad).nombre.replace(/\s+/g, '')}`

    const calendario = plan
      .slice(0, 7)
      .map((p: any, i: number) => `• Día ${i + 1} · ${p.red || 'red'} · ${p.formato || 'imagen'}: ${p.titulo || p.idea || 'Publicación estratégica'}`)
      .join('\n')

    return [
      '📣 *Publicidad lista para copiar*',
      '',
      copy.slice(0, 2200),
      '',
      '🎯 *Estrategia de 7 días*',
      calendario,
      '',
      '📌 Horario sugerido: 12:00–13:30 o 19:00–21:30.',
    ].join('\n')
  }

  const desde30 = diaBolivia(new Date(Date.now() - 29 * 86_400_000))
  const dias = await leerDiasUsuario(tienda!.id, desde30).catch(() => [])
  const interes = new Map<string, { vistas: number; carrito: number }>()
  for (const dia of dias) {
    for (const [clave, x] of Object.entries(dia.items)) {
      if (!clave.startsWith('p_')) continue
      const id = clave.slice(2)
      const actual = interes.get(id) || { vistas: 0, carrito: 0 }
      actual.vistas += Number(x?.vistas || 0)
      actual.carrito += Number(x?.carrito || 0)
      interes.set(id, actual)
    }
  }

  const extrasSnap = await db().collection('fechasMarketing').get().catch(() => null)
  const extras = (extrasSnap?.docs || []).map((d) => ({ id: d.id, ...(d.data() as any) })) as FechaAdmin[]
  const ciudad = buscarCiudad(ciudadId)
  const fechas = proximasFechas(ciudad.pais, ciudadId, diaBolivia(), extras, 75)

  const elegidos = productos
    .filter((p) => p.estado !== 'rechazado' && p.estado !== 'oculto')
    .sort((a, b) => {
      const ia = interes.get(a.id) || { vistas: 0, carrito: 0 }
      const ib = interes.get(b.id) || { vistas: 0, carrito: 0 }
      const urgenciaA = Number(a.stock === 0 || (typeof a.stock === 'number' && a.stock <= 3))
      const urgenciaB = Number(b.stock === 0 || (typeof b.stock === 'number' && b.stock <= 3))
      if (/\bmas vistos|más vistos|mas mirados|más mirados|visitas\w*\b/i.test(texto)) {
        return (ib.vistas + ib.carrito * 2) - (ia.vistas + ia.carrito * 2)
      }
      if (/\bstock|liquid|ultimas unidades|últimas unidades\w*\b/i.test(texto)) {
        return urgenciaB - urgenciaA || ib.vistas - ia.vistas
      }
      return (ib.vistas + ib.carrito * 3 + urgenciaB * 100) - (ia.vistas + ia.carrito * 3 + urgenciaA * 100)
    })
    .slice(0, 5)

  if (!elegidos.length) {
    return 'Todavía no tenés productos publicados. Cargá al menos uno y después te preparo publicidad y una estrategia.'
  }

  const red = /\b(tiktok)\b/i.test(texto) ? 'tiktok'
    : /\b(instagram)\b/i.test(texto) ? 'instagram'
      : /\b(facebook)\b/i.test(texto) ? 'facebook'
        : /\b(whatsapp)\b/i.test(texto) ? 'whatsapp'
          : 'facebook'
  const tono = /\b(oferta|urgente|descuento)\b/i.test(texto)
    ? 'de oferta, con urgencia sin inventar plazos'
    : 'cercano y amable'
  const campanaId = codigoCampana(`${tienda?.nombreNegocio || 'tienda'} ${red} ${diaBolivia()}`)
  const ahora = new Date().toISOString()
  await db().collection('campanas').doc(campanaId).set({
    nombre: `${tienda?.nombreNegocio || 'Mi tienda'} · ${red}`,
    canal: red,
    objetivo: 'compradores',
    destino: `/producto/${elegidos[0].id}`,
    ciudad: ciudadId,
    activa: true,
    origen: 'vendedor',
    vendedorId: tienda!.id,
    tiendaNombre: tienda?.nombreNegocio || '',
    productoIds: elegidos.map((p) => p.id),
    productos: elegidos.map((p) => ({ id: p.id, nombre: p.nombre, precio: p.precio })),
    estado: 'borrador',
    texto: '',
    visitas: 0,
    pedidos: 0,
    ventasBs: 0,
    createdAt: ahora,
    updatedAt: ahora,
  }, { merge: true })
  const datos = elegidos.map((p) =>
    `- ${p.nombre} | Precio ${p.precio}${p.precioOriginal ? ` (antes ${p.precioOriginal})` : ''}${p.stock != null ? ` | Stock ${p.stock}` : ''} | Link ${SITE_URL}/producto/${p.id}?c=${campanaId}&utm_source=${red}&utm_medium=social&utm_campaign=${campanaId}`
  ).join('\n')
  let copy = await textoMarketingIA(
    `Tienda: ${tienda?.nombreNegocio || 'Clasi Click'}\nObjetivo pedido: ${texto.slice(0, 300)}\n${datos}`,
    red,
    tono,
    ciudadId,
  )
  if (!copy || !copy.includes(`c=${campanaId}`)) {
    copy = elegidos.map((p) =>
      `✨ ${p.nombre} — ${p.precio}${p.precioOriginal ? ` (antes ${p.precioOriginal})` : ''}\n👉 ${SITE_URL}/producto/${p.id}?c=${campanaId}&utm_source=${red}&utm_medium=social&utm_campaign=${campanaId}`
    ).join('\n\n')
  }
  await db().collection('campanas').doc(campanaId).set({ texto: copy, updatedAt: new Date().toISOString() }, { merge: true })
  const evento = fechas[0]
  const motivoVisitas = elegidos.map((p) => {
    const n = interes.get(p.id) || { vistas: 0, carrito: 0 }
    return `${p.nombre}: ${n.vistas} vistas y ${n.carrito} al carrito`
  }).slice(0, 3).join('\n')
  const sugerenciaEvento = evento
    ? `\n🎉 Próximo evento: *${evento.emoji} ${evento.nombre}* en ${evento.faltan === 0 ? 'hoy' : `${evento.faltan} días`} (${evento.fecha}).\nIdeas recomendadas: ${evento.idea || 'productos relacionados con la ocasión'}`
    : ''
  const productoPrincipal = elegidos[0]?.nombre || 'tu producto principal'
  const otrosProductos = elegidos.slice(1, 4).map((p) => p.nombre).join(', ')
  const calendario = [
    `• Día 1 · ${red}: presentar *${productoPrincipal}* con precio, beneficio y link rastreado.`,
    `• Día 2 · WhatsApp: estado con *${productoPrincipal}* y una llamada directa para consultar.`,
    `• Día 3 · Facebook: repetir en grupos usando foto y destacar ${motivoVisitas.split('\n')[0] || 'su actividad reciente'}.`,
    `• Día 4 · ${red}: Reel o video corto mostrando ${productoPrincipal} en uso.`,
    `• Día 5 · Instagram/Facebook: carrusel con ${otrosProductos || productoPrincipal}.`,
    `• Día 6 · WhatsApp: recordatorio de disponibilidad o oferta real para ${productoPrincipal}.`,
    '• Día 7 · Todas las redes: publicar el reporte rápido, testimonios o preguntas frecuentes.',
  ].join('\n')

  return [
    '📣 *Publicidad lista para copiar*',
    '',
    copy,
    '',
    `🔗 Campaña rastreable: *${campanaId}*`,
    '',
    '📈 *Productos elegidos por actividad*',
    motivoVisitas,
    sugerenciaEvento,
    '',
    '🎯 *Estrategia de 7 días*',
    calendario,
    '',
    '📌 Mejores horarios: 12:00–13:30 y 19:00–21:30.',
  ].join('\n').slice(0, 3500)
}
async function guardarSesion(numero: string, s: Partial<Sesion>) {
  await sesionRef(numero).set({ ...s, updatedAt: new Date().toISOString() }, { merge: true })
}

async function registrarActividadWhatsapp(mensajeId: string, campos: Record<string, unknown>) {
  try {
    await db().collection('whatsappActividad').doc(mensajeId).set(
      { ...campos, actualizadoAt: new Date().toISOString() },
      { merge: true },
    )
  } catch (err) {
    console.error('whatsapp: registrar actividad', err)
  }
}

// Tiendas cuyo WhatsApp (o el celular de la cuenta) es este número.
async function tiendasDelNumero(numero: string): Promise<Tienda[]> {
  const n = soloDigitos(numero)
  const variantes = Array.from(new Set([n, n.replace(/^591/, ''), n.replace(/^549/, '54')]))
  const ids = new Set<string>()
  const [porTienda, porUsuario, porCelular] = await Promise.all([
    db().collection('vendedores').where('whatsapp', 'in', variantes).get(),
    db().collection('usuarios').where('whatsapp', 'in', variantes).get(),
    db().collection('usuarios').where('celular', 'in', variantes).get(),
  ])
  porTienda.docs.forEach((d) => ids.add(d.id))
  ;[...porUsuario.docs, ...porCelular.docs].forEach((d) => ids.add(d.id))
  const docs = await Promise.all(Array.from(ids).slice(0, 10).map((id) => db().collection('vendedores').doc(id).get()))
  return docs.filter((d) => d.exists).map((d) => ({ id: d.id, ...(d.data() as any) }))
}

async function productosDe(tiendaId: string): Promise<Producto[]> {
  const snap = await db().collection('productos').where('vendedorId', '==', tiendaId).get()
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).filter((p) => p.estado !== 'rechazado')
}

const normal = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

function solicitudProspeccion(texto: string): { ciudad: string; rubros: string[] } | null {
  const normalizado = texto.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9,; ]+/g, ' ').replace(/\s+/g, ' ').trim()
  const esComando = /\b(busca|buscar|buscame|prospeccion|prospecta|prospectar|encontra|encontrar|barre|clientes potenciales)\b/.test(normalizado)
  if (!esComando) return null

  // La ciudad nombrada (cualquiera de la lista: Potosí, La Paz/El Alto, Sucre…); si no dice, Potosí.
  const sinTilde = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const nombres = todasLasCiudades().map((c) => ({ id: c.id, n: sinTilde(c.nombre) }))
  const ciudad = /\bel alto\b/.test(normalizado) ? 'la-paz' : nombres.find((c) => new RegExp(`\\b${c.n}\\b`).test(normalizado))?.id || 'potosi'
  const limpio = normalizado
    .replace(/\b(busca|buscar|buscame|prospeccion|prospecta|prospectar|encontra|encontrar|barre|clientes potenciales|clientes|negocios|tiendas|negocio|tienda|por rubro|por zona|zona|en la ciudad|en ciudad|de la ciudad|por favor|ejemplo|ej)\b/g, ' ')
    .replace(new RegExp(`\\b(?:(?:en|de)\\s+)?(${['bolivia', 'el alto', ...nombres.map((c) => c.n)].join('|')})\\b`, 'g'), ' ')
    .replace(/\s+/g, ' ')
    .trim()

  // "de ropa" → "ropa": se sacan las palabras sueltas del principio y del final.
  const relleno = /^(?:(?:de|del|la|las|los|el|en|para|con|que|venden|vendan|vende|algunas?|algunos?|unas?|unos?|mas|más)\s+)+|(?:\s+(?:de|del|en|para|con|que|por))+$/g
  const rubros = limpio
    .split(/[,;]|\s+y\s+/)
    .map((r) => r.trim().replace(relleno, '').trim())
    .filter((r) => r.length >= 3)
    .slice(0, 3)

  return { ciudad, rubros }
}

// "creaciones liz" → la tienda cuyo nombre más se parece.
async function buscarTienda(texto: string): Promise<Tienda | null> {
  const q = normal(texto)
  if (!q) return null
  const snap = await db().collection('vendedores').get()
  const tiendas = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as Tienda[]
  const puntaje = (t: Tienda) => {
    const n = normal(t.nombreNegocio || t.email || '')
    if (!n) return 0
    if (n === q) return 100
    if (n.includes(q) || q.includes(n)) return 60
    return q.split(' ').filter((w) => w.length > 2 && n.includes(w)).length * 10
  }
  const mejor = tiendas.map((t) => ({ t, p: puntaje(t) })).sort((a, b) => b.p - a.p)[0]
  return mejor && mejor.p >= 10 ? mejor.t : null
}

// Resuelve una tienda nombrada dentro de una instrucción del administrador.
// Se usa para marketing y auditoría; nunca cambia la tienda seleccionada
// de forma permanente en la sesión.
async function resolverTiendaMencionada(texto: string): Promise<Tienda | null> {
  const q = normal(texto)
  if (!q) return null
  const snap = await db().collection('vendedores').get()
  const tiendas = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })) as Tienda[]

  const candidatos = tiendas.map((t) => {
    const nombre = normal(t.nombreNegocio || '')
    const email = normal(t.email || '')
    let puntaje = 0
    if (nombre && q === nombre) puntaje = 100
    else if (nombre && q.includes(nombre)) puntaje = 80
    else if (nombre) {
      const palabras = nombre.split(' ').filter((p) => p.length >= 3)
      puntaje = palabras.filter((p) => q.includes(p)).length * 25
    }
    if (email && q.includes(email)) puntaje = Math.max(puntaje, 90)
    return { t, puntaje }
  }).sort((a, b) => b.puntaje - a.puntaje)

  const mejor = candidatos[0]
  return mejor && mejor.puntaje >= 50 ? mejor.t : null
}

// ── IA: entiende el mensaje ──

async function groqJSON(prompt: string, max = 1500): Promise<any | null> {
  if (!process.env.GROQ_API_KEY) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const r = await fetchIA('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal: ctrl.signal,
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: JSON.stringify({ model: 'openai/gpt-oss-120b', max_completion_tokens: max, reasoning_effort: 'low', response_format: { type: 'json_object' }, messages: [{ role: 'user', content: prompt }] }),
    })
    if (!r.ok) return null
    const d = await r.json()
    return JSON.parse(String(d.choices?.[0]?.message?.content || '{}').replace(/```json|```/g, '').trim())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function conTiempo<T>(trabajo: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      trabajo,
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms) }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

// "8000", "$ 8.000", "ARS 8,000.00", "15,50" → número (0 vale: "sin stock" = 0).
const numero = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null
  if (/^\s*0+([.,]0+)?\s*$/.test(String(v ?? ''))) return 0
  return leerPrecio(v)
}
const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 30) : typeof v === 'string' ? v.split(/[,/]+/).map((x) => x.trim()).filter(Boolean) : [])

// Datos de un producto nuevo a partir del texto que acompaña la foto.
async function leerProductoNuevo(texto: string, ciudadId: string): Promise<Partial<Nuevo>> {
  const r = await groqJSON(
    'Un vendedor de un marketplace manda por WhatsApp los datos de un producto para publicar. Extraé solo lo que dice, sin inventar. ' +
      `Texto: """${texto.slice(0, 800)}"""\n` +
      'Respondé SOLO JSON: {"nombre": "nombre comercial corto, con mayúscula inicial", "precio": número o null, "precioAntes": número tachado/anterior o null, ' +
      '"stock": número o null, "talles": ["…"], "colores": ["…"], "descripcion": "1-2 frases con lo que dijo (material, medidas, etc.) o vacío"}. ' +
      'Precios: "15.000" o "15 mil" = 15000; "15,50" = 15.5.' + guiaIdioma(ciudadId),
    800,
  )
  if (!r) {
    // Sin IA: el número más grande es el precio y el resto es el nombre.
    const precio = Math.max(0, ...(texto.match(/\d[\d.,]*/g) || []).map((x) => numero(x) || 0))
    return { nombre: texto.replace(/\$?\s*\d[\d.,]*/g, '').replace(/\s+/g, ' ').trim().slice(0, 80), precio: precio || null }
  }
  return {
    nombre: String(r.nombre || '').trim().slice(0, 100),
    precio: numero(r.precio),
    precioOriginal: numero(r.precioAntes),
    stock: r.stock == null ? null : Math.round(numero(r.stock) ?? 0),
    talles: lista(r.talles),
    colores: lista(r.colores),
    descripcionCorta: String(r.descripcion || '').trim().slice(0, 300),
  }
}

type Intencion =
  | { accion: 'modificar'; productoId: string; cambios: Cambios }
  | { accion: 'crear'; datos: Partial<Nuevo> }
  | { accion: 'corregir'; cambios: Partial<Nuevo> }
  | { accion: 'listar' | 'ayuda' | 'consulta' }
  | { accion: 'otro'; respuesta?: string }

async function interpretar(texto: string, productos: Producto[], pendiente: Pendiente | null | undefined, ciudadId: string): Promise<Intencion> {
  const catalogo = productos.slice(0, 200).map((p) => `${p.id} | ${p.nombre} | precio ${p.precio}${p.precioOriginal ? ` (antes ${p.precioOriginal})` : ''} | stock ${p.stock ?? '-'} | ${p.estado === 'oculto' ? 'oculto' : 'publicado'}`).join('\n')
  const r = await groqJSON(
    'Sos el asistente de WhatsApp de una tienda en Clasi Click (marketplace). El vendedor te escribe para cambiar sus productos. ' +
      'Productos de la tienda (id | nombre | datos):\n' + (catalogo || '(sin productos)') + '\n\n' +
      (pendiente?.tipo === 'crear' ? `Hay un producto NUEVO esperando confirmación: ${JSON.stringify(pendiente.datos)}. Si el mensaje corrige ese producto (precio, nombre, talles…), la acción es "corregir".\n` : '') +
      `Mensaje: """${texto.slice(0, 800)}"""\n\n` +
      'Acciones posibles:\n' +
      '- "modificar": cambiar UN producto existente. "productoId" EXACTO de la lista (el que mejor coincide con lo que nombra) y "cambios" con solo lo que pide: ' +
      '{"precio": número, "precioOriginal": número (precio tachado; si pide "oferta X%" poné el precio actual como precioOriginal y el nuevo precio con el descuento), "stock": número ("sin stock" = 0), "estado": "oculto" | "activo" (ocultar/pausar = oculto; publicar/mostrar = activo), "nombre", "descripcionCorta", "talles": [], "colores": []}\n' +
      '- "crear": publicar un producto nuevo sin foto ("datos": {"nombre","precio","precioAntes","stock","talles","colores","descripcion"})\n' +
      '- "corregir": corrige el producto nuevo pendiente ("cambios" con los mismos campos que "datos")\n' +
      '- "consulta": pregunta algo sobre su tienda sin pedir un cambio (stock de un producto, resumen, cómo le va, ventas, pedidos, visitas, qué se vende más, marketing o publicaciones)\n' +
      '- "listar": quiere ver la lista de sus productos · "ayuda": pregunta cómo se usa el asistente\n' +
      '- "otro": cualquier otra cosa; poné en "respuesta" una respuesta corta y amable.\n' +
      'Precios: "15.000" o "15 mil" = 15000. Respondé SOLO JSON: {"accion": "...", "productoId": "...", "cambios": {...}, "datos": {...}, "respuesta": "..."}' +
      guiaIdioma(ciudadId),
  )
  if (!r) return { accion: 'otro', respuesta: 'Ahora no puedo entender mensajes (la IA no responde). Probá en un rato.' }
  if (r.accion === 'modificar' && productos.some((p) => p.id === r.productoId)) return { accion: 'modificar', productoId: r.productoId, cambios: sanearCambios(r.cambios) }
  if (r.accion === 'crear') return { accion: 'crear', datos: { ...r.datos, precio: numero(r.datos?.precio), precioOriginal: numero(r.datos?.precioAntes), talles: lista(r.datos?.talles), colores: lista(r.datos?.colores), descripcionCorta: String(r.datos?.descripcion || '') } }
  if (r.accion === 'corregir' && pendiente?.tipo === 'crear') return { accion: 'corregir', cambios: { ...sanearCambios(r.cambios), ...(r.cambios?.precioAntes != null ? { precioOriginal: numero(r.cambios.precioAntes) } : {}) } as Partial<Nuevo> }
  if (r.accion === 'listar' || r.accion === 'ayuda' || r.accion === 'consulta') return { accion: r.accion }
  return { accion: 'otro', respuesta: typeof r.respuesta === 'string' ? r.respuesta.slice(0, 500) : undefined }
}

function sanearCambios(c: any): Cambios {
  const out: Cambios = {}
  if (!c || typeof c !== 'object') return out
  if (c.precio != null && numero(c.precio)) out.precio = numero(c.precio)!
  if (c.precioOriginal !== undefined) out.precioOriginal = c.precioOriginal === null ? null : numero(c.precioOriginal)
  if (c.stock != null && numero(c.stock) != null) out.stock = Math.round(numero(c.stock)!)
  if (c.estado === 'oculto' || c.estado === 'activo') out.estado = c.estado
  if (typeof c.nombre === 'string' && c.nombre.trim()) out.nombre = c.nombre.trim().slice(0, 120)
  if (typeof c.descripcionCorta === 'string') out.descripcionCorta = c.descripcionCorta.trim().slice(0, 300)
  if (c.talles !== undefined) out.talles = lista(c.talles)
  if (c.colores !== undefined) out.colores = lista(c.colores)
  return out
}

// ── Alta de tiendas (solo admin) ──

// Pedido de alta en cualquier forma: "creame una tienda X", "haceme un usuario",
// "quiero crear una tienda", "dar de alta un vendedor", "tienda nueva X", "alta X"…
const VERBO_ALTA = String.raw`(?:(?:quiero|quisiera|necesito|me\s+(?:pod[eé]s|puedes)|pod[eé]s|puedes|por\s+favor)\s+)?(?:cr[eé]a(?:me|le|nos|r)?|cre[aá]|ha(?:z|c[eé])(?:me|le)?|hac[eé]r|arm[aá](?:me|le|r)?|abr[ií](?:me|le|r)?|agreg[aá](?:me|le|r)?|registr[aá](?:me|le|r)?|d(?:a|ar|ame|ale|[aá]me|[aá]le)\s+de\s+alta|alta(?:\s+de)?)`
const QUIEN_ALTA = '(?:tienda|usuario|usuaria|vendedor|vendedora|cuenta|negocio)'
const PIDE_ALTA = new RegExp(
  String.raw`^\s*(?:${VERBO_ALTA}(?:\s+(?:una|un|la|el|otra|otro))?(?:\s+(?:nueva|nuevo))?\s+${QUIEN_ALTA}(?:\s+(?:nueva|nuevo))?|(?:nueva|nuevo|otra|otro)\s+${QUIEN_ALTA}|${QUIEN_ALTA}\s+(?:nueva|nuevo)|alta)(?![a-záéíóúñ])[\s:,.-]*`,
  'i'
)

// Saca los datos de la tienda del mensaje (y los suma a los que ya había).
async function leerAlta(texto: string, previo: Alta | null): Promise<Alta> {
  const { ciudades } = await cargarCiudadesServidor()
  const lista = ciudades.filter((c) => c.estado !== 'cerrada').map((c) => `${c.id} = ${c.nombre} (${c.pais})`).join('\n')
  const ia = await groqJSON(
    'El administrador de Clasi Click (marketplace) quiere dar de alta una tienda nueva. Sacá del mensaje los datos que diga (los que no diga, null). ' +
      'Ciudades posibles (devolvé el id):\n' + lista + '\n' +
      (previo ? `Datos que ya tenemos (el mensaje puede corregirlos o completarlos): ${JSON.stringify(previo)}\n` : '') +
      `Mensaje: «${texto.slice(0, 800)}»\n` +
      'Respondé SOLO JSON: {"nombreNegocio": "nombre de la tienda o null", "nombre": "nombre de la persona o null", "email": "email o null", "whatsapp": "número tal cual, solo dígitos, o null", "ciudad": "id de la lista o null"}',
    600
  )
  const email = String(ia?.email || texto.match(/[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}/i)?.[0] || '').trim().toLowerCase()
  const whatsapp = soloDigitos(ia?.whatsapp || texto.replace(/\S+@\S+/g, ' ').match(/\+?\d[\d\s()-]{7,}\d/)?.[0] || '')
  const ciudad = ciudades.some((c) => c.id === ia?.ciudad) ? String(ia.ciudad) : ''
  // Sin IA: en "nueva tienda Potoco, …" el nombre es lo primero después del pedido.
  const primero = previo ? '' : texto.replace(PIDE_ALTA, '').split(/[,;\n]/)[0].replace(/^(para|de|llamad[ao]|que se llame)\s+/i, '').replace(/[?¿!.]+$/, '').trim()
  const nombreSinIA = primero && !/@|\d{6,}/.test(primero) ? primero : ''
  const nuevo: Alta = { nombreNegocio: String(ia?.nombreNegocio || nombreSinIA).trim().slice(0, 80), nombre: String(ia?.nombre || '').trim().slice(0, 80), email, whatsapp, ciudad }
  return {
    nombreNegocio: nuevo.nombreNegocio || previo?.nombreNegocio || '',
    nombre: nuevo.nombre || previo?.nombre || '',
    email: nuevo.email || previo?.email || '',
    whatsapp: nuevo.whatsapp || previo?.whatsapp || '',
    ciudad: nuevo.ciudad || previo?.ciudad || '',
  }
}

const resumenAlta = (a: Alta) =>
  [
    '🆕 *Tienda nueva*',
    `🏪 Nombre: ${a.nombreNegocio || '⚠️ falta'}`,
    a.nombre ? `👤 Persona: ${a.nombre}` : '',
    `📧 Email (para entrar): ${a.email || '⚠️ falta'}`,
    `📱 WhatsApp: ${a.whatsapp ? `+${a.whatsapp}` : 'sin número (no va a poder usar el bot)'}`,
    `📍 Ciudad: ${a.ciudad ? buscarCiudad(a.ciudad).nombre : 'Potosí (no dijiste otra)'}`,
  ].filter(Boolean).join('\n')

// Devuelve la respuesta, o null si el mensaje no es parte de un alta.
async function manejarAlta(de: string, texto: string, sesion: Sesion, mensajeId: string, admin: boolean): Promise<unknown> {
  const pend = sesion.pendiente?.tipo === 'alta' ? sesion.pendiente.datos : null
  const auditoriaId = sesion.pendiente?.tipo === 'alta' ? sesion.pendiente.auditoriaId : undefined
  if (pend && esNo(texto)) {
    await guardarSesion(de, { pendiente: null })
    if (auditoriaId) await registrarEventoAgenteVendedor(auditoriaId, { estado: 'rechazado', rechazada: true })
    await registrarEventoAgenteVendedor(mensajeId, { tipo: 'alta_vendedor', estado: 'rechazado', accion: 'alta_vendedor' })
    return enviarTexto(de, '👌 Cancelado, no creé ninguna tienda.')
  }
  if (pend && esSi(texto)) {
    if (!pend.nombreNegocio || !pend.email) return enviarTexto(de, `⚠️ Falta ${!pend.nombreNegocio ? 'el nombre de la tienda' : 'el email'}. Escribilo y te muestro el resumen de nuevo.`)
    if (auditoriaId) await registrarEventoAgenteVendedor(auditoriaId, { estado: 'aprobado', aprobada: true })
    await registrarEventoAgenteVendedor(mensajeId, { tipo: 'alta_vendedor', estado: 'aprobado', accion: 'alta_vendedor' })
    try {
      // País del número: por su código; si no tiene, el de la ciudad.
      const pais = pend.whatsapp.startsWith('54') ? 'AR' : pend.whatsapp.startsWith('591') ? 'BO' : undefined
      const r = await crearUsuarioAdmin({ email: pend.email, nombre: pend.nombre, nombreNegocio: pend.nombreNegocio, whatsapp: pend.whatsapp, whatsappPais: pais, ciudad: pend.ciudad || undefined })
      await guardarSesion(de, { tiendaId: r.uid, pendiente: null })
      if (auditoriaId) await registrarEventoAgenteVendedor(auditoriaId, { estado: 'ejecutado', ejecutada: true, tiendaId: r.uid, tiendaNombre: pend.nombreNegocio })
      await registrarEventoAgenteVendedor(mensajeId, { estado: 'ejecutado', ejecutada: true, tiendaId: r.uid, tiendaNombre: pend.nombreNegocio })
      await enviarTexto(
        de,
        `✅ Creada *${pend.nombreNegocio}* (${buscarCiudad(r.ciudad).nombre}).\n\n🏪 Ya estás trabajando en esta tienda: mandá las fotos de sus productos (con nombre y precio) y las cargo.\nPara volver a otra: *tienda Nombre*.\n\n👇 Este mensaje es para reenviarle al vendedor:`
      )
      return enviarTexto(
        de,
        [
          `👋 ¡Hola${pend.nombre ? ` ${pend.nombre.split(' ')[0]}` : ''}! Ya está creada tu tienda *${pend.nombreNegocio}* en Clasi Click.`,
          `🔗 Tu tienda: ${SITE_URL}/tienda/${r.uid}`,
          `📧 Tu usuario: ${r.email}`,
          r.link ? `🔑 Elegí tu contraseña acá: ${r.link}` : `🔑 Entrá en ${SITE_URL}/login`,
          r.whatsapp ? '📲 También podés cargar productos mandando la foto con nombre y precio a este mismo número de WhatsApp.' : '',
        ].filter(Boolean).join('\n')
      )
    } catch (err) {
      if (err instanceof ErrorAlta) {
        if (auditoriaId) await registrarEventoAgenteVendedor(auditoriaId, { estado: 'propuesta', aprobada: false })
        await registrarEventoAgenteVendedor(mensajeId, { estado: 'respondido' })
        return enviarTexto(de, `⚠️ ${err.message}\nCorregilo escribiendo el dato (ej. otro email) o *cancelar*.`)
      }
      if (auditoriaId) await registrarEventoAgenteVendedor(auditoriaId, { estado: 'error', error: true })
      await registrarEventoAgenteVendedor(mensajeId, { estado: 'error', error: true })
      await registrarEstadoBot({ ultimoErrorProceso: { at: new Date().toISOString(), de, texto: `Alta: ${(err as any)?.message || err}` } })
      return enviarTexto(de, 'No pude crear la tienda (error del servidor). Probá de nuevo en un rato o creala desde Admin → Usuarios.')
    }
  }
  if (!pend && !PIDE_ALTA.test(texto)) return null
  // Respuesta directa a la pregunta que hizo el bot: se toma tal cual, sin IA
  // (si no, "Alejandra look" terminaba como nombre de la persona).
  const corto = texto.trim().replace(/^(se llama|el nombre es|nombre:?|la tienda se llama|tienda:?)\s+/i, '').replace(/[.!]+$/, '').trim()
  const respondeNombre = !!pend && !pend.nombreNegocio && corto.length >= 2 && corto.length <= 60 && !/@|\d{6,}/.test(corto) && !PIDE_ALTA.test(texto)
  const emailSuelto = texto.match(/[^\s@,;]+@[^\s@,;]+\.[a-z]{2,}/i)?.[0]
  const respondeEmail = !!pend && !!pend.nombreNegocio && !pend.email && !!emailSuelto && texto.trim().split(/\s+/).length <= 2
  const datos = respondeNombre
    ? { ...pend!, nombreNegocio: corto.slice(0, 80) }
    : respondeEmail
      ? { ...pend!, email: emailSuelto!.toLowerCase() }
      : await leerAlta(texto, pend)
  const completa = Boolean(datos.nombreNegocio && datos.email)
  const idAuditoria = completa ? (auditoriaId || mensajeId) : undefined
  await guardarSesion(de, { pendiente: { tipo: 'alta', datos, ...(idAuditoria ? { auditoriaId: idAuditoria } : {}) } })
  const falta = !datos.nombreNegocio ? '✍️ ¿Cómo se llama la tienda?' : !datos.email ? '📧 ¿Qué email va a usar para entrar? (si no tiene, creale uno de Gmail)' : ''
  if (completa && idAuditoria) {
    await registrarEventoAgenteVendedor(idAuditoria, {
      tipo: 'alta_vendedor',
      estado: 'propuesta',
      accion: 'alta_vendedor',
      actor: admin ? 'admin' : 'vendedor',
      huboPropuesta: true,
    })
    if (idAuditoria !== mensajeId) await registrarEventoAgenteVendedor(mensajeId, { tipo: 'correccion', estado: 'respondido' })
  } else {
    await registrarEventoAgenteVendedor(mensajeId, { tipo: 'alta_vendedor', estado: 'respondido', accion: 'alta_vendedor' })
  }
  if (falta) return enviarTexto(de, `${resumenAlta(datos)}\n\n${falta}`)
  return enviarBotones(de, `${resumenAlta(datos)}\n\n¿La creo? (podés corregir escribiendo, ej: _ciudad La Paz_)`, [{ id: 'si', titulo: '✅ Crear' }, { id: 'no', titulo: '❌ Cancelar' }])
}

// ── Textos ──

const plata = (n: number | null | undefined, ciudadId: string) => formatoMoneda(Number(n || 0), paisDeCiudad(ciudadId))

function resumenNuevo(d: Nuevo, ciudadId: string, rubroLabel: string) {
  return [
    `🛍️ *${d.nombre || 'Sin nombre'}*`,
    `💰 ${d.precio ? plata(d.precio, ciudadId) : '⚠️ falta el precio'}${d.precioOriginal && d.precio && d.precioOriginal > d.precio ? ` (antes ${plata(d.precioOriginal, ciudadId)})` : ''}`,
    d.talles.length ? `📏 ${v(ciudadId, 'Tallas', 'Talles')}: ${d.talles.join(', ')}` : '',
    d.colores.length ? `🎨 Colores: ${d.colores.join(', ')}` : '',
    d.stock != null ? `📦 Stock: ${d.stock}` : '',
    `🏷️ Categoría: ${rubroLabel || 'sin definir (queda pendiente de revisión)'}`,
    d.descripcionCorta ? `📝 ${d.descripcionCorta}` : '',
  ].filter(Boolean).join('\n')
}

function resumenCambios(p: Producto, c: Cambios, ciudadId: string) {
  const l: string[] = []
  if (c.nombre) l.push(`Nombre: ${p.nombre} → *${c.nombre}*`)
  if (c.precio != null) l.push(`Precio: ${plata(p.precio, ciudadId)} → *${plata(c.precio, ciudadId)}*`)
  if (c.precioOriginal !== undefined) l.push(c.precioOriginal ? `Precio tachado: *${plata(c.precioOriginal, ciudadId)}*` : 'Sin precio tachado')
  if (c.stock != null) l.push(`Stock: ${p.stock ?? 'sin control'} → *${c.stock}*`)
  if (c.estado) l.push(c.estado === 'oculto' ? '*Ocultar* (no se ve en la tienda)' : '*Publicar* (se ve en la tienda)')
  if (c.descripcionCorta !== undefined) l.push(`Descripción: _${c.descripcionCorta || '(vacía)'}_`)
  if (c.talles) l.push(`Talles: *${c.talles.join(', ') || '(ninguno)'}*`)
  if (c.colores) l.push(`Colores: *${c.colores.join(', ') || '(ninguno)'}*`)
  return l.join('\n')
}

const ayuda = (ciudadId: string, admin: boolean) =>
  [
    '👋 Soy el asistente de *Clasi Click*. Puedo cargar y cambiar productos de tu tienda:',
    '',
    `📷 *Producto nuevo:* ${v(ciudadId, 'manda una foto con el texto', 'mandá una foto con el texto')}, ej: _Remera oversize 15000 talles S M L stock 5_`,
    '💰 *Precio:* _precio buzo canguro 14000_',
    '🔥 *Oferta:* _oferta campera 20%_',
    '📦 *Stock:* _stock jean mom 3_ o _sin stock jean mom_',
    '🙈 *Ocultar / publicar:* _ocultar remera_ · _publicar remera_',
    '📋 *Ver tus productos:* _lista_',
    '📊 *Preguntame lo que quieras:* _resumen_ · _¿cuánto stock tengo del buzo?_ · _¿cómo me fue esta semana?_ · _¿qué pedidos tengo?_ · _¿cómo van mis publicaciones?_',
    admin ? '🛠️ *Admin:* _tienda Creaciones Liz_ para elegir en qué tienda trabajás' : '',
    admin ? '🆕 *Admin, tienda nueva:* _nueva tienda Creaciones Liz, liz@gmail.com, 1125952486, Buenos Aires_' : '',
    '',
    'Siempre te muestro el cambio y espero tu ✅ antes de guardar.',
  ].filter((x) => x !== '').join('\n')

// ── Guardar ──

async function crearProducto(t: Tienda, d: Nuevo, numeroWa: string): Promise<string> {
  const ahora = new Date().toISOString()
  const ciudad = ciudadDe(t)
  const moderacionIA = await evaluarConIA(`Producto: ${d.nombre}\nRubro: ${d.rubro}\nPrecio: ${d.precio}`).catch(() => null)
  const ref = await db().collection('productos').add({
    nombre: d.nombre,
    rubro: d.rubro,
    publico: d.publico || 'unisex',
    precio: d.precio,
    precioOriginal: d.precioOriginal && d.precio && d.precioOriginal > d.precio ? d.precioOriginal : null,
    icono: 'shoe',
    imagenUrl: d.imagenUrl,
    imagenViewerUrl: '',
    thumbUrl: d.thumbUrl || d.imagenUrl,
    descripcionCorta: d.descripcionCorta,
    descripcionLarga: '',
    talles: d.talles,
    colores: d.colores,
    materiales: '',
    compraMinima: 1,
    stock: d.stock,
    fotosAdicionales: [],
    vendedorId: t.id,
    vendedor: t.email || '',
    cargadoPorWhatsapp: soloDigitos(numeroWa),
    cargadoPorWhatsappAdmin: esAdminWhatsapp(numeroWa),
    ...(d.whatsappMensajeId ? { whatsappMensajeId: d.whatsappMensajeId } : {}),
    tiendaNombre: t.nombreNegocio || '',
    tiendaLogoUrl: t.logoUrl || '',
    ciudad,
    enviaATodoBolivia: !!t.tiposVenta?.haceEnvios && t.envioPropio?.alcance === 'bolivia',
    ...(Array.isArray(t.visibleEn) && t.visibleEn.length ? { visibleEn: t.visibleEn } : {}),
    plan: 'basico',
    // Sin categoría no se puede mostrar bien: queda para revisar.
    estado: d.rubro ? 'activo' : 'pendiente',
    moderacionIA,
    createdAt: ahora,
    updatedAt: ahora,
  })
  if (d.whatsappMensajeId) {
    await registrarActividadWhatsapp(d.whatsappMensajeId, {
      estado: 'producto_creado',
      productoId: ref.id,
      productoNombre: d.nombre,
      productoCreadoAt: ahora,
    })
  }
  const etiquetasBusqueda = await etiquetasParaProducto({ nombre: d.nombre, rubro: d.rubro, publico: d.publico, descripcionCorta: d.descripcionCorta, colores: d.colores }).catch(() => [])
  if (etiquetasBusqueda.length) await ref.update({ etiquetasBusqueda }).catch(() => {})
  return ref.id
}

async function modificarProducto(id: string, c: Cambios) {
  const ref = db().collection('productos').doc(id)
  const actual = (await ref.get()).data() || {}
  const cambios: Record<string, unknown> = { ...c, updatedAt: new Date().toISOString() }
  // Un precio tachado menor o igual al precio no es oferta.
  const precio = (c.precio ?? actual.precio) as number
  if ('precioOriginal' in c && c.precioOriginal != null && !(c.precioOriginal > precio)) cambios.precioOriginal = null
  if (c.nombre || c.descripcionCorta !== undefined) {
    const etiquetas = await etiquetasParaProducto({ ...actual, ...cambios }).catch(() => [])
    if (etiquetas.length) cambios.etiquetasBusqueda = etiquetas
  }
  await ref.update(cambios)
}

// ── El mensaje ──

export type MensajeWhatsapp = {
  id: string
  from: string
  type: string
  text?: { body?: string }
  image?: { id: string; caption?: string }
  interactive?: { button_reply?: { id: string; title: string } }
  button?: { text?: string; payload?: string }
}

export async function procesarMensaje(m: MensajeWhatsapp) {
  const de = soloDigitos(m.from)
  // Meta reintenta si tarda: cada mensaje se procesa una sola vez.
  try {
    await db().collection('whatsappMensajes').doc(m.id).create({ de, tipo: m.type, at: new Date().toISOString() })
  } catch {
    return
  }
  const admin = esAdminWhatsapp(de)
  await registrarEventoAgenteVendedor(m.id, {
    createdAt: new Date().toISOString(),
    actor: admin ? 'admin' : 'vendedor',
    tipo: m.type === 'image' ? 'foto_producto' : 'mensaje',
    estado: 'recibido',
  })
  if (m.type === 'image') {
    await registrarActividadWhatsapp(m.id, {
      mensajeId: m.id,
      numero: de,
      esAdmin: admin,
      tipo: 'foto',
      estado: 'recibida',
      at: new Date().toISOString(),
    })
  }
  await cargarCiudadesServidor().catch(() => null)
  const texto = String(m.text?.body || m.image?.caption || m.interactive?.button_reply?.id || m.button?.payload || m.button?.text || '').trim()
  const sesion = await leerSesion(de)

  if (admin && m.type !== 'image') {
    const prospeccion = solicitudProspeccion(texto)
    const pideAgente = /\bagente comercial\b|\bagente de prospeccion\b/.test(normal(texto))
    if (prospeccion || pideAgente) {
      if (!prospeccion?.rubros.length) {
        return enviarTexto(de, '🔎 *Agente Comercial listo.* Decime qué rubro querés buscar y en qué ciudad. Ejemplos: *Busca restaurantes en Potosí* o *Busca ferreterías y clínicas en La Paz*.')
      }

      const ciudadNombre = buscarCiudad(prospeccion.ciudad).nombre
      const resultados: Array<{ rubro: string; fuente?: string; encontrados?: number; creados?: Awaited<ReturnType<typeof prospectarNegocios>>['creados']; repetidos?: string[]; yaEnClasiClick?: string[]; error?: string }> = []
      for (const rubro of prospeccion.rubros) {
        try {
          const resultado = await prospectarNegocios(rubro, prospeccion.ciudad, 12)
          resultados.push({ rubro, ...resultado })
        } catch (error) {
          console.error(`Agente Comercial: búsqueda de ${rubro} en ${ciudadNombre}`, error)
          resultados.push({ rubro, error: error instanceof Error ? error.message : 'Error desconocido al buscar.' })
        }
      }

      const encontrados = resultados.reduce((total, resultado) => total + (resultado.encontrados || 0), 0)
      const creados = resultados.flatMap((resultado) => resultado.creados || [])
      const repetidos = resultados.reduce((total, resultado) => total + (resultado.repetidos?.length || 0), 0)
      const yaEstan = resultados.flatMap((resultado) => resultado.yaEnClasiClick || [])
      const conCelular = creados.filter((lead) => lead.tieneCelular)
      const errores = resultados.filter((resultado) => resultado.error)
      await registrarEventoAgenteVendedor(m.id, {
        tipo: 'otro',
        estado: errores.length === resultados.length ? 'error' : 'ejecutado',
        accion: 'prospeccion',
        error: errores.length > 0,
      })

      if (!encontrados && errores.length) {
        return enviarTexto(de, `⚠️ No pude completar la búsqueda en ${ciudadNombre}.\n${errores.map((r) => `• ${r.rubro}: ${r.error}`).join('\n')}`)
      }

      const resumen = resultados.map((resultado) => {
        if (resultado.error) return `• ${resultado.rubro}: no se pudo buscar (${resultado.error})`
        return `• ${resultado.rubro}: ${resultado.encontrados || 0} encontrados; ${(resultado.creados || []).length} nuevos en CRM${resultado.repetidos?.length ? `; ${resultado.repetidos.length} repetidos` : ''}${resultado.yaEnClasiClick?.length ? `; ${resultado.yaEnClasiClick.length} ya están en Clasi Click` : ''} · ${resultado.fuente === 'google' ? 'Google Places' : 'OpenStreetMap'}`
      })
      // Primero los que tienen celular, con el link de WhatsApp y el mensaje ya escrito (lo manda el admin).
      const ordenados = [...conCelular, ...creados.filter((lead) => !lead.tieneCelular)]
      const muestra = ordenados.slice(0, 5).map((lead) => {
        const mensaje = lead.estrategia?.mensajeInicial || 'Preparado en el CRM'
        const contacto = lead.tieneCelular && lead.whatsapp
          ? `\n📱 Escribile: ${linkWhatsapp(lead.whatsapp, mensaje)}`
          : lead.whatsapp ? `\n☎️ Teléfono fijo: ${lead.whatsapp} (sin WhatsApp)` : '\n☎️ Sin teléfono: buscalo en Facebook o Instagram'
        return `\n\n*${lead.nombre}* · potencial ${lead.puntajeProspeccion ?? 5}/10${lead.direccion ? `\n📍 ${lead.direccion}` : ''}${contacto}`
      }).join('')
      return enviarTexto(de, `🔎 *Prospección en ${ciudadNombre}*\n${resumen.join('\n')}\n\nTotal: *${encontrados} encontrados*, *${creados.length} nuevos guardados* (📱 *${conCelular.length} con celular*)${repetidos ? `, ${repetidos} repetidos omitidos` : ''}${yaEstan.length ? `, ${yaEstan.length} ya venden en Clasi Click` : ''}.${errores.length ? `\n\n⚠️ Errores:\n${errores.map((r) => `• ${r.rubro}: ${r.error}`).join('\n')}` : ''}${muestra}\n\nNo contacté a nadie: tocá el link 📱 y se abre tu WhatsApp con el mensaje listo para mandar. Todos quedaron en Admin → Captar tiendas.`)
    }
  }

  // ¿En qué tienda trabaja?
  let tienda: Tienda | null = null
  const propias = await tiendasDelNumero(de)
  // "tienda nueva X" es un alta, no elegir la tienda "nueva X".
  const pideTienda = PIDE_ALTA.test(texto) ? null : texto.match(/^tienda\s*:?\s+(.+)$/i)
  if (admin && pideTienda) {
    const t = await buscarTienda(pideTienda[1])
    if (!t) {
      await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'respondido', accion: 'seleccionar_tienda' })
      return enviarTexto(de, `No encontré la tienda “${pideTienda[1]}”. Escribí el nombre como figura en Clasi Click.\n🆕 Si es nueva: *nueva tienda ${pideTienda[1]}, su email, su WhatsApp, ciudad*`)
    }
    await guardarSesion(de, { tiendaId: t.id, pendiente: null })
    await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'respondido', accion: 'seleccionar_tienda', tiendaId: t.id, tiendaNombre: t.nombreNegocio || null })
    const n = (await productosDe(t.id)).length
    return enviarTexto(de, `🏪 Listo, trabajás en *${t.nombreNegocio || t.email}* (${buscarCiudad(ciudadDe(t)).nombre}, ${n} productos).\nMandá una foto con su texto o escribí lo que querés cambiar.`)
  }
  // 🆕 Admin: alta de una tienda nueva (y después sus productos).
  if (admin && m.type !== 'image' && texto && (PIDE_ALTA.test(texto) || sesion.pendiente?.tipo === 'alta')) {
    const respuesta = await manejarAlta(de, texto, sesion, m.id, admin)
    if (respuesta !== null) return respuesta
  }
  // Solo los números de WHATSAPP_ADMINS dan de alta tiendas: a los demás se les dice por qué.
  if (!admin && m.type !== 'image' && PIDE_ALTA.test(texto)) {
    return enviarTexto(de, `Solo el administrador de Clasi Click puede crear tiendas por WhatsApp (este número, +${de}, no está como admin).\nPara abrir tu tienda registrate en ${SITE_URL}/vender`)
  }
  if (sesion.tiendaId && (admin || propias.some((t) => t.id === sesion.tiendaId))) {
    const d = await db().collection('vendedores').doc(sesion.tiendaId).get()
    if (d.exists) tienda = { id: d.id, ...(d.data() as any) }
  }
  if (!tienda && propias.length === 1) tienda = propias[0]
  if (m.type === 'image') {
    await registrarActividadWhatsapp(m.id, {
      estado: tienda ? 'procesando' : 'sin_tienda',
      tiendaId: tienda?.id || null,
      tiendaNombre: tienda?.nombreNegocio || tienda?.email || null,
    })
  }
  if (!tienda) {
    if (admin) {
      await registrarEventoAgenteVendedor(m.id, { estado: 'sin_tienda' })
      return enviarTexto(de, '🛠️ Sos admin: primero elegí la tienda, ej: *tienda Creaciones Liz*\n🆕 O creá una nueva: *nueva tienda Creaciones Liz, liz@gmail.com, 1125952486, Buenos Aires*')
    }
    if (propias.length > 1) {
      // Varias tiendas con el mismo número: se elige escribiendo su nombre.
      const elegida = propias.find((t) => texto && normal(t.nombreNegocio || '').includes(normal(texto)))
      if (elegida) {
        await guardarSesion(de, { tiendaId: elegida.id, pendiente: null })
        await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'respondido', accion: 'seleccionar_tienda', tiendaId: elegida.id, tiendaNombre: elegida.nombreNegocio || null })
        return enviarTexto(de, `🏪 Listo: *${elegida.nombreNegocio}*. Mandá una foto con su texto o escribí lo que querés cambiar.`)
      }
      await registrarEventoAgenteVendedor(m.id, { estado: 'respondido', accion: 'seleccionar_tienda' })
      return enviarTexto(de, `Tenés varias tiendas: ${propias.map((t) => `*${t.nombreNegocio || t.id}*`).join(', ')}. Escribí el nombre de la que querés usar.`)
    }
    await registrarEventoAgenteVendedor(m.id, { estado: 'sin_tienda' })
    return enviarTexto(de, `Este número no está registrado en ninguna tienda de Clasi Click. Cargá tu WhatsApp en ${SITE_URL}/vender → Mi tienda, o pedile al administrador que te dé de alta.`)
  }

  let ciudadId = ciudadDe(tienda)
  const pendiente = sesion.pendiente || null

  // ✅ / ❌ de lo que estaba esperando.
  if (pendiente && esSi(texto)) {
    const tipoAccion = pendiente.tipo === 'crear' ? 'crear_producto' : 'modificar_producto'
    const idAuditoria = pendiente.auditoriaId || m.id
    await registrarEventoAgenteVendedor(idAuditoria, { estado: 'aprobado', aprobada: true })
    await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'aprobado', accion: tipoAccion, tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
    await guardarSesion(de, { pendiente: null })
    if (pendiente.tipo === 'crear') {
      if (!pendiente.datos.nombre || !pendiente.datos.precio) {
        await guardarSesion(de, { pendiente })
        await registrarEventoAgenteVendedor(idAuditoria, { estado: 'propuesta', aprobada: false })
        await registrarEventoAgenteVendedor(m.id, { estado: 'respondido' })
        return enviarTexto(de, !pendiente.datos.nombre ? '⚠️ Falta el nombre. Escribilo, ej: *Conjunto de keten frizado*' : '⚠️ Falta el precio. Escribilo, ej: *15000*')
      }
      try {
        const id = await crearProducto(tienda, pendiente.datos, de)
        await registrarEventoAgenteVendedor(idAuditoria, { estado: 'ejecutado', ejecutada: true, tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
        await registrarEventoAgenteVendedor(m.id, { tipo: 'crear_producto', estado: 'ejecutado', ejecutada: true, tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
        return enviarTexto(de, `✅ ${pendiente.datos.rubro ? 'Publicado' : 'Guardado (pendiente: falta la categoría, la elegís en la web)'}: *${pendiente.datos.nombre}*\n${SITE_URL}/producto/${id}`)
      } catch (err) {
        await registrarEventoAgenteVendedor(idAuditoria, { estado: 'error', error: true })
        await registrarEventoAgenteVendedor(m.id, { estado: 'error', error: true })
        throw err
      }
    }
    if (pendiente.tipo !== 'modificar') return enviarTexto(de, ayuda(ciudadId, admin))
    try {
      await modificarProducto(pendiente.productoId, pendiente.cambios)
      await registrarEventoAgenteVendedor(idAuditoria, { estado: 'ejecutado', ejecutada: true, tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
      await registrarEventoAgenteVendedor(m.id, { tipo: 'modificar_producto', estado: 'ejecutado', ejecutada: true, tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
      return enviarTexto(de, `✅ Listo, actualicé *${pendiente.nombre}*.\n${SITE_URL}/producto/${pendiente.productoId}`)
    } catch (err) {
      await registrarEventoAgenteVendedor(idAuditoria, { estado: 'error', error: true })
      await registrarEventoAgenteVendedor(m.id, { estado: 'error', error: true })
      throw err
    }
  }
  if (pendiente && esNo(texto)) {
    if (pendiente.auditoriaId) await registrarEventoAgenteVendedor(pendiente.auditoriaId, { estado: 'rechazado', rechazada: true })
    await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'rechazado', accion: pendiente.tipo === 'crear' ? 'crear_producto' : 'modificar_producto', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
    await guardarSesion(de, { pendiente: null })
    if (pendiente.tipo === 'crear' && pendiente.datos.whatsappMensajeId) {
      await registrarActividadWhatsapp(pendiente.datos.whatsappMensajeId, { estado: 'cancelado' })
    }
    return enviarTexto(de, '👌 Descartado, no guardé nada.')
  }

  const arbol = await construirArbolCategoriasProductos().catch(() => null)
  const categorias = (arbol as any)?.categorias || CATEGORIAS_PRODUCTOS_BASE
  const etiquetaRubro = (id: string) => {
    const r = ((arbol as any)?.rubrosFlat || []).find((x: any) => x.id === id)
    return r ? [r.categoriaLabel, r.grupo, /^otros?$/i.test(r.label) ? '' : r.label].filter(Boolean).join(' › ') : ''
  }
  const pedirConfirmacion = async (p: Pendiente, cuerpo: string) => {
    const auditoriaId = p.auditoriaId || m.id
    const pendienteAuditable = { ...p, auditoriaId }
    const tipo = p.tipo === 'crear' ? 'crear_producto' : p.tipo === 'modificar' ? 'modificar_producto' : 'alta_vendedor'
    await guardarSesion(de, { pendiente: pendienteAuditable })
    await registrarEventoAgenteVendedor(auditoriaId, {
      tipo,
      estado: 'propuesta',
      accion: tipo,
      actor: admin ? 'admin' : 'vendedor',
      tiendaId: tienda.id,
      tiendaNombre: tienda.nombreNegocio || null,
      huboPropuesta: true,
    })
    if (auditoriaId !== m.id) {
      await registrarEventoAgenteVendedor(m.id, {
        tipo: 'correccion',
        estado: 'respondido',
        accion: tipo,
        tiendaId: tienda.id,
        tiendaNombre: tienda.nombreNegocio || null,
      })
    }
    // A un producto nuevo sin nombre o sin precio se le pide lo que falta antes de ofrecer guardarlo.
    if (p.tipo === 'crear' && !p.datos.nombre) return enviarTexto(de, `${cuerpo}\n\n✍️ ¿Cómo se llama el producto? ${v(ciudadId, 'Escríbelo', 'Escribilo')}, ej: *Conjunto de keten frizado*`)
    if (p.tipo === 'crear' && !p.datos.precio) return enviarTexto(de, `${cuerpo}\n\n💰 ¿Cuánto cuesta? ${v(ciudadId, 'Responde', 'Respondé')} solo con el precio, ej: *8000*`)
    const conFondo = p.tipo === 'crear' && p.datos.imagenUrl && !p.datos.fondoQuitado && process.env.GEMINI_API_KEY
    return enviarBotones(de, `${cuerpo}\n\n¿Lo guardo?`, [{ id: 'si', titulo: '✅ Sí' }, ...(conFondo ? [{ id: 'fondo', titulo: '🪄 Quitar fondo' }] : []), { id: 'no', titulo: '❌ No' }])
  }
  const resumenPendiente = (d: Nuevo) => `Producto nuevo en *${tienda!.nombreNegocio || 'tu tienda'}*:\n\n${resumenNuevo(d, ciudadId, etiquetaRubro(d.rubro))}`

  // 🪄 Quitar el fondo de la foto del producto pendiente.
  if (pendiente?.tipo === 'crear' && pendiente.datos.imagenUrl && pideFondo(texto)) {
    await enviarTexto(de, '🪄 Quitando el fondo, dame unos segundos…')
    try {
      const r = await fetch(pendiente.datos.imagenUrl)
      if (!r.ok) throw new Error(`no pude abrir la foto (${r.status})`)
      const foto = await subirAImgbb(await fondoBlanco(Buffer.from(await r.arrayBuffer())))
      const datos: Nuevo = { ...pendiente.datos, imagenUrl: foto.url, thumbUrl: foto.thumbUrl, fondoQuitado: true }
      await enviarImagen(de, foto.url, '✨ Así queda sin fondo')
      return pedirConfirmacion({ tipo: 'crear', datos }, `${resumenPendiente(datos)}\n\n(Si no te gusta cómo quedó, ${v(ciudadId, 'manda', 'mandá')} la foto de nuevo y ${v(ciudadId, 'elige', 'elegí')} ✅ sin quitar el fondo.)`)
    } catch (err: any) {
      await registrarEstadoBot({ ultimoErrorProceso: { at: new Date().toISOString(), de, texto: `Quitar fondo: ${err?.message || 'error'}` } })
      return pedirConfirmacion({ ...pendiente, datos: { ...pendiente.datos, fondoQuitado: true } }, `No pude quitar el fondo: ${err?.message || 'error'}. Queda con la foto original.\n\n${resumenPendiente(pendiente.datos)}`)
    }
  }

  // 📷 Foto → producto nuevo.
  if (m.type === 'image' && m.image?.id) {
    await enviarTexto(de, '📷 Recibí la foto, la estoy preparando…')
    const lecturaTexto: Promise<Partial<Nuevo>> = texto ? leerProductoNuevo(texto, ciudadId) : Promise.resolve({})
    let foto: { url: string; thumbUrl: string }
    let datosCaptura: Partial<Nuevo> = {}
    try {
      let { buf } = await bajarMedia(m.image.id)
      const leido = await lecturaTexto
      if (!leido.nombre || !leido.precio) {
        const captura = await conTiempo(
          leerCapturaCatalogo(`data:image/jpeg;base64,${(await achicarParaIA(buf)).toString('base64')}`),
          5000,
        ).catch(() => null)
        const enImagen = captura?.productos[0]
        if (enImagen) {
          datosCaptura = {
            nombre: enImagen.nombre,
            precio: enImagen.precio,
            precioOriginal: enImagen.precioAntes,
            descripcionCorta: enImagen.descripcion.slice(0, 300),
          }
          const c = enImagen.caja
          if ((enImagen.precio || enImagen.nombre) && c && c.ancho * c.alto < 0.85) buf = await recortarFoto(buf, c)
        }
      }
      foto = await subirAImgbb(buf, 6000)
    } catch (err: any) {
      await registrarEventoAgenteVendedor(m.id, { tipo: 'foto_producto', estado: 'error', error: true })
      await registrarActividadWhatsapp(m.id, { estado: 'error', error: String(err?.message || err).slice(0, 300) })
      await registrarEstadoBot({ ultimoErrorProceso: { at: new Date().toISOString(), de, texto: `Foto: ${err?.message || 'error'}` } })
      return enviarTexto(de, `No pude guardar la foto: ${err?.message || 'error'}. Probá de nuevo.`)
    }
    const leido = await lecturaTexto
    const ia = await conTiempo(analizarFotoProducto(foto.url, categorias, texto || datosCaptura.nombre || undefined), 7000).catch(() => null)
    const datos: Nuevo = {
      nombre: [leido.nombre, datosCaptura.nombre, ia?.nombre].find((n) => !nombreGenerico(n)) || '',
      precio: leido.precio ?? datosCaptura.precio ?? null,
      precioOriginal: leido.precioOriginal ?? datosCaptura.precioOriginal ?? null,
      stock: leido.stock ?? null,
      talles: leido.talles || [],
      colores: leido.colores?.length ? leido.colores : ia?.colores || [],
      descripcionCorta: leido.descripcionCorta || datosCaptura.descripcionCorta || ia?.descripcion || '',
      publico: ia?.publico || 'unisex',
      rubro: ia?.rubroId || '',
      imagenUrl: foto.url,
      thumbUrl: foto.thumbUrl,
      whatsappMensajeId: m.id,
    }
    const resumen = resumenPendiente(datos)
    // Sin precio (ej. un producto reenviado del catálogo: el precio no viene en la foto) lo pide primero.
    return pedirConfirmacion({ tipo: 'crear', datos }, resumen)
  }

  if (!texto) {
    await registrarEventoAgenteVendedor(m.id, { tipo: 'ayuda', estado: 'respondido', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
    return enviarTexto(de, ayuda(ciudadId, admin))
  }
  if (/^(hola|buenas|ayuda|help|menu|menú|\?)\b/i.test(texto)) {
    await registrarEventoAgenteVendedor(m.id, { tipo: 'ayuda', estado: 'respondido', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
    return enviarTexto(de, ayuda(ciudadId, admin))
  }

  const productos = await productosDe(tienda.id)
  if (/^(lista|mis productos|productos|ver productos)\b/i.test(texto)) {
    await registrarEventoAgenteVendedor(m.id, { tipo: 'lista', estado: 'respondido', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
    return enviarTexto(de, listaProductos(tienda, productos, ciudadId))
  }

  const ruta = orquestarSolicitud({
    texto,
    esAdmin: admin,
    tienePendiente: !!pendiente,
    pendienteTipo: pendiente?.tipo,
  })
  await registrarEventoAgenteVendedor(m.id, {
    tipo: ruta.agente === 'catalogo' ? 'crear_producto'
      : ruta.agente === 'inventario' ? 'modificar_producto'
      : ruta.agente === 'consultas' ? 'consulta'
      : ruta.agente === 'administracion' ? 'otro'
      : ruta.agente === 'marketing' ? 'otro'
      : ruta.agente === 'tienda' ? 'otro'
      : 'otro',
    estado: 'respondido',
    accion: `orquestador:${ruta.agente}:${ruta.motivo}`,
    tiendaId: tienda.id,
    tiendaNombre: tienda.nombreNegocio || null,
  })

  if (ruta.agente === 'administracion') {
    try {
      if (ruta.motivo === 'inventario_agentes') {
        return enviarTexto(de, describirAgentes())
      }
      const respuesta = await usuariosDePlataforma(texto)
      return enviarTexto(de, respuesta)
    } catch (err) {
      console.error('whatsapp: usuariosDePlataforma', err)
      await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'error', error: true })
      return enviarTexto(de, 'No pude consultar la cantidad de usuarios ahora. Probá de nuevo en un momento.')
    }
  }

  if (ruta.agente === 'marketing') {
    try {
      let tiendaMarketing = tienda
      let productosMarketing = productos

      if (admin) {
        const mencionada = await resolverTiendaMencionada(texto)
        const textoPideOtraTienda = /\b(tienda|negocio)\b/i.test(texto) &&
          !/\b(mi tienda|nuestra tienda|esta tienda|la tienda actual)\b/i.test(texto)
        if (textoPideOtraTienda) {
          if (!mencionada) {
            return enviarTexto(de, 'No encontré la tienda mencionada. Escribí su nombre exacto, por ejemplo: *Zapatos María*.')
          }
          tiendaMarketing = mencionada
          productosMarketing = await productosDe(mencionada.id)
          ciudadId = ciudadDe(mencionada)
        }
      }

      if (!productosMarketing.length) {
        return enviarTexto(de, `La tienda *${tiendaMarketing.nombreNegocio || tiendaMarketing.email || 'mencionada'}* todavía no tiene productos publicados para hacer una campaña.`)
      }

      const respuesta = await crearPublicidadYEstrategia(texto, tiendaMarketing, productosMarketing, ciudadId, admin)
      await registrarEventoAgenteVendedor(m.id, {
        tipo: 'otro',
        estado: 'respondido',
        accion: 'marketing:publicidad_estrategia',
        tiendaId: tienda.id,
        tiendaNombre: tienda.nombreNegocio || null,
      })
      return enviarTexto(de, respuesta)
    } catch (err) {
      console.error('whatsapp: crearPublicidadYEstrategia', err)
      await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'error', error: true })
      return enviarTexto(de, 'No pude armar la publicidad ahora. Probá de nuevo en un momento.')
    }
  }

  // Solo un número con un producto nuevo pendiente = su precio (sin gastar IA).
  if (pendiente?.tipo === 'crear' && /^\s*(bs\.?|ars|\$)?\s*\d[\d.,]*\s*(bs|ars|pesos|\$)?\s*$/i.test(texto)) {
    const precio = numero(texto.replace(/[^\d.,]/g, ''))
    if (precio) {
      const datos = { ...pendiente.datos, precio }
      return pedirConfirmacion({ tipo: 'crear', datos }, `Producto nuevo en *${tienda.nombreNegocio || 'tu tienda'}*:\n\n${resumenNuevo(datos, ciudadId, etiquetaRubro(datos.rubro))}`)
    }
  }
  // Preguntas sobre la tienda: se responden con sus números reales.
  const consultar = async () => {
    const datos = await datosDeTienda(tienda!, productos, ciudadId)
    const respuesta = await responderConsulta(texto, datos, ciudadId)
    await registrarEventoAgenteVendedor(m.id, { tipo: 'consulta', estado: respuesta ? 'respondido' : 'error', error: !respuesta, tiendaId: tienda!.id, tiendaNombre: tienda!.nombreNegocio || null })
    return enviarTexto(de, respuesta || 'Ahora no puedo armar la respuesta (la IA no responde). Probá en un rato.')
  }
  if (/^(resumen|reporte|informe|estad[ií]sticas|c[oó]mo (me )?(fue|va)|c[oó]mo vamos|ventas|mis ventas|pedidos|mis pedidos)\b/i.test(texto)) return consultar()
  if (ruta.agente === 'consultas') return consultar()
  const r = await interpretar(texto, productos, pendiente, ciudadId)
  if (r.accion === 'consulta') return consultar()
  if (r.accion === 'ayuda') {
    await registrarEventoAgenteVendedor(m.id, { tipo: 'ayuda', estado: 'respondido', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
    return enviarTexto(de, ayuda(ciudadId, admin))
  }
  if (r.accion === 'listar') {
    await registrarEventoAgenteVendedor(m.id, { tipo: 'lista', estado: 'respondido', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
    return enviarTexto(de, listaProductos(tienda, productos, ciudadId))
  }
  if (r.accion === 'corregir' && pendiente?.tipo === 'crear') {
    const datos = { ...pendiente.datos, ...Object.fromEntries(Object.entries(r.cambios).filter(([, x]) => x !== undefined)) } as Nuevo
    return pedirConfirmacion({ tipo: 'crear', datos, auditoriaId: pendiente.auditoriaId }, `Corregido:\n\n${resumenNuevo(datos, ciudadId, etiquetaRubro(datos.rubro))}`)
  }
  if (r.accion === 'modificar') {
    const p = productos.find((x) => x.id === r.productoId)!
    if (!Object.keys(r.cambios).length) {
      await registrarEventoAgenteVendedor(m.id, { tipo: 'modificar_producto', estado: 'respondido', accion: 'modificar_producto', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
      return enviarTexto(de, `¿Qué querés cambiar de *${p.nombre}*? Ej: _precio ${p.nombre.toLowerCase()} 14000_`)
    }
    return pedirConfirmacion({ tipo: 'modificar', productoId: p.id, nombre: p.nombre, cambios: r.cambios }, `✏️ *${p.nombre}*\n${resumenCambios(p, r.cambios, ciudadId)}`)
  }
  if (r.accion === 'crear') {
    const leido = r.datos
    const ia = leido.nombre ? await analizarFotoProducto('', categorias, leido.nombre).catch(() => null) : null
    const datos: Nuevo = {
      nombre: String(leido.nombre || '').trim().slice(0, 100),
      precio: leido.precio ?? null,
      precioOriginal: leido.precioOriginal ?? null,
      stock: leido.stock ?? null,
      talles: leido.talles || [],
      colores: leido.colores || [],
      descripcionCorta: String(leido.descripcionCorta || '').slice(0, 300),
      publico: ia?.publico || 'unisex',
      rubro: ia?.rubroId || '',
      imagenUrl: '',
      thumbUrl: '',
    }
    if (!datos.nombre) {
      await registrarEventoAgenteVendedor(m.id, { tipo: 'ayuda', estado: 'respondido', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
      return enviarTexto(de, ayuda(ciudadId, admin))
    }
    return pedirConfirmacion({ tipo: 'crear', datos }, `Producto nuevo (sin foto: ${v(ciudadId, 'mándala', 'mandala')} después y lo cargamos de nuevo con foto, o agregala en la web):\n\n${resumenNuevo(datos, ciudadId, etiquetaRubro(datos.rubro))}`)
  }
  await registrarEventoAgenteVendedor(m.id, { tipo: 'otro', estado: 'respondido', tiendaId: tienda.id, tiendaNombre: tienda.nombreNegocio || null })
  return enviarTexto(de, (r.accion === 'otro' && r.respuesta) || ayuda(ciudadId, admin))
}

function listaProductos(tienda: Tienda, productos: Producto[], ciudadId: string) {
  if (!productos.length) return 'Tu tienda todavía no tiene productos. Mandá una foto con su nombre y precio para cargar el primero.'
  const filas = productos.slice(0, 40).map((p) => `• ${p.nombre} — ${plata(p.precio, ciudadId)}${p.stock != null ? ` · stock ${p.stock}` : ''}${p.estado === 'oculto' ? ' · 🙈 oculto' : p.estado === 'pendiente' ? ' · ⏳ pendiente' : ''}`)
  return `📋 *${tienda.nombreNegocio || 'Tu tienda'}* (${productos.length}):\n${filas.join('\n')}${productos.length > 40 ? `\n…y ${productos.length - 40} más` : ''}`
}
