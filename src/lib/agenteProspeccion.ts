import { getDb } from '@/lib/firebaseAdmin'
import { buscarCiudad } from '@/data/ciudades'
import { hoyBolivia, numeroWhatsapp, type Prospecto } from '@/lib/prospectos'
import { fetchIA } from '@/lib/medidorIA'

// Celular boliviano (591 + 6/7 + 7 dígitos): tiene WhatsApp. Un fijo (2xxxxxxx…) no.
export const esCelular = (telefono: string) => /^591[67]\d{7}$/.test(numeroWhatsapp(telefono))

// Para ordenar: primero los que tienen celular, después cualquier teléfono, y redes o web suman.
const prioridad = (l: { telefono: string; redes?: string; web?: string }) =>
  (esCelular(l.telefono) ? 4 : l.telefono ? 2 : 0) + (l.redes ? 1 : 0) + (l.web ? 0.5 : 0)

type Lugar = {
  placeId: string
  nombre: string
  direccion: string
  lat: number | null
  lng: number | null
  telefono: string
  web: string
  redes: string
  calificacion: number | null
  resenas: number | null
  fotos: number
  tipos: string[]
}

type LeadCalificado = Lugar & {
  puntaje: number
  razon: string
  mensaje: string
}

type TagsOSM = { shop?: string[]; amenity?: string[]; healthcare?: string[]; tourism?: string[]; leisure?: string[]; craft?: string[] }

// Rubro (como lo escribe la persona) → categorías de OpenStreetMap. Se busca
// por la raíz de la palabra ("ropa de bebé", "zapaterías" → ropa, zapat…).
const rubrosOSM: Array<{ raices: string[]; tags: TagsOSM }> = [
  { raices: ['restaurant', 'comida', 'pollo', 'pizz', 'hamburgues', 'pension', 'salten'], tags: { amenity: ['restaurant', 'fast_food', 'food_court'] } },
  { raices: ['cafe', 'cafeter'], tags: { amenity: ['cafe'] } },
  { raices: ['heladeri', 'helado'], tags: { amenity: ['ice_cream'], shop: ['ice_cream'] } },
  { raices: ['bares', 'pub', 'discotec', 'boliche', 'karaoke'], tags: { amenity: ['bar', 'pub', 'nightclub'] } },
  { raices: ['panader', 'pasteler', 'reposter', 'torta'], tags: { shop: ['bakery', 'pastry', 'confectionery'] } },
  { raices: ['supermerc', 'almacen', 'minimarket', 'abarrot', 'tiendadebarrio'], tags: { shop: ['supermarket', 'convenience', 'general'] } },
  { raices: ['carnicer'], tags: { shop: ['butcher'] } },
  { raices: ['licorer', 'bebida'], tags: { shop: ['alcohol', 'beverages'] } },
  { raices: ['ferreter', 'construcc', 'pintur'], tags: { shop: ['hardware', 'doityourself', 'paint'] } },
  { raices: ['clinic', 'medic', 'doctor', 'consultori'], tags: { amenity: ['clinic', 'doctors'], healthcare: ['clinic', 'doctor'] } },
  { raices: ['dentist', 'odontolog'], tags: { amenity: ['dentist'], healthcare: ['dentist'] } },
  { raices: ['farmac', 'botica'], tags: { shop: ['chemist'], amenity: ['pharmacy'] } },
  { raices: ['optic', 'lente'], tags: { shop: ['optician'] } },
  { raices: ['veterinar', 'mascot'], tags: { amenity: ['veterinary'], shop: ['pet'] } },
  { raices: ['ropa', 'boutique', 'moda', 'vestir', 'polera', 'remera', 'jean', 'bebe', 'nino', 'infantil'], tags: { shop: ['clothes', 'fashion', 'boutique', 'baby_goods'] } },
  { raices: ['zapat', 'calzad', 'zapatill'], tags: { shop: ['shoes'] } },
  { raices: ['joyer', 'bijou', 'accesori'], tags: { shop: ['jewelry', 'fashion_accessories'] } },
  { raices: ['cosmet', 'perfum', 'maquill', 'belleza'], tags: { shop: ['cosmetics', 'perfumery', 'beauty'] } },
  { raices: ['peluquer', 'barber', 'salondebelleza', 'estetic', 'manicur'], tags: { shop: ['hairdresser', 'beauty'] } },
  { raices: ['celular', 'telefon', 'movil'], tags: { shop: ['mobile_phone'] } },
  { raices: ['electron', 'tecnolog', 'computad', 'informat', 'electrodomest'], tags: { shop: ['electronics', 'computer', 'appliance'] } },
  { raices: ['mueble', 'colchon', 'decorac'], tags: { shop: ['furniture', 'bed', 'interior_decoration'] } },
  { raices: ['librer', 'papeler', 'fotocop', 'imprent'], tags: { shop: ['books', 'stationery', 'copyshop'] } },
  { raices: ['juguet', 'regal', 'bazar', 'variedad'], tags: { shop: ['toys', 'gift', 'variety_store'] } },
  { raices: ['deport', 'bicicl', 'gimnas'], tags: { shop: ['sports', 'bicycle'], leisure: ['fitness_centre'] } },
  { raices: ['floreri', 'flores'], tags: { shop: ['florist'] } },
  { raices: ['repuesto', 'autopart', 'lubricent', 'llanter'], tags: { shop: ['car_parts', 'tyres'] } },
  { raices: ['taller', 'mecanic', 'automot'], tags: { shop: ['car_repair'] } },
  { raices: ['lavander', 'tintorer'], tags: { shop: ['laundry', 'dry_cleaning'] } },
  { raices: ['hotel', 'hostal', 'alojamient', 'hosped'], tags: { tourism: ['hotel', 'guest_house', 'hostel'] } },
  { raices: ['artesan', 'textil', 'tejid', 'costur', 'sastre'], tags: { shop: ['craft', 'fabric', 'tailor'], craft: ['tailor', 'dressmaker'] } },
]

