import { NextRequest, NextResponse } from 'next/server'
import { esClaveAdmin } from '@/lib/adminAuth'
import { getDb } from '@/lib/firebaseAdmin'
import { diaBolivia } from '@/lib/fechaBolivia'
import { guardarConsumoIAAhora, pendienteIA } from '@/lib/medidorIA'

export const dynamic = 'force-dynamic'

const noAutorizado = () => NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })

// Tokens por día de referencia del plan gratis de Groq (console.groq.com/settings/limits).
// Son orientativos: el admin los puede cambiar desde el tablero si Groq los modifica.
const TOKENS_DIA_REFERENCIA: Record<string, number> = {
  'openai/gpt-oss-120b': 200_000,
  'openai/gpt-oss-20b': 200_000,
  'llama-3.3-70b-versatile': 100_000,
  'llama-3.1-8b-instant': 500_000,
  'meta-llama/llama-4-scout-17b-16e-instruct': 500_000,
  'meta-llama/llama-4-maverick-17b-128e-instruct': 500_000,
}

// GET (admin): consumo de IA de hoy y de los últimos 7 días (ver src/lib/medidorIA.ts).
export async function GET(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  guardarConsumoIAAhora()
  const db = getDb()
  const dias = Array.from({ length: 7 }, (_, i) => diaBolivia(new Date(Date.now() - i * 86_400_000)))
  const [config, ...docs] = await db.getAll(db.collection('config').doc('consumoIA'), ...dias.map((d) => db.collection('consumoIA').doc(d)))
  const lista = (m: any) => Object.values(m || {}).map((x: any) => ({ nombre: String(x?.nombre || ''), tokens: Number(x?.tokens || 0), entrada: Number(x?.entrada || 0), salida: Number(x?.salida || 0), pedidos: Number(x?.pedidos || 0), limitados: Number(x?.limitados || 0) })).filter((x) => x.nombre).sort((a, b) => b.tokens - a.tokens)
  // Lo de esta instancia que todavía no se guardó también cuenta para "hoy".
  const p = pendienteIA()
  const hoy = docs[0].data() || {}
  const modelosHoy = lista(hoy.modelos)
  for (const [nombre, s] of Object.entries(p.modelos)) {
    const m = modelosHoy.find((x) => x.nombre === nombre)
    if (m) { m.tokens += s.tokens; m.pedidos += s.pedidos; m.limitados += s.limitados } else modelosHoy.push({ nombre, ...s })
  }
  const limites = { ...Object.fromEntries(Object.values(hoy.limites || {}).map((l: any) => [l.nombre, l])), ...p.limites }
  const guardados = (config.data()?.tokensDia || {}) as Record<string, number>
  return NextResponse.json({
    hoy: dias[0],
    modelos: modelosHoy.map((m) => ({ ...m, limite: limites[m.nombre] || null, tokensDia: guardados[m.nombre] ?? TOKENS_DIA_REFERENCIA[m.nombre] ?? null, tokensDiaEsReferencia: guardados[m.nombre] == null })),
    rutas: lista(hoy.rutas),
    dias: docs.map((d, i) => ({ dia: dias[i], tokens: Number(d.data()?.total || 0), pedidos: Number(d.data()?.pedidos || 0) })),
    actualizado: hoy.actualizado || null,
  })
}

// POST (admin) { modelo, tokensDia } — corrige el límite de tokens por día de un modelo.
export async function POST(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  const b = await req.json().catch(() => ({}))
  const modelo = String(b.modelo || '').slice(0, 120)
  const n = Math.round(Number(b.tokensDia))
  if (!modelo || !(n > 0)) return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 })
  await getDb().collection('config').doc('consumoIA').set({ tokensDia: { [modelo]: n } }, { merge: true })
  return NextResponse.json({ ok: true })
}
