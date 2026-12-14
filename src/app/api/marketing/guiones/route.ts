import { NextRequest, NextResponse } from 'next/server'
import { FieldPath } from 'firebase-admin/firestore'
import { getDb, getUsuarioDesdeRequest } from '@/lib/firebaseAdmin'
import { diaBolivia } from '@/lib/fechaBolivia'
import { esPremiumVigente } from '@/lib/planPremium'
import { cargarCiudadesServidor } from '@/lib/ciudadesServer'
import { ciudadDe } from '@/data/ciudades'
import { formatoMoneda, paisDeCiudad } from '@/lib/mercado'
import { guionesVideoIA } from '@/lib/guionesVideo'
import { ESTILOS_VIDEO, REDES_VIDEO } from '@/lib/guionesVideoOpciones'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Guiones de video con IA para la tienda (Vender → Marketing). Límite por día:
// gratis 2, Premium 15. Los últimos guiones quedan en guionesVideo/{uid}.
const POR_DIA = { gratis: 2, premium: 15 }

async function estado(uid: string) {
  const db = getDb()
  const [v, g] = await Promise.all([db.collection('vendedores').doc(uid).get(), db.collection('guionesVideo').doc(uid).get()])
  const vendedor = (v.data() || {}) as any
  const guardado = (g.data() || {}) as any
  const premium = esPremiumVigente(vendedor)
  const hoy = diaBolivia()
  const usados = guardado.dia === hoy ? Number(guardado.usados || 0) : 0
  const limite = premium ? POR_DIA.premium : POR_DIA.gratis
  return { db, vendedor, guardado, premium, hoy, usados, limite, quedan: Math.max(0, limite - usados) }
}

export async function GET(req: NextRequest) {
  const usuario = await getUsuarioDesdeRequest(req)
  if (!usuario) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })
  const e = await estado(usuario.uid)
  return NextResponse.json({ guiones: e.guardado.guiones || [], at: e.guardado.at || null, quedan: e.quedan, limite: e.limite, premium: e.premium })
}

// POST { productoIds: string[] (1 a 3), red, estilo }
export async function POST(req: NextRequest) {
  const usuario = await getUsuarioDesdeRequest(req)
  if (!usuario) return NextResponse.json({ error: 'Iniciá sesión.' }, { status: 401 })
  const b = await req.json().catch(() => ({}))
  const ids: string[] = (Array.isArray(b.productoIds) ? b.productoIds : []).map(String).filter(Boolean).slice(0, 3)
  if (!ids.length) return NextResponse.json({ error: 'Elegí al menos un producto.' }, { status: 400 })
  const red = (REDES_VIDEO as readonly string[]).includes(b.red) ? String(b.red) : REDES_VIDEO[0]
  const estilo = ESTILOS_VIDEO.some((x) => x.id === b.estilo) ? String(b.estilo) : ESTILOS_VIDEO[0].id
  const e = await estado(usuario.uid)
  if (e.quedan <= 0) {
    return NextResponse.json({ error: e.premium ? `Llegaste a los ${e.limite} guiones de hoy. Mañana podés pedir más.` : `Ya usaste los ${e.limite} guiones gratis de hoy. Con Premium tenés ${POR_DIA.premium} por día.` }, { status: 429 })
  }
  await cargarCiudadesServidor().catch(() => null)
  const docs = await e.db.getAll(...ids.map((id) => e.db.collection('productos').doc(id)))
  const productos = docs.filter((d) => d.exists && (d.data() as any).vendedorId === usuario.uid)
  if (!productos.length) return NextResponse.json({ error: 'No encontré esos productos en tu tienda.' }, { status: 404 })
  const ciudad = ciudadDe(e.vendedor)
  // Interés de los últimos 7 días de cada producto (para elegir el ángulo).
  const desde = diaBolivia(new Date(Date.now() - 6 * 86_400_000))
  const dias = await e.db.collection('estadisticasUsuarios').doc(usuario.uid).collection('dias').where(FieldPath.documentId(), '>=', desde).get().catch(() => null)
  const stat = (id: string, campo: string) => (dias?.docs || []).reduce((t, d) => t + Number(((d.data() as any)?.items || {})[`p_${id}`]?.[campo] || 0), 0)
  try {
    const guiones = await guionesVideoIA(
      productos.map((d) => {
        const p = d.data() as any
        return { nombre: String(p.nombre || ''), precio: formatoMoneda(Number(p.precio || 0), paisDeCiudad(ciudadDe(p))), descripcion: String(p.descripcionCorta || p.descripcionLarga || ''), vistas7: stat(d.id, 'vistas'), carrito: stat(d.id, 'carrito'), vendidas: 0 }
      }),
      String(e.vendedor.nombreNegocio || ''),
      red,
      estilo,
      ciudad
    )
    if (!guiones.length) return NextResponse.json({ error: 'La IA no pudo armar los guiones. Probá de nuevo.' }, { status: 502 })
    const at = new Date().toISOString()
    // Solo gasta el cupo si salió bien.
    await e.db.collection('guionesVideo').doc(usuario.uid).set({ guiones, at, dia: e.hoy, usados: e.usados + 1, red, estilo, productoIds: ids }, { merge: true })
    return NextResponse.json({ guiones, at, quedan: e.quedan - 1, limite: e.limite })
  } catch (err) {
    return NextResponse.json({ error: (err as Error)?.message || 'No se pudieron armar los guiones.' }, { status: 502 })
  }
}
