import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { esClaveAdmin } from '@/lib/adminAuth'
import { getDb } from '@/lib/firebaseAdmin'
import { enviarTexto } from '@/lib/whatsappApi'
import { TIPOS_COMUNICADO, destinatarios, htmlComunicado, numerosConVentanaAbierta, textoComunicado, type Comunicado, type Publico } from '@/lib/comunicados'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const noAutorizado = () => NextResponse.json({ error: 'Contraseña de administrador inválida.' }, { status: 401 })

function sanear(b: any): Comunicado | null {
  const titulo = String(b?.titulo || '').trim().slice(0, 120)
  if (!titulo) return null
  const link = String(b?.link || '').trim().slice(0, 300)
  return {
    tipo: b?.tipo in TIPOS_COMUNICADO ? b.tipo : 'aviso',
    titulo,
    fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(b?.fecha || '')) ? String(b.fecha) : '',
    hora: String(b?.hora || '').trim().slice(0, 20),
    lugar: String(b?.lugar || '').trim().slice(0, 200),
    link: /^https?:\/\//i.test(link) ? link : link ? `https://${link}` : '',
    mensaje: String(b?.mensaje || '').trim().slice(0, 1500),
  }
}
const publicoDe = (p: any): Publico => ({ tipo: p?.tipo === 'tiendas' || p?.tipo === 'compradores' ? p.tipo : '', ciudad: String(p?.ciudad || '').slice(0, 60) })

// GET (admin): los últimos comunicados enviados.
export async function GET(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  const snap = await getDb().collection('comunicados').orderBy('createdAt', 'desc').limit(20).get().catch(() => null)
  return NextResponse.json({ comunicados: (snap?.docs || []).map((d) => ({ id: d.id, ...(d.data() as any) })), emailConfigurado: !!process.env.RESEND_API_KEY })
}

// POST (admin)
//  { accion: 'destinatarios', publico }  → a quiénes les llegaría (y por dónde)
//  { accion: 'enviar', comunicado, publico, canales: { app, email, bot } }
export async function POST(req: NextRequest) {
  if (!(await esClaveAdmin(req.headers.get('x-admin-password')))) return noAutorizado()
  const b = await req.json().catch(() => ({}))
  const publico = publicoDe(b.publico)
  try {
    const lista = await destinatarios(publico)
    const ventana = await numerosConVentanaAbierta()
    const conBot = (n: string) => !!n && ventana.has(n)

    if (b.accion === 'destinatarios') {
      return NextResponse.json({
        total: lista.length,
        conEmail: lista.filter((d) => d.email).length,
        conWhatsapp: lista.filter((d) => d.whatsapp).length,
        conBot: lista.filter((d) => conBot(d.whatsapp)).length,
        lista: lista.map((d) => ({ ...d, bot: conBot(d.whatsapp) })),
      })
    }

    if (b.accion !== 'enviar') return NextResponse.json({ error: 'Acción desconocida.' }, { status: 400 })
    const c = sanear(b.comunicado)
    if (!c) return NextResponse.json({ error: 'Poné un título.' }, { status: 400 })
    const canales = { app: b.canales?.app !== false, email: b.canales?.email === true, bot: b.canales?.bot === true }
    const db = getDb()
    const ahora = new Date().toISOString()
    const resultado = { app: 0, email: 0, emailErrores: 0, emailSinConfigurar: false, bot: 0, botErrores: 0 }
    const inicio = Date.now()

    // 🔔 Campanita de la app (gratis), de a 400 por tanda.
    if (canales.app) {
      const resumen = textoComunicado(c).replace(/\*/g, '').slice(0, 600)
      for (let i = 0; i < lista.length; i += 400) {
        const batch = db.batch()
        for (const d of lista.slice(i, i + 400)) {
          batch.set(db.collection('notificaciones').doc(), { uid: d.uid, tipo: 'comunicado', mensaje: resumen, ...(c.link ? { link: c.link } : {}), leida: false, createdAt: ahora })
        }
        await batch.commit()
      }
      resultado.app = lista.length
    }

    // ✉️ Email con Resend (plan gratis: 100 por día). Hasta 100 por tanda.
    if (canales.email) {
      const key = process.env.RESEND_API_KEY
      if (!key) resultado.emailSinConfigurar = true
      else {
        const resend = new Resend(key)
        const from = process.env.EMAIL_FROM || 'Clasi Click <onboarding@resend.dev>'
        const conEmail = lista.filter((d) => d.email)
        for (let i = 0; i < conEmail.length && Date.now() - inicio < 40_000; i += 100) {
          const tanda = conEmail.slice(i, i + 100)
          const r = await resend.batch.send(tanda.map((d) => ({ from, to: d.email!, subject: `${TIPOS_COMUNICADO[c.tipo].emoji} ${c.titulo}`, html: htmlComunicado(c, d.nombre) }))).catch((e: any) => ({ error: e }))
          if ((r as any)?.error) resultado.emailErrores += tanda.length
          else resultado.email += tanda.length
        }
      }
    }

    // 📲 Bot de WhatsApp: gratis solo a quien le escribió en las últimas 24 h.
    if (canales.bot) {
      for (const d of lista.filter((x) => conBot(x.whatsapp))) {
        if (Date.now() - inicio > 50_000) break
        try {
          await enviarTexto(d.whatsapp, textoComunicado(c, d.nombre || d.tienda))
          resultado.bot++
        } catch {
          resultado.botErrores++
        }
      }
    }

    // 📱 El resto: links de WhatsApp para mandar a mano (los arma la pantalla).
    const manual = lista.filter((d) => d.whatsapp && !(canales.bot && conBot(d.whatsapp)))
    const ref = db.collection('comunicados').doc()
    await ref.set({ ...c, publico, canales, resultado, destinatarios: lista.length, manualPendientes: manual.length, createdAt: ahora })
    return NextResponse.json({
      ok: true,
      id: ref.id,
      resultado,
      manual: manual.map((d) => ({ uid: d.uid, nombre: d.nombre, tienda: d.tienda, whatsapp: d.whatsapp, texto: textoComunicado(c, d.nombre || d.tienda) })),
    })
  } catch (err) {
    console.error('POST /api/admin/comunicados', err)
    return NextResponse.json({ error: String((err as Error)?.message || err).slice(0, 200) }, { status: 500 })
  }
}
