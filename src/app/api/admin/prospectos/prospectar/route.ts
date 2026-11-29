import { NextRequest, NextResponse } from 'next/server'
import { getDb } from '@/lib/firebaseAdmin'
import { esClaveAdmin } from '@/lib/adminAuth'
import { hoyBolivia, numeroWhatsapp, type Prospecto } from '@/lib/prospectos'
import { buscarCiudad } from '@/data/ciudades'

export const dynamic = 'force-dynamic'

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

async function detalleGoogle(placeId: string, apiKey: string): Promise<Partial<Lugar>> {
  const url = new URL('https://maps.googleapis.com/maps/api/place/details/json')
  url.searchParams.set('place_id', placeId)
  url.searchParams.set('fields', 'name,formatted_address,international_phone_number,formatted_phone_number,website,rating,user_ratings_total,photos,url,types')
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
    redes: [web.match(/facebook\.com/i) ? web : '', web.match(/instagram\.com/i) ? web : ''].filter(Boolean).join(', '),
    calificacion: Number.isFinite(Number(x.rating)) ? Number(x.rating) : null,
    resenas: Number.isFinite(Number(x.user_ratings_total)) ? Number(x.user_ratings_total) : null,
    fotos: Array.isArray(x.photos) ? x.photos.length : 0,
  }
}

async function buscarPerfilSocial(nombre: string, ciudadId: 'potosi' | 'la-paz', detalleActual: Partial<Lugar>): Promise<string> {
  const apiKey = process.env.GOOGLE_CUSTOM_SEARCH_API_KEY
  const cx = process.env.GOOGLE_CUSTOM_SEARCH_CX
  if (!apiKey || !cx) return detalleActual.redes || detalleActual.web || ''
  const ciudad = buscarCiudad(ciudadId).nombre
  const url = new URL('https://www.googleapis.com/customsearch/v1')
  url.searchParams.set('key', apiKey)
  url.searchParams.set('cx', cx)
  url.searchParams.set('q', `"${nombre}" "${ciudad}" (facebook OR instagram)`)
  url.searchParams.set('num', '5')
  try {
    const r = await fetch(url.toString(), { cache: 'no-store' })
    if (!r.ok) return detalleActual.redes || detalleActual.web || ''
    const d = await r.json()
    const perfiles = (d.items || [])
      .map((x: any) => String(x.link || ''))
      .filter((x: string) => /facebook\.com|instagram\.com/i.test(x))
      .slice(0, 3)
    return perfiles.join(', ') || detalleActual.redes || detalleActual.web || ''
  } catch {
    return detalleActual.redes || detalleActual.web || ''
  }
}

async function buscarGoogle(rubro: string, ciudadId: 'potosi' | 'la-paz', max: number): Promise<Lugar[]> {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY
  if (!apiKey) return []
  const ciudad = buscarCiudad(ciudadId).nombre
  const pais = ciudadId === 'la-paz' ? 'La Paz, Bolivia' : 'Potosí, Bolivia'
  const url = new URL('https://maps.googleapis.com/maps/api/place/textsearch/json')
  url.searchParams.set('query', `${rubro} ${pais}`)
  url.searchParams.set('region', 'bo')
  url.searchParams.set('key', apiKey)
  const r = await fetch(url.toString(), { cache: 'no-store' })
  if (!r.ok) throw new Error(`Google Places respondió ${r.status}`)
  const d = await r.json()
  if (d.status !== 'OK' && d.status !== 'ZERO_RESULTS') throw new Error(`Google Places: ${d.error_message || d.status}`)

  const base: Lugar[] = []
  for (const x of (d.results || []).slice(0, max)) {
    const placeId = String(x.place_id || '')
    if (!placeId) continue
    const detalle = await detalleGoogle(placeId, apiKey)
    const nombre = String(x.name || '').trim()
    const redes = await buscarPerfilSocial(nombre, ciudadId, detalle)
    base.push({
      placeId,
      nombre,
      direccion: String(x.formatted_address || '').replace(new RegExp(`,?\\s*${ciudad}`, 'gi'), '').slice(0, 200),
      lat: Number.isFinite(Number(x.geometry?.location?.lat)) ? Number(x.geometry.location.lat) : null,
      lng: Number.isFinite(Number(x.geometry?.location?.lng)) ? Number(x.geometry.location.lng) : null,
      telefono: '',
      web: '',
      calificacion: Number.isFinite(Number(x.rating)) ? Number(x.rating) : null,
      resenas: Number.isFinite(Number(x.user_ratings_total)) ? Number(x.user_ratings_total) : null,
      fotos: Array.isArray(x.photos) ? x.photos.length : 0,
      tipos: Array.isArray(x.types) ? x.types.map(String).slice(0, 8) : [],
      ...detalle,
      redes,
    })
  }
  return base
}

