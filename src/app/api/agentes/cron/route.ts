import { NextRequest, NextResponse } from 'next/server'
import { ejecutarTarea, leTocaHoy, leerTareas } from '@/lib/agentesCentro'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Vercel lo llama una vez por día (vercel.json): corre las tareas programadas
// de los agentes a las que les toca hoy (Admin → Agentes → Tareas).
export async function GET(req: NextRequest) {
  const secreto = process.env.CRON_SECRET
  if (secreto && req.headers.get('authorization') !== `Bearer ${secreto}`) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 })
  }
  const inicio = Date.now()
  const hechas: { tarea: string; ok: boolean; resumen: string }[] = []
  for (const t of (await leerTareas()).filter((x) => leTocaHoy(x))) {
    // Cada tarea tarda hasta ~20 s (IA): sin tiempo, queda para mañana.
    if (Date.now() - inicio > 35_000) break
    const ej = await ejecutarTarea(t, 'cron')
    hechas.push({ tarea: t.nombre, ok: ej.ok, resumen: ej.resumen })
  }
  return NextResponse.json({ ok: true, hechas })
}