function tagsParaRubro(rubro: string): TagsOSM | null {
  const r = norm(rubro)
  const tags: TagsOSM = {}
  for (const g of rubrosOSM) {
    if (!g.raices.some((raiz) => r.includes(raiz))) continue
    for (const [k, vs] of Object.entries(g.tags) as [keyof TagsOSM, string[]][]) tags[k] = Array.from(new Set([...(tags[k] || []), ...vs]))
  }
  return Object.keys(tags).length ? tags : null
}

const norm = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '')

async function detalleGoogle(placeId: string, apiKey: string): Promise<Partial<Lugar>> {
  const url = new URL('https://maps.googleapis.com/maps/api/place/details/json')
  url.searchParams.set('place_id', placeId)
  url.searchParams.set('fields', 'name,formatted_address,international_phone_number,formatted_phone_number,website,rating,user_ratings_total,photos,types')
  url.searchParams.set('key', apiKey)
  const r = await fetch(url.toString(), { cache: 'no-store' })
  if (!r.ok) return {}
  const d = await r.json()
  if (d.status !== 'OK') return {}
  const x = d.result || {}
  const web = String(x.website || '')
  return {
    telefono: String(x.international_phone_number || x.formatted_phone_number || ''),
    web,
    redes: /facebook\.com|instagram\.com/i.test(web) ? web : '',
    calificacion: Number.isFinite(Number(x.rating)) ? Number(x.rating) : null,
    resenas: Number.isFinite(Number(x.user_ratings_total)) ? Number(x.user_ratings_total) : null,
    fotos: Array.isArray(x.photos) ? x.photos.length : 0,
  }
}