async function buscarOSM(rubro: string, ciudadId: 'potosi' | 'la-paz', max: number): Promise<Lugar[]> {
  const bbox = ciudadId === 'la-paz'
    ? '-16.6000,-68.2200,-16.4700,-68.0700'
    : '-19.6100,-65.7900,-19.5600,-65.7100'
  const query = `[out:json][timeout:20];(nwr["name"](around:8000,${ciudadId === 'la-paz' ? '-16.5000,-68.1500' : '-19.5836,-65.7531'})["shop"~"${rubro}",i];nwr["name"](around:8000,${ciudadId === 'la-paz' ? '-16.5000,-68.1500' : '-19.5836,-65.7531'})["amenity"~"${rubro}",i];);out tags center ${max};`
  const r = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'ClasiClick/1.0 (prospeccion B2B)' },
    body: `data=${encodeURIComponent(query)}`,
    cache: 'no-store',
  })
  if (!r.ok) return []
  const d = await r.json()
  return (d.elements || []).slice(0, max).map((el: any) => {
    const t = el.tags || {}
    const lat = el.lat ?? el.center?.lat
    const lng = el.lon ?? el.center?.lng
    const web = String(t.website || t['contact:website'] || '')
    return {
      placeId: `osm/${el.type}/${el.id}`,
      nombre: String(t.name || '').trim(),
      direccion: [t['addr:street'], t['addr:housenumber'], t['addr:suburb']].filter(Boolean).join(' ').slice(0, 200),
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      telefono: String(t['contact:mobile'] || t.phone || t['contact:phone'] || ''),
      web,
      redes: [t['contact:facebook'], t['contact:instagram']].filter(Boolean).join(', '),
      calificacion: null,
      resenas: null,
      fotos: 0,
      tipos: [t.shop, t.amenity].filter(Boolean).map(String),
    }
  }).filter((x: Lugar) => x.nombre)
}

async function calificarYRedactar(lugares: Lugar[], rubro: string, ciudadId: 'potosi' | 'la-paz') {
  if (!process.env.GROQ_API_KEY || !lugares.length) {
    return lugares.map((l) => ({
      ...l,
      puntaje: 5,
      razon: 'Prospecto encontrado; falta verificar el potencial comercial.',
      mensaje: `Hola, ¿hablo con ${l.nombre}? Soy de Clasi Click. Podemos ayudarte a vender sus productos por catálogo, WhatsApp y pago QR. ¿Te interesa ver cómo quedaría su tienda en 5 minutos?`,
    }))
  }
  const prompt = lugares.map((l, i) =>
    `${i + 1}. ${l.nombre} | ${l.direccion} | teléfono: ${l.telefono || 'sin dato'} | web: ${l.web || 'sin web'} | redes: ${l.redes || 'sin dato'} | valoración: ${l.calificacion ?? 'sin dato'} | reseñas: ${l.resenas ?? 'sin dato'}`
  ).join('\n')
  const ciudad = buscarCiudad(ciudadId).nombre
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-20b',
      max_completion_tokens: 5000,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: 'Sos agente comercial de Clasi Click, marketplace boliviano. Calificá cada negocio de 0 a 10 para tener una tienda digital. Usá pocas reseñas, ausencia de web, movimiento y falta de canal de pedidos como señales. Redactá un primer WhatsApp breve, boliviano, concreto y sin plantilla obvia. No inventes datos. Respondé SOLO JSON: {"leads":[{"indice":1,"puntaje":8,"razon":"máximo 20 palabras","mensaje":"texto"}]}',
        },
        { role: 'user', content: `Ciudad: ${ciudad}. Rubro buscado: ${rubro}.\nNEGOCIOS:\n${prompt}` },
      ],
    }),
  })
  if (!r.ok) throw new Error(`Groq respondió ${r.status}`)
  const d = await r.json()
  const parsed = JSON.parse(String(d.choices?.[0]?.message?.content || '{}').replace(/```json|```/g, '').trim())
  const leads = Array.isArray(parsed.leads) ? parsed.leads : []
  return lugares.map((l, i) => {
    const ia = leads.find((x: any) => Number(x.indice) === i + 1)
    const puntaje = Math.min(10, Math.max(0, Number(ia?.puntaje) || 5))
    return {
      ...l,
      puntaje,
      razon: String(ia?.razon || 'Prospecto encontrado; falta verificar el potencial comercial.').slice(0, 300),
      mensaje: String(ia?.mensaje || `Hola, ¿hablo con ${l.nombre}? Soy de Clasi Click. ¿Te interesa ver cómo vender tus productos por catálogo y pago QR?`).slice(0, 900),
    }
  })
}

