import { NextRequest, NextResponse } from 'next/server'
import { esClaveAdmin } from '@/lib/adminAuth'
import { getDb, getAuthAdmin } from '@/lib/firebaseAdmin'
import { diaBolivia } from '@/lib/fechaBolivia'

export const dynamic = 'force-dynamic'

// Admin → Números → "👥 Nuevos usuarios": cuántos se registran por día y el
// detalle de cada uno (de dónde vino, cómo entró, si abrió tienda, si compró).
// Se calcula al abrir el reporte (no corre solo): lee usuarios, tiendas,
// productos y pedidos una vez.
export async function GET(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })
  const dias = Math.min(365, Math.max(7, Number(req.nextUrl.searchParams.get('dias')) || 30))
  const db = getDb()
  try {
    const [auth, usuariosSnap, vendedoresSnap, productosSnap, pedidosSnap] = await Promise.all([
      getAuthAdmin().listUsers(1000),
      db.collection('usuarios').select('campana', 'celularPais', 'creadoPorAdmin', 'ciudadAsignada', 'emailVerificado').get(),
      db.collection('vendedores').select('nombreNegocio', 'ciudad').get(),
      db.collection('productos').select('vendedorId').get(),
      db.collection('pedidos').select('comprador', 'estado', 'esPrueba').get(),
    ])
    const datos = new Map(usuariosSnap.docs.map((d) => [d.id, d.data() as any]))
    const tiendas = new Map(vendedoresSnap.docs.map((d) => [d.id, d.data() as any]))
    const productos = new Map<string, number>()
    for (const d of productosSnap.docs) {
      const v = String((d.data() as any).vendedorId || '')
      if (v) productos.set(v, (productos.get(v) || 0) + 1)
    }
    const compras = new Map<string, number>()
    for (const d of pedidosSnap.docs) {
      const p = d.data() as any
      if (p.esPrueba || ['cancelado', 'rechazado'].includes(p.estado)) continue
      const e = String(p.comprador || '').toLowerCase()
      if (e) compras.set(e, (compras.get(e) || 0) + 1)
    }

    const hoy = diaBolivia()
    const desde = diaBolivia(new Date(Date.now() - (dias - 1) * 86_400_000))
    const desdeAnterior = diaBolivia(new Date(Date.now() - (2 * dias - 1) * 86_400_000))

    const todos = auth.users
      .filter((u) => !u.customClaims?.esPrueba)
      .map((u) => {
        const x = datos.get(u.uid) || {}
        const t = tiendas.get(u.uid)
        const alta = new Date(u.metadata.creationTime)
        const ultimo = u.metadata.lastSignInTime ? new Date(u.metadata.lastSignInTime) : null
        const conGoogle = u.providerData.some((p) => p.providerId === 'google.com')
        const nProductos = productos.get(u.uid) || 0
        return {
          uid: u.uid,
          email: u.email || '',
          nombre: u.displayName || '',
          dia: diaBolivia(alta),
          hora: Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'America/La_Paz', hour: '2-digit', hourCycle: 'h23' }).format(alta)),
          alta: alta.toISOString(),
          ultimoIngreso: ultimo ? ultimo.toISOString() : null,
          // Volvió: entró otra vez al menos un día después de registrarse.
          volvio: !!ultimo && ultimo.getTime() - alta.getTime() > 86_400_000,
          metodo: x.creadoPorAdmin ? 'admin' : conGoogle ? 'google' : 'email',
          origen: String(x.campana || '') || (x.creadoPorAdmin ? 'creado por vos' : 'directo'),
          pais: String(x.celularPais || ''),
          ciudad: String(t?.ciudad || x.ciudadAsignada || ''),
          tienda: String(t?.nombreNegocio || ''),
          esTienda: !!t?.nombreNegocio || nProductos > 0,
          productos: nProductos,
          compras: compras.get(String(u.email || '').toLowerCase()) || 0,
          pausado: u.disabled,
        }
      })

    const enRango = todos.filter((u) => u.dia >= desde && u.dia <= hoy).sort((a, b) => b.alta.localeCompare(a.alta))
    const anterior = todos.filter((u) => u.dia >= desdeAnterior && u.dia < desde).length

    // Un día por fila, aunque no se haya registrado nadie (para el gráfico).
    const porDia: { dia: string; total: number; tiendas: number; compradores: number }[] = []
    for (let i = dias - 1; i >= 0; i--) {
      const dia = diaBolivia(new Date(Date.now() - i * 86_400_000))
      const del = enRango.filter((u) => u.dia === dia)
      porDia.push({ dia, total: del.length, tiendas: del.filter((u) => u.esTienda).length, compradores: del.filter((u) => !u.esTienda).length })
    }
    const contar = (campo: 'origen' | 'metodo' | 'ciudad' | 'pais') => {
      const m = new Map<string, number>()
      for (const u of enRango) m.set(u[campo] || '—', (m.get(u[campo] || '—') || 0) + 1)
      return Array.from(m, ([nombre, total]) => ({ nombre, total })).sort((a, b) => b.total - a.total)
    }
    const diaSemana = Array.from({ length: 7 }, (_, i) => ({ dia: i, total: 0 }))
    for (const u of enRango) diaSemana[new Date(`${u.dia}T12:00:00Z`).getUTCDay()].total++
    const horas = Array.from({ length: 24 }, (_, h) => ({ hora: h, total: enRango.filter((u) => u.hora === h).length }))

    return NextResponse.json({
      dias,
      desde,
      hoy,
      totalUsuarios: todos.length,
      resumen: {
        nuevos: enRango.length,
        anterior,
        hoy: enRango.filter((u) => u.dia === hoy).length,
        promedio: enRango.length / dias,
        tiendas: enRango.filter((u) => u.esTienda).length,
        compraron: enRango.filter((u) => u.compras > 0).length,
        volvieron: enRango.filter((u) => u.volvio).length,
      },
      porDia,
      porOrigen: contar('origen'),
      porMetodo: contar('metodo'),
      porCiudad: contar('ciudad'),
      porPais: contar('pais'),
      diaSemana,
      horas,
      usuarios: enRango,
    })
  } catch (err) {
    console.error('GET /api/admin/crecimiento', err)
    return NextResponse.json({ error: String((err as Error)?.message || err).slice(0, 200) }, { status: 500 })
  }
}
