import { NextRequest, NextResponse } from 'next/server'
import { esClaveAdmin } from '@/lib/adminAuth'
import { prospectarNegocios } from '@/lib/agenteProspeccion'
import { buscarCiudad, esCiudadId } from '@/data/ciudades'
import { cargarCiudadesServidor } from '@/lib/ciudadesServer'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const pw = req.headers.get('x-admin-password')
  if (!(await esClaveAdmin(pw))) return NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })
  const b = await req.json().catch(() => ({}))
  const rubro = String(b.rubro || '').trim().slice(0, 80)
  await cargarCiudadesServidor().catch(() => null)
  const ciudad = esCiudadId(b.ciudad) ? String(b.ciudad) : 'potosi'
  const max = Math.min(20, Math.max(1, Number(b.max) || 12))
  if (!rubro) return NextResponse.json({ error: 'Indicá el rubro a buscar.' }, { status: 400 })

  try {
    const resultado = await prospectarNegocios(rubro, ciudad, max)
    if (!resultado.encontrados) {
      return NextResponse.json({ error: `No encontré negocios de ${rubro} en ${buscarCiudad(ciudad).nombre}.` }, { status: 404 })
    }
    return NextResponse.json({
      ok: true,
      fuente: resultado.fuente,
      encontrados: resultado.encontrados,
      creados: resultado.creados.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        rubro: p.rubro,
        puntaje: p.puntajeProspeccion,
        razon: p.razonProspeccion,
        direccion: p.direccion,
        whatsapp: p.whatsapp,
      })),
      repetidos: resultado.repetidos,
    })
  } catch (err) {
    console.error('POST /api/admin/prospectos/prospectar', err)
    return NextResponse.json({ error: (err as Error)?.message || 'El Agente Comercial no pudo buscar prospectos.' }, { status: 502 })
  }
}