async function buscarPerfilSocial(nombre: string, ciudadId: string, actual: Partial<Lugar>): Promise<string> {
  const key = process.env.GOOGLE_CUSTOM_SEARCH_API_KEY
  const cx = process.env.GOOGLE_CUSTOM_SEARCH_CX
  if (!key || !cx) return actual.redes || ''
  const url = new URL('https://www.googleapis.com/customsearch/v1')
  url.searchParams.set('key', key)
  url.searchParams.set('cx', cx)
  url.searchParams.set('q', `"${nombre}" "${buscarCiudad(ciudadId).nombre}" (facebook OR instagram)`)
  url.searchParams.set('num', '5')
  try {
    const r = await fetch(url.toString(), { cache: 'no-store' })
    if (!r.ok) return actual.redes || ''
    const d = await r.json()
    return (d.items || [])
      .map((x: any) => String(x.link || ''))
      .filter((link: string) => /facebook\.com|instagram\.com/i.test(link))
      .slice(0, 3)
      .join(', ') || actual.redes || ''
  } catch {
    return actual.redes || ''
  }
}

async function buscarGoogle(rubro: string, ciudadId: string, max: number): Promise<Lugar[]> {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY
  if (!apiKey) return []
  const ciudad = buscarCiudad(ciudadId).nombre
  const url = new URL('https://maps.googleapis.com/maps/api/place/textsearch/json')
  const pais = buscarCiudad(ciudadId).pais
  url.searchParams.set('query', `${rubro} ${ciudad}, ${pais === 'AR' ? 'Argentina' : 'Bolivia'}`)
  url.searchParams.set('region', pais.toLowerCase())
  url.searchParams.set('key', apiKey)
  const r = await fetch(url.toString(), { cache: 'no-store' })
  if (!r.ok) throw new Error(`Google Places respondió ${r.status}`)
  const d = await r.json()
  if (d.status === 'ZERO_RESULTS') return []
  if (d.status !== 'OK') throw new Error(`Google Places: ${d.error_message || d.status}`)
  const results: Lugar[] = []
  for (const x of (d.results || []).slice(0, max)) {
    const placeId = String(x.place_id || '')
    if (!placeId) continue
    const detalle = await detalleGoogle(placeId, apiKey)
    const nombre = String(x.name || '').trim()
    const redes = await buscarPerfilSocial(nombre, ciudadId, detalle)
    results.push({
      placeId,
      nombre,
      direccion: String(x.formatted_address || '').slice(0, 200),
      lat: Number.isFinite(Number(x.geometry?.location?.lat)) ? Number(x.geometry.location.lat) : null,
      lng: Number.isFinite(Number(x.geometry?.location?.lng)) ? Number(x.geometry.location.lng) : null,
      tipos: Array.isArray(x.types) ? x.types.map(String).slice(0, 8) : [],
      ...detalle,
      telefono: detalle.telefono || '',
      web: detalle.web || '',
      calificacion: detalle.calificacion ?? (Number.isFinite(Number(x.rating)) ? Number(x.rating) : null),
      resenas: detalle.resenas ?? (Number.isFinite(Number(x.user_ratings_total)) ? Number(x.user_ratings_total) : null),
      fotos: detalle.fotos ?? (Array.isArray(x.photos) ? x.photos.length : 0),
      redes,
    })
  }
  return results
}

// Consulta liviana: un rectángulo de ~8 km alrededor del centro (mucho más
// rápido que "around") y una sola condición por clave con los valores juntos.
function queryOverpass(tags: TagsOSM | null, palabra: string, lat: string, lng: string) {
  const la = Number(lat), ln = Number(lng), d = 0.075
  const caja = `${(la - d).toFixed(4)},${(ln - d).toFixed(4)},${(la + d).toFixed(4)},${(ln + d).toFixed(4)}`
  const limpia = palabra.replace(/[^a-zA-Z0-9áéíóúñÁÉÍÓÚÑ ]/g, '')
  // Sin categoría conocida: negocios cuyo NOMBRE tiene la palabra (ej. "trufas").
  const clauses = tags
    ? Object.entries(tags).filter(([, v]) => v?.length).map(([key, values]) => `nwr["name"]["${key}"~"^(${values!.join('|')})$"];`)
    : [`nwr["name"~"${limpia}",i]["shop"];`, `nwr["name"~"${limpia}",i]["amenity"];`]
  return `[out:json][timeout:25][bbox:${caja}];(${clauses.join('')});out tags center 250;`
}

