import { NextRequest, NextResponse } from 'next/server'
import { esClaveAdmin } from '@/lib/adminAuth'
import { guardarConfigRegistro, leerConfigRegistro, type ConfigRegistro } from '@/lib/configRegistro'

export const dynamic = 'force-dynamic'

const noAutorizado = () => NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })

export async function GET(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  return NextResponse.json(await leerConfigRegistro())
}

// POST (admin) { verificarEmail?: boolean, conGoogle?: boolean }
export async function POST(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  const b = await req.json().catch(() => ({}))
  const cambios: Partial<ConfigRegistro> = {}
  if (typeof b.verificarEmail === 'boolean') cambios.verificarEmail = b.verificarEmail
  if (typeof b.conGoogle === 'boolean') cambios.conGoogle = b.conGoogle
  try {
    return NextResponse.json(await guardarConfigRegistro(cambios))
  } catch {
    return NextResponse.json({ error: 'No se pudo guardar.' }, { status: 500 })
  }
}
