import { fetchIA } from '@/lib/medidorIA'
import { guiaIdioma } from '@/lib/estiloRegional'
import { ESTILOS_VIDEO } from '@/lib/guionesVideoOpciones'

// Vender → Marketing → "🎬 Guiones para videos": la IA arma guiones cortos
// (TikTok, Reels, Shorts, estados) con los productos de la tienda, escena por
// escena: qué filmar, el texto en pantalla y qué decir. Se filma con el celular.

export type Escena = { segundos: string; toma: string; textoPantalla: string; voz: string }
export type Guion = { titulo: string; red: string; duracion: string; gancho: string; escenas: Escena[]; musica: string; cta: string; hashtags: string[]; porQue: string; consejo: string }

export type ProductoGuion = { nombre: string; precio: string; descripcion: string; vistas7: number; carrito: number; vendidas: number }

export async function guionesVideoIA(productos: ProductoGuion[], tienda: string, red: string, estilo: string, ciudadId: string): Promise<Guion[]> {
  if (!process.env.GROQ_API_KEY) throw new Error('La IA no está configurada.')
  const est = ESTILOS_VIDEO.find((e) => e.id === estilo) || ESTILOS_VIDEO[0]
  const lista = productos.map((p, i) => `${i + 1}. ${p.nombre} | ${p.precio}${p.descripcion ? ` | ${p.descripcion.slice(0, 200)}` : ''} | últimos 7 días: ${p.vistas7} vistas, ${p.carrito} al carrito${p.vendidas ? `, ${p.vendidas} vendidas` : ''}`).join('\n')
  const r = await fetchIA('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    body: JSON.stringify({
      model: 'openai/gpt-oss-120b',
      max_completion_tokens: 6000,
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            `Sos guionista de videos cortos virales para tiendas chicas que venden por Clasi Click (marketplace local). Escribí 3 guiones DISTINTOS para ${red}, estilo "${est.label}" (${est.ayuda}). ` +
            'Se filman con un celular, sin actores ni equipo: tomas simples (manos, producto, local, el vendedor hablando). Cada guion: 15 a 30 segundos, ' +
            'gancho en los primeros 2 segundos (texto en pantalla que frene el scroll), 3 a 6 escenas con segundos ("0-2"), qué filmar, texto en pantalla corto y qué decir (voz, puede estar vacía si es solo texto), ' +
            'música o audio sugerido (tipo de audio en tendencia, sin inventar nombres de canciones), llamado a la acción con el precio y "pedilo en Clasi Click", 3 a 6 hashtags locales, ' +
            'por qué puede volverse viral (usá los números si ayudan) y un consejo práctico de filmación. No inventes datos del producto (ni descuentos ni envíos). ' +
            'Respondé SOLO JSON: {"guiones":[{"titulo":"...","duracion":"20 s","gancho":"...","escenas":[{"segundos":"0-2","toma":"...","textoPantalla":"...","voz":"..."}],"musica":"...","cta":"...","hashtags":["#..."],"porQue":"...","consejo":"..."}]}' +
            guiaIdioma(ciudadId),
        },
        { role: 'user', content: `Tienda: ${tienda || 'tienda'}\nProductos:\n${lista}` },
      ],
    }),
    signal: AbortSignal.timeout(50_000),
  })
  if (r.status === 429) throw new Error('La IA está muy pedida en este momento: probá en un rato.')
  if (!r.ok) throw new Error(`La IA respondió ${r.status}.`)
  const d = await r.json()
  const parsed = JSON.parse(String(d.choices?.[0]?.message?.content || '{}').replace(/```json|```/g, '').trim())
  const txt = (v: unknown, max = 300) => String(v || '').trim().slice(0, max)
  return (Array.isArray(parsed.guiones) ? parsed.guiones : []).slice(0, 3).map((g: any) => ({
    titulo: txt(g.titulo, 80) || 'Guion',
    red,
    duracion: txt(g.duracion, 20),
    gancho: txt(g.gancho, 160),
    escenas: (Array.isArray(g.escenas) ? g.escenas : []).slice(0, 8).map((e: any) => ({ segundos: txt(e?.segundos, 12), toma: txt(e?.toma, 240), textoPantalla: txt(e?.textoPantalla, 120), voz: txt(e?.voz, 300) })),
    musica: txt(g.musica, 160),
    cta: txt(g.cta, 200),
    hashtags: (Array.isArray(g.hashtags) ? g.hashtags : []).map((h: unknown) => txt(h, 40)).filter(Boolean).slice(0, 8),
    porQue: txt(g.porQue, 240),
    consejo: txt(g.consejo, 240),
  })).filter((g: Guion) => g.escenas.length > 0)
}