// Overpass a veces contesta 200 con una página de error (XHTML) en vez de
// JSON: ej. "runtime error: Query timed out" o "rate_limited". Se saca el motivo.
function errorOverpass(texto: string) {
  const m = texto.match(/<strong[^>]*>\s*Error\s*<\/strong>\s*:?\s*([^<]+)/i) || texto.match(/<remark>\s*([^<]+)/i)
  return (m?.[1] || texto.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 160)
}

async function buscarOSM(rubro: string, ciudadId: string, max: number): Promise<Lugar[]> {
  const tags = tagsParaRubro(rubro)
  // La palabra más larga del rubro para buscar por nombre si no hay categoría.
  const palabra = rubro.split(/\s+/).sort((x, y) => y.length - x.length)[0] || rubro
  if (!tags && palabra.length < 4) throw new Error(`No sé qué tipo de negocio es “${rubro}”. Probá con otra palabra, ej. ropa, zapatos, celulares, restaurantes.`)
  // El centro de la ciudad (de la lista de ciudades: sirve para cualquiera que se agregue).
  const { lat: la, lng: ln } = buscarCiudad(ciudadId).centro
  const [lat, lng] = [String(la), String(ln)]
  const q = queryOverpass(tags, palabra, lat, lng)
  const servers = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']
  let lastError = ''
  const inicio = Date.now()
  for (const server of servers) {
    // El bot tiene 60 s para contestar: no se empieza otro servidor sin tiempo.
    const queda = 40_000 - (Date.now() - inicio)
    if (queda < 8_000) break
    try {
      const r = await fetch(server, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ClasiClick/1.0 (prospeccion B2B)' },
        body: `data=${encodeURIComponent(q)}`,
        signal: AbortSignal.timeout(Math.min(20_000, queda)),
        cache: 'no-store',
      })
      const texto = await r.text()
      if (!r.ok || !texto.trimStart().startsWith('{')) {
        lastError = `el mapa respondió ${r.status}${texto ? `: ${errorOverpass(texto)}` : ''}`
        continue // probar el siguiente servidor
      }
      const d = JSON.parse(texto)
      if (!d.elements?.length && /runtime error|timed out|out of memory/i.test(String(d.remark || ''))) {
        lastError = `el mapa no terminó la búsqueda: ${String(d.remark).slice(0, 160)}`
        continue
      }
      return (d.elements || []).map((el: any): Lugar | null => {
        const t = el.tags || {}
        const web = String(t.website || t['contact:website'] || '')
        return {
          placeId: `osm/${el.type}/${el.id}`,
          nombre: String(t.name || '').trim(),
          direccion: [t['addr:street'], t['addr:housenumber'], t['addr:suburb']].filter(Boolean).join(' ').slice(0, 200),
          lat: Number.isFinite(Number(el.lat ?? el.center?.lat)) ? Number(el.lat ?? el.center.lat) : null,
          lng: Number.isFinite(Number(el.lon ?? el.center?.lon)) ? Number(el.lon ?? el.center.lon) : null,
          telefono: String(t['contact:whatsapp'] || t['contact:mobile'] || t.mobile || t.phone || t['contact:phone'] || ''),
          web,
          redes: [t['contact:facebook'], t['contact:instagram']].filter(Boolean).join(', '),
          calificacion: null,
          resenas: null,
          fotos: 0,
          tipos: [t.shop, t.amenity, t.healthcare, t.tourism, t.leisure, t.craft].filter(Boolean).map(String),
        }
      }).filter((l: Lugar | null): l is Lugar => !!l?.nombre)
        .sort((a: Lugar, b: Lugar) => prioridad(b) - prioridad(a))
        .slice(0, max)
    } catch (err) {
      lastError = String((err as Error)?.message || err)
    }
  }
  throw new Error(`El buscador de mapas (OpenStreetMap) está saturado o no respondió (${lastError || 'sin respuesta'}). Probá de nuevo en unos minutos.`)
}