export async function POST(req: NextRequest) {
  const pw = req.headers.get('x-admin-password')
  if (!(await esClaveAdmin(pw))) return NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })
  const b = await req.json().catch(() => ({}))
  const rubro = String(b.rubro || '').trim().slice(0, 80)
  const ciudadId = b.ciudad === 'la-paz' ? 'la-paz' : 'potosi'
  const max = Math.min(20, Math.max(1, Number(b.max) || 12))
  if (!rubro) return NextResponse.json({ error: 'Indicá el rubro a buscar.' }, { status: 400 })

  try {
    let lugares = await buscarGoogle(rubro, ciudadId, max)
    const fuente = lugares.length ? 'google' : 'osm'
    if (!lugares.length) lugares = await buscarOSM(rubro, ciudadId, max)
    if (!lugares.length) return NextResponse.json({ error: 'No encontré negocios con ese rubro. Probá con otro término.' }, { status: 404 })

    const db = getDb()
    const existentes = (await db.collection('prospectos').get()).docs.map((d) => ({ id: d.id, ...(d.data() as any) }))
    const norm = (v: string) => v.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
    const leads = await calificarYRedactar(lugares, rubro, ciudadId)
    const ahora = new Date().toISOString()
    const creados: Prospecto[] = []
    const repetidos: string[] = []
    const batch = db.batch()

    for (const l of leads as any[]) {
      const whatsapp = numeroWhatsapp(l.telefono)
      const nombreKey = `${ciudadId}:${norm(l.nombre)}`
      const ya = existentes.some((p: any) =>
        (nombreKey === `${p.ciudad || 'potosi'}:${norm(p.nombre)}`) ||
        (whatsapp && numeroWhatsapp(p.whatsapp) === whatsapp)
      )
      if (ya) { repetidos.push(l.nombre); continue }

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
        osmId: l.placeId.startsWith('osm/') ? l.placeId : undefined,
        beneficio: false,
        estrategia: {
          resumen: l.razon,
          mensajeInicial: l.mensaje,
          seguimiento1: `Hola de nuevo, ¿llegó a ver mi mensaje? Te puedo mostrar en 5 minutos cómo vendería ${l.nombre} por Clasi Click.`,
          seguimiento2: `Último seguimiento: si querés, te armo una tienda piloto con tus fotos y precios. ¿Te sirve hoy o esta semana?`,
          argumentos: ['Catálogo digital con productos y precios.', 'Cobro con QR y coordinación de envío.', 'Presencia en búsquedas y campañas locales.', 'Carga inicial asistida por el equipo.'],
          objeciones: [{ objecion: 'Ya vendo por WhatsApp', respuesta: 'Esto suma un catálogo y carrito sin reemplazar cómo atendés hoy.' }],
          pasos: ['Enviar el primer mensaje.', 'Hacer seguimiento a los 3 días.', 'Si responde, acordar una demostración.', 'Cerrar a los 7 días.'],
        },
        puntajeProspeccion: l.puntaje,
        razonProspeccion: l.razon,
        reseñas: l.resenas,
        calificacionGoogle: l.calificacion,
        web: l.web,
        fotosGoogle: l.fotos,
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
    return NextResponse.json({
      ok: true,
      fuente,
      creados: creados.map(({ id, nombre, rubro: r, puntajeProspeccion, razonProspeccion, direccion, whatsapp }) =>
        ({ id, nombre, rubro: r, puntaje: puntajeProspeccion, razon: razonProspeccion, direccion, whatsapp })
      ),
      repetidos,
      encontrados: leads.length,
    })
  } catch (err: any) {
    console.error('POST /api/admin/prospectos/prospectar', err)
    return NextResponse.json({ error: err?.message || 'El Agente Comercial no pudo buscar prospectos.' }, { status: 502 })
  }
}
