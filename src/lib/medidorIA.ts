import { FieldValue } from 'firebase-admin/firestore'
import { getDb } from '@/lib/firebaseAdmin'
import { diaBolivia } from '@/lib/fechaBolivia'
import { origenDesdeStack } from '@/lib/consumoFirestore'

// Medidor de IA (Admin → Números → "🧠 Consumo de IA"): toda llamada a Groq o
// Gemini pasa por fetchIA (en vez de fetch), que suma los tokens que devuelve la
// respuesta por modelo y por página/API. (Envolver el fetch global no sirve:
// Next arma su propio fetch antes y las rutas usan ese.)
// Groq además manda en las cabeceras su límite de pedidos por DÍA y cuántos
// quedan (x-ratelimit-*-requests): eso se guarda tal cual, es el dato real.
// Se acumula en memoria y cada ~30 s se guarda en consumoIA/{día de Bolivia}.

type Suma = { tokens: number; entrada: number; salida: number; pedidos: number; limitados: number }
type Limite = { pedidosDia: number | null; pedidosQuedan: number | null; tokensMinuto: number | null; at: string }

// Estado compartido en globalThis: Next puede armar copias separadas de este
// módulo (una por ruta) y todas tienen que sumar en el mismo lugar.
type Estado = { porModelo: Map<string, Suma>; porRuta: Map<string, Suma>; limites: Map<string, Limite>; hayPendiente: boolean; ultimoGuardado: number; guardando: boolean }
const E: Estado = ((globalThis as any).__medidorIA ||= {
  porModelo: new Map(),
  porRuta: new Map(),
  limites: new Map(),
  hayPendiente: false,
  ultimoGuardado: Date.now(),
  guardando: false,
})

const clave = (t: string) => t.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 120)
const vacia = (): Suma => ({ tokens: 0, entrada: 0, salida: 0, pedidos: 0, limitados: 0 })

function origen() {
  const antes = Error.stackTraceLimit
  Error.stackTraceLimit = 60
  const stack = new Error().stack || ''
  Error.stackTraceLimit = antes
  return origenDesdeStack(stack)
}

function sumar(mapa: Map<string, Suma>, k: string, x: Partial<Suma>) {
  const s = mapa.get(k) || vacia()
  s.tokens += x.tokens || 0
  s.entrada += x.entrada || 0
  s.salida += x.salida || 0
  s.pedidos += x.pedidos || 0
  s.limitados += x.limitados || 0
  mapa.set(k, s)
  E.hayPendiente = true
}

function guardar(forzar = false) {
  if (E.guardando || !E.hayPendiente || (!forzar && Date.now() - E.ultimoGuardado < 30_000)) return
  const modelos = E.porModelo
  const rutas = E.porRuta
  E.porModelo = new Map()
  E.porRuta = new Map()
  E.hayPendiente = false
  E.ultimoGuardado = Date.now()
  E.guardando = true
  const inc = (m: Map<string, Suma>) =>
    Object.fromEntries(
      Array.from(m).map(([k, s]) => [
        clave(k),
        { nombre: k, tokens: FieldValue.increment(s.tokens), entrada: FieldValue.increment(s.entrada), salida: FieldValue.increment(s.salida), pedidos: FieldValue.increment(s.pedidos), limitados: FieldValue.increment(s.limitados) },
      ])
    )
  const total = Array.from(modelos.values()).reduce((t, s) => t + s.tokens, 0)
  const pedidos = Array.from(modelos.values()).reduce((t, s) => t + s.pedidos, 0)
  getDb()
    .collection('consumoIA')
    .doc(diaBolivia())
    .set(
      {
        total: FieldValue.increment(total),
        pedidos: FieldValue.increment(pedidos),
        modelos: inc(modelos),
        rutas: inc(rutas),
        limites: Object.fromEntries(Array.from(E.limites).map(([k, l]) => [clave(k), { nombre: k, ...l }])),
        actualizado: new Date().toISOString(),
      },
      { merge: true }
    )
    .catch(() => {})
    .finally(() => (E.guardando = false))
}

export const guardarConsumoIAAhora = () => guardar(true)

const num = (v: string | null) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null)

async function medir(url: string, init: RequestInit | undefined, res: Response, ruta: string) {
  try {
    const esGroq = url.includes('api.groq.com')
    let modelo = esGroq ? 'groq' : 'gemini'
    if (esGroq && typeof init?.body === 'string') {
      try { modelo = String(JSON.parse(init.body).model || modelo) } catch {}
    } else if (!esGroq) {
      modelo = `gemini/${url.match(/models\/([^:/?]+)/)?.[1] || 'desconocido'}`
    }
    if (esGroq) {
      const h = res.headers
      const pedidosDia = num(h.get('x-ratelimit-limit-requests'))
      if (pedidosDia != null) E.limites.set(modelo, { pedidosDia, pedidosQuedan: num(h.get('x-ratelimit-remaining-requests')), tokensMinuto: num(h.get('x-ratelimit-limit-tokens')), at: new Date().toISOString() })
    }
    if (res.status === 429) {
      sumar(E.porModelo, modelo, { pedidos: 1, limitados: 1 })
      sumar(E.porRuta, ruta, { pedidos: 1, limitados: 1 })
      return
    }
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return
    const d = await res.clone().json()
    const u = esGroq ? d?.usage : d?.usageMetadata
    const entrada = Number(esGroq ? u?.prompt_tokens : u?.promptTokenCount) || 0
    const salida = Number(esGroq ? u?.completion_tokens : (u?.candidatesTokenCount || 0) + (u?.thoughtsTokenCount || 0)) || 0
    const tokens = Number(esGroq ? u?.total_tokens : u?.totalTokenCount) || entrada + salida
    sumar(E.porModelo, modelo, { tokens, entrada, salida, pedidos: 1 })
    sumar(E.porRuta, ruta, { tokens, pedidos: 1 })
  } catch {
    // Es solo una medición: nunca rompe la llamada real.
  } finally {
    guardar()
  }
}

// fetch medido: mismo uso que fetch, para las llamadas a Groq y Gemini.
export async function fetchIA(input: string | URL, init?: RequestInit): Promise<Response> {
  const url = String(input)
  const ruta = origen()
  const res = await fetch(input, init)
  medir(url, init, res, ruta)
  return res
}

// Lo que todavía no se guardó (para pruebas y para el tablero).
export const pendienteIA = () => ({ modelos: Object.fromEntries(E.porModelo), rutas: Object.fromEntries(E.porRuta), limites: Object.fromEntries(E.limites) })