async function calificarYRedactar(lugares: Lugar[], rubro: string, ciudadId: string): Promise<LeadCalificado[]> {
  if (!process.env.GROQ_API_KEY) {
    return lugares.map((l) => ({
      ...l,
      puntaje: 5,
      razon: 'Negocio encontrado en el mapa; falta revisar su presencia digital.',
      mensaje: `Hola, ¿cómo estás? Vi a ${l.nombre} en ${buscarCiudad(ciudadId).nombre}. En Clasi Click ayudamos a negocios de ${rubro} a mostrar sus productos y recibir pedidos. ¿Te gustaría conocer cómo funciona?`,
    }))
  }
  const lista = lugares.map((l, i) =>
    `${i + 1}. ${l.nombre} | ${l.direccion} | teléfono: ${l.telefono || 'sin dato'} | web: ${l.web || 'sin web'} | redes: ${l.redes || 'sin dato'} | valoración: ${l.calificacion ?? 'sin dato'} | reseñas: ${l.resenas ?? 'sin dato'}`
  ).join('\n')
  const r = await fetchIA('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-20b',
      max_completion_tokens: 5000,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: 'Calificá negocios de 0 a 10 como prospectos comerciales para Clasi Click. Usa datos presentes, nada inventado. Escribe primer WhatsApp boliviano, personalizado, corto y respetuoso. JSON exacto: {"leads":[{"indice":1,"puntaje":8,"razon":"máximo 20 palabras","mensaje":"texto"}]}.' },
        { role: 'user', content: `Ciudad: ${buscarCiudad(ciudadId).nombre}. Rubro: ${rubro}.\n${lista}` },
      ],
    }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!r.ok) throw new Error(`El calificador IA respondió ${r.status}`)
  const d = await r.json()
  const parsed = JSON.parse(String(d.choices?.[0]?.message?.content || '{}').replace(/```json|```/g, '').trim())
  const calificadores = Array.isArray(parsed.leads) ? parsed.leads : []
  return lugares.map((l, i) => {
    const c = calificadores.find((x: any) => Number(x.indice) === i + 1)
    return {
      ...l,
      puntaje: Math.min(10, Math.max(0, Number(c?.puntaje) || 5)),
      razon: String(c?.razon || 'Falta revisar el potencial comercial.').slice(0, 300),
      mensaje: String(c?.mensaje || `Hola, ¿cómo estás? Vi a ${l.nombre} en ${buscarCiudad(ciudadId).nombre}. ¿Te gustaría conocer Clasi Click?`).slice(0, 900),
    }
  })
}

