import { FieldPath } from 'firebase-admin/firestore'
import { getDb } from '@/lib/firebaseAdmin'
import { diaBolivia } from '@/lib/fechaBolivia'
import { buscarCiudad, ciudadDe } from '@/data/ciudades'
import { formatoMoneda, paisDeCiudad } from '@/lib/mercado'
import { SITE_URL } from '@/lib/sitio'
import { fetchIA } from '@/lib/medidorIA'

// Agente de Marketing → tarea "Publicidad viral": mira las estadísticas de
// los últimos días (vistas, carrito, contactos por WhatsApp y ventas de cada
// producto), elige los que más prometen y la IA escribe publicidad lista para
// copiar en Facebook, Instagram, TikTok y estados de WhatsApp.

export type ProductoRanking = {
  id: string
  nombre: string
  precio: string
  ciudad: string
  tienda: string
  imagenUrl: string
  link: string
  vistas: number
  carrito: number
  contactos: number
  vendidas: number
  puntaje: number
}

export type Publicidad = {
  productoId: string
  producto: string
  porQue: string
  red: string
  gancho: string
  texto: string
  hashtags: string[]
  horario: string
  ideaVisual: string
  link: string
  imagenUrl: string
}

const restar = (fecha: string, dias: number) => {
  const d = new Date(`${fecha}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - dias)
  return d.toISOString().slice(0, 10)
}

// Los productos con más interés de los últimos `dias` (de todas las tiendas).
export async function rankingViral(dias = 7, cuantos = 5): Promise<{ ranking: ProductoRanking[]; desde: string; tiendas: number }> {
  const db = getDb()
  const desde = restar(diaBolivia(), dias - 1)
  const tiendas = (await db.collection('vendedores').get()).docs.map((d) => d.id)
  const suma = new Map<string, { vistas: number; carrito: number; contactos: number; vendidas: number }>()
  const sumar = (id: string, campo: 'vistas' | 'carrito' | 'contactos' | 'vendidas', n: number) => {
    const x = suma.get(id) || { vistas: 0, carrito: 0, contactos: 0, vendidas: 0 }
    x[campo] += n
    suma.set(id, x)
  }
  // Estadísticas por tienda: solo los días del período (id del documento = fecha).
  await Promise.all(
    tiendas.map(async (uid) => {
      const snap = await db.collection('estadisticasUsuarios').doc(uid).collection('dias').where(FieldPath.documentId(), '>=', desde).get().catch(() => null)
      for (const d of snap?.docs || []) {
        for (const [clave, x] of Object.entries(((d.data() as any)?.items || {}) as Record<string, any>)) {
          if (!clave.startsWith('p_')) continue
          const id = clave.slice(2)
          sumar(id, 'vistas', Number(x?.vistas || 0))
          sumar(id, 'carrito', Number(x?.carrito || 0))
          sumar(id, 'contactos', Number(x?.contactos || 0))
        }
      }
    })
  )
  // Ventas del período.
  const pedidos = await db.collection('pedidos').where('createdAt', '>=', desde).get().catch(() => null)
  for (const p of pedidos?.docs || []) {
    const x = p.data() as any
    if (x.esPrueba || ['cancelado', 'rechazado'].includes(x.estado)) continue
    for (const it of Array.isArray(x.items) ? x.items : []) if (it?.id) sumar(String(it.id), 'vendidas', Number(it.cantidad) || 1)
  }
  // Puntaje: una venta o un carrito valen mucho más que una vista.
  const puntaje = (x: { vistas: number; carrito: number; contactos: number; vendidas: number }) => x.vistas + x.carrito * 4 + x.contactos * 4 + x.vendidas * 8
  const mejores = Array.from(suma.entries()).sort((a, b) => puntaje(b[1]) - puntaje(a[1])).slice(0, cuantos * 2)
  if (!mejores.length) return { ranking: [], desde, tiendas: tiendas.length }
  const docs = await db.getAll(...mejores.map(([id]) => db.collection('productos').doc(id)))
  const ranking: ProductoRanking[] = []
  for (const d of docs) {
    const p = d.data() as any
    if (!p || (p.estado && p.estado !== 'activo') || p.esPrueba) continue
    const x = suma.get(d.id)!
    const ciudad = ciudadDe(p)
    ranking.push({
      id: d.id,
      nombre: String(p.nombre || ''),
      precio: formatoMoneda(Number(p.precio || 0), paisDeCiudad(ciudad)),
      ciudad,
      tienda: String(p.tiendaNombre || ''),
      imagenUrl: String(p.imagenUrl || p.thumbUrl || ''),
      link: `${SITE_URL}/producto/${d.id}?utm_source=agente&utm_medium=redes&utm_campaign=viral`,
      ...x,
      puntaje: puntaje(x),
    })
    if (ranking.length >= cuantos) break
  }
  return { ranking, desde, tiendas: tiendas.length }
}

// La IA escribe una publicidad por producto (en el estilo de su país).
export async function generarPublicidad(ranking: ProductoRanking[], redes: string[]): Promise<Publicidad[]> {
  if (!ranking.length) return []
  if (!process.env.GROQ_API_KEY) throw new Error('Falta GROQ_API_KEY para escribir la publicidad.')
  const lista = ranking
    .map((p, i) => `${i + 1}. ${p.nombre} | ${p.precio} | tienda ${p.tienda || '—'} | ${buscarCiudad(p.ciudad).nombre} (${buscarCiudad(p.ciudad).pais === 'AR' ? 'Argentina: voseo' : 'Bolivia: tuteo cercano'}) | últimos días: ${p.vistas} vistas, ${p.carrito} al carrito, ${p.contactos} consultas por WhatsApp, ${p.vendidas} vendidas`)
    .join('\n')
  const r = await fetchIA('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      max_completion_tokens: 5000,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Sos el agente de marketing de Clasi Click, un marketplace local. Para cada producto escribí UNA publicidad con potencial viral, pensada para la red que mejor le queda ' +
            `(elegí entre: ${redes.join(', ')}). Usá los números para decir por qué puede funcionar (ej. "muchos lo agregan al carrito"). ` +
            'Gancho de primera línea fuerte, texto corto con emojis moderados, precio y llamado a la acción ("pedilo en Clasi Click"), 3 a 6 hashtags locales. ' +
            'Respetá el estilo de cada país que se indica. No inventes datos del producto (ni descuentos ni envíos gratis). ' +
            'Respondé SOLO JSON: {"publicidades":[{"indice":1,"porQue":"máx 20 palabras","red":"Instagram","gancho":"...","texto":"...","hashtags":["#..."],"horario":"ej. viernes 19 a 21 h","ideaVisual":"qué foto o video hacer"}]}',
        },
        { role: 'user', content: lista },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
  })
  if (!r.ok) throw new Error(`La IA respondió ${r.status}`)
  const d = await r.json()
  const parsed = JSON.parse(String(d.choices?.[0]?.message?.content || '{}').replace(/```json|```/g, '').trim())
  const lista2: any[] = Array.isArray(parsed.publicidades) ? parsed.publicidades : []
  return ranking.flatMap((p, i) => {
    const x = lista2.find((y) => Number(y?.indice) === i + 1)
    if (!x) return []
    return [{
      productoId: p.id,
      producto: p.nombre,
      porQue: String(x.porQue || '').slice(0, 200),
      red: String(x.red || redes[0] || 'Instagram').slice(0, 40),
      gancho: String(x.gancho || '').slice(0, 200),
      texto: String(x.texto || '').slice(0, 1500),
      hashtags: (Array.isArray(x.hashtags) ? x.hashtags : []).map(String).slice(0, 8),
      horario: String(x.horario || '').slice(0, 80),
      ideaVisual: String(x.ideaVisual || '').slice(0, 300),
      link: p.link,
      imagenUrl: p.imagenUrl,
    }]
  })
}
