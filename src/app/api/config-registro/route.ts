import { NextResponse } from 'next/server'
import { leerConfigRegistro } from '@/lib/configRegistro'

export const dynamic = 'force-dynamic'

// GET — público: lo usa /login para saber si pide el código por mail y si
// muestra "Continuar con Google" (ver src/lib/configRegistro.ts).
export async function GET() {
  return NextResponse.json(await leerConfigRegistro(), { headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' } })
}