export async function prospectarNegocios(rubro: string, ciudadId: string, max = 12) {
  const limite = Math.min(20, Math.max(1, Math.floor(max)))
  let lugares: Lugar[] = []
  let fuente: 'google' | 'osm' = 'osm'
  try {
    lugares = await buscarGoogle(rubro, ciudadId, limite)
    if (lugares.length) fuente = 'google'
  } catch (err) {
    console.error('Agente Comercial: Google Places', err)
  }
  if (!lugares.length) lugares = await buscarOSM(rubro, ciudadId, limite)
  if (!lugares.length) return { fuente, encontrados: 0, creados: [], repetidos: [] as string[], yaEnClasiClick: [] as string[] }

  const db = getDb()
  // Los que ya venden en Clasi Click no son prospectos (mismo nombre o mismo WhatsApp).
  const tiendas = (await db.collection('vendedores').get()).docs.map((d) => d.data() as any)
  const nombresTiendas = new Set(tiendas.map((t) => norm(String(t.nombreNegocio || ''))).filter((n) => n.length >= 4))
  const whatsTiendas = new Set(tiendas.map((t) => numeroWhatsapp(String(t.whatsapp || ''))).filter(Boolean))
  const yaEnClasiClick: string[] = []
  lugares = lugares.filter((l) => {
    const esta = nombresTiendas.has(norm(l.nombre)) || (!!numeroWhatsapp(l.telefono) && whatsTiendas.has(numeroWhatsapp(l.telefono)))
    if (esta) yaEnClasiClick.push(l.nombre)
    return !esta
  })
  if (!lugares.length) return { fuente, encontrados: yaEnClasiClick.length, creados: [], repetidos: [] as string[], yaEnClasiClick }

  // Primero los que tienen celular (se les puede escribir por WhatsApp).
  const calificados = (await calificarYRedactar(lugares, rubro, ciudadId)).sort((a, b) => prioridad(b) - prioridad(a) || b.puntaje - a.puntaje)
  const existentes = (await db.collection('prospectos').get()).docs.map((d) => d.data() as any)
  const nombreNormalizado = (v: string) => norm(v)
  const claves = new Set(existentes.flatMap((p) => [
    `${p.ciudad || 'potosi'}:${nombreNormalizado(String(p.nombre || ''))}`,
    p.whatsapp ? `w:${numeroWhatsapp(p.whatsapp)}` : '',
  ].filter(Boolean)))
  const ahora = new Date().toISOString()
  const creados: Prospecto[] = []
  const repetidos: string[] = []
  const batch = db.batch()

  for (const l of calificados) {
    const whatsapp = numeroWhatsapp(l.telefono)
    const key = `${ciudadId}:${nombreNormalizado(l.nombre)}`
    const phoneKey = whatsapp ? `w:${whatsapp}` : ''
    if (claves.has(key) || (phoneKey && claves.has(phoneKey))) {
      repetidos.push(l.nombre)
      continue
    }
    claves.add(key)
    if (phoneKey) claves.add(phoneKey)
    const ref = db.collection('prospectos').doc()
    const doc: Prospecto = {
      id: ref.id,
      nombre: l.nombre,
      rubro,
      ciudad: ciudadId,
      whatsapp,
      direccion: l.direccion,
      lat: l.lat,
      lng: l.lng,
      estado: 'nuevo',
      notas: `Agente Comercial · Fuente: ${fuente === 'google' ? 'Google Places' : 'OpenStreetMap'}\n${l.razon}`,
      contacto: '',
      redes: l.redes || l.web || '',
      origen: 'mapa',
      ...(l.placeId.startsWith('osm/') ? { osmId: l.placeId } : {}),
      beneficio: false,
      estrategia: {
        resumen: l.razon,
        mensajeInicial: l.mensaje,
        seguimiento1: `Hola de nuevo, ¿pudiste ver mi mensaje? Si te parece, te muestro en 5 minutos cómo quedaría ${l.nombre} en Clasi Click.`,
        seguimiento2: `Último seguimiento: ¿te gustaría que te ayude a armar un catálogo digital para ${l.nombre}?`,
        argumentos: ['Catálogo digital con productos y precios.', 'Cobro con QR y coordinación de envío.', 'Presencia en búsquedas y campañas locales.', 'Acompañamiento para cargar los primeros productos.'],
        objeciones: [{ objecion: 'Ya vendo por WhatsApp', respuesta: 'Clasi Click complementa WhatsApp con un catálogo y pedidos organizados.' }],
        pasos: ['Enviar el primer mensaje.', 'Hacer seguimiento a los 3 días.', 'Si responde, coordinar una demostración.', 'Hacer el último seguimiento a los 7 días.'],
      },
      puntajeProspeccion: l.puntaje,
      razonProspeccion: l.razon,
      reseñas: l.resenas,
      calificacionGoogle: l.calificacion,
      web: l.web,
      fotosGoogle: l.fotos,
      tieneCelular: esCelular(l.telefono),
      pasoSeguimiento: 0,
      proximoSeguimiento: hoyBolivia(),
      historial: [{ fecha: ahora, accion: 'Encontrado y calificado por el Agente Comercial' }],
      createdAt: ahora,
      updatedAt: ahora,
    }
    batch.set(ref, doc)
    creados.push(doc)
  }

  if (creados.length) await batch.commit()
  return { fuente, encontrados: calificados.length + yaEnClasiClick.length, creados, repetidos, yaEnClasiClick }
}
