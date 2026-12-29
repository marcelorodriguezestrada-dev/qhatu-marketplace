import { NextRequest, NextResponse } from 'next/server'
import { getUsuarioDesdeRequest } from '@/lib/firebaseAdmin'
import { construirArbolCategoriasProductos } from '@/lib/categoriasProductosServer'
import { CATEGORIAS_PRODUCTOS_BASE } from '@/data/categoriasProductos'
import { analizarFotoProducto, LimiteIA } from '@/lib/fotoProductoIA'
import { esClaveAdmin } from '@/lib/adminAuth'

export const dynamic = 'force-dynamic'

// POST { imagenUrl } → { rubroId, categoriaId, nombre } — /vender lo
// llama apenas se sube la foto principal para preseleccionar la
// categoría. También POST { nombre } sin foto: el asistente de publicar
// ("¿Qué producto querés publicar?") sugiere la categoría con el título.
// Solo usuarios logueados o el admin (gasta cuota de Groq).
export async function POST(req: NextRequest) {
  const usuario = await getUsuarioDesdeRequest(req)
  const pw = req.headers.get('x-admin-password')
  if (!usuario && !((await esClaveAdmin(pw)))) {
    return NextResponse.json({ error: 'Necesitás iniciar sesión.' }, { status: 401 })
  }
  const { imagenUrl, nombre, soloCategoria } = await req.json().catch(() => ({}))
  const soloNombre = !imagenUrl && typeof nombre === 'string' && nombre.trim().length >= 2
  if (!soloNombre && (typeof imagenUrl !== 'string' || !/^https:\/\/([a-z0-9-]+\.)?ibb\.co\//i.test(imagenUrl))) {
    return NextResponse.json({ error: 'Imagen inválida.' }, { status: 400 })
  }
  let categorias = CATEGORIAS_PRODUCTOS_BASE
  try {
    categorias = (await construirArbolCategoriasProductos()).categorias
  } catch {}
  // Publicar un vehículo o un inmueble: la sugerencia queda dentro de esa categoría.
  if (typeof soloCategoria === 'string' && categorias.some((c) => c.id === soloCategoria)) categorias = categorias.filter((c) => c.id === soloCategoria)
  // Mismo análisis que la importación del admin (ver src/lib/fotoProductoIA.ts):
  // la IA dice qué es la foto y la categoría se elige con eso (pedido chico,
  // no la lista entera de rubros).
  let r: Awaited<ReturnType<typeof analizarFotoProducto>>
  try {
    r = soloNombre ? await analizarFotoProducto('', categorias, String(nombre).trim().slice(0, 120)) : await analizarFotoProducto(imagenUrl, categorias)
  } catch (err) {
    if (!(err instanceof LimiteIA)) console.error('detectar-categoria', err)
    return NextResponse.json({ rubroId: null })
  }
  const rubroId = r.rubroId
  // Lo que se ve en la foto: para completar el formulario de Vender (solo los campos vacíos).
  const extra = { nombre: r.nombre, colores: r.colores || [], descripcion: r.descripcion || '', publico: r.publico || null }
  if (!rubroId) return NextResponse.json({ rubroId: null, ...extra })
  const categoriaId = categorias.find((c) => c.rubros.some((x) => x.id === rubroId))?.id
  return NextResponse.json({ rubroId, categoriaId, ...extra })
}
