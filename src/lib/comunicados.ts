import { getDb, getAuthAdmin } from '@/lib/firebaseAdmin'
import { numeroWhatsapp } from '@/lib/prospectos'
import { buscarCiudad } from '@/data/ciudades'
import { SITE_URL } from '@/lib/sitio'

// Admin → Personas → "📢 Comunicados": avisos a los usuarios (capacitaciones,
// inauguraciones, novedades) por la campanita de la app, email, el bot de
// WhatsApp (gratis solo a quien le escribió en las últimas 24 h: regla de
// WhatsApp) y links de WhatsApp para mandar a mano al resto.

export type TipoComunicado = 'capacitacion' | 'inauguracion' | 'aviso' | 'saludo'
export const TIPOS_COMUNICADO: Record<TipoComunicado, { label: string; emoji: string }> = {
  capacitacion: { label: 'Capacitación', emoji: '🎓' },
  inauguracion: { label: 'Inauguración', emoji: '🎉' },
  aviso: { label: 'Aviso', emoji: '📢' },
  saludo: { label: 'Saludo', emoji: '🥂' },
}

export type Comunicado = {
  tipo: TipoComunicado
  titulo: string
  fecha: string // YYYY-MM-DD (opcional)
  hora: string
  lugar: string
  link: string
  mensaje: string
}

export type Publico = { tipo: '' | 'tiendas' | 'compradores'; ciudad: string }

export type Destinatario = { uid: string; email: string | null; nombre: string; tienda: string; whatsapp: string; ciudad: string; esTienda: boolean }

// Fecha legible: "sábado 20 de diciembre".
export function fechaTexto(fecha: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return ''
  return new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
}

// El mismo texto para WhatsApp y la campanita (con *negritas* de WhatsApp).
export function textoComunicado(c: Comunicado, nombre = '') {
  const t = TIPOS_COMUNICADO[c.tipo] || TIPOS_COMUNICADO.aviso
  return [
    `${t.emoji} *${c.titulo}*`,
    nombre ? `\nHola ${nombre.split(' ')[0]} 👋` : '',
    c.mensaje ? `\n${c.mensaje}` : '',
    '',
    c.fecha ? `📅 ${fechaTexto(c.fecha)}${c.hora ? ` · ${c.hora} h` : ''}` : c.hora ? `🕐 ${c.hora} h` : '',
    c.lugar ? `📍 ${c.lugar}` : '',
    c.link ? `🔗 ${c.link}` : '',
    '',
    '— Clasi Click',
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function htmlComunicado(c: Comunicado, nombre = '') {
  const t = TIPOS_COMUNICADO[c.tipo] || TIPOS_COMUNICADO.aviso
  const fila = (icono: string, texto: string) => (texto ? `<p style="margin:6px 0;">${icono} ${texto}</p>` : '')
  return `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto; color:#2B211D;">
      <p style="font-size:13px; color:#6b5f57; margin:0 0 4px;">${t.emoji} ${t.label}</p>
      <h2 style="color:#7A2E2E; margin:0 0 12px;">${esc(c.titulo)}</h2>
      ${nombre ? `<p>Hola ${esc(nombre.split(' ')[0])} 👋</p>` : ''}
      ${c.mensaje ? `<p style="white-space:pre-line;">${esc(c.mensaje)}</p>` : ''}
      <div style="background:#FBF8F1; border:1px solid #E5DDCD; border-radius:10px; padding:10px 14px; margin:16px 0;">
        ${fila('📅', c.fecha ? `<strong>${esc(fechaTexto(c.fecha))}</strong>${c.hora ? ` · ${esc(c.hora)} h` : ''}` : c.hora ? `${esc(c.hora)} h` : '')}
        ${fila('📍', c.lugar ? esc(c.lugar) : '')}
        ${fila('🔗', c.link ? `<a href="${esc(c.link)}">${esc(c.link)}</a>` : '')}
      </div>
      <p style="margin-top:24px; font-size:13px; color:#6b5f57;">Clasi Click · <a href="${SITE_URL}">${SITE_URL.replace(/^https?:\/\//, '')}</a></p>
    </div>`
}

// Usuarios que reciben el comunicado según el público elegido.
export async function destinatarios(publico: Publico): Promise<Destinatario[]> {
  const db = getDb()
  const [auth, usuariosSnap, vendedoresSnap, productosSnap] = await Promise.all([
    getAuthAdmin().listUsers(1000),
    db.collection('usuarios').select('whatsapp', 'celular', 'ciudadAsignada', 'ciudad').get(),
    db.collection('vendedores').select('nombreNegocio', 'ciudad', 'whatsapp').get(),
    db.collection('productos').select('vendedorId').get(),
  ])
  const datos = new Map(usuariosSnap.docs.map((d) => [d.id, d.data() as any]))
  const tiendas = new Map(vendedoresSnap.docs.map((d) => [d.id, d.data() as any]))
  const conProductos = new Set(productosSnap.docs.map((d) => String((d.data() as any).vendedorId || '')))
  return auth.users
    .filter((u) => !u.disabled && !u.customClaims?.esPrueba)
    .map((u) => {
      const x = datos.get(u.uid) || {}
      const t = tiendas.get(u.uid)
      const esTienda = !!t?.nombreNegocio || conProductos.has(u.uid)
      return {
        uid: u.uid,
        email: u.email || null,
        nombre: u.displayName || '',
        tienda: String(t?.nombreNegocio || ''),
        whatsapp: numeroWhatsapp(String(t?.whatsapp || x.whatsapp || x.celular || '')),
        ciudad: String(t?.ciudad || x.ciudadAsignada || x.ciudad || ''),
        esTienda,
      }
    })
    .filter((d) => (publico.tipo === 'tiendas' ? d.esTienda : publico.tipo === 'compradores' ? !d.esTienda : true))
    .filter((d) => !publico.ciudad || d.ciudad === publico.ciudad)
}

// Números que le escribieron al bot en las últimas 24 h (a esos se les puede escribir gratis).
export async function numerosConVentanaAbierta(): Promise<Set<string>> {
  const desde = new Date(Date.now() - 23.5 * 3_600_000).toISOString()
  const snap = await getDb().collection('whatsappMensajes').where('at', '>=', desde).get().catch(() => null)
  const set = new Set<string>()
  for (const d of snap?.docs || []) {
    const n = String((d.data() as any).de || '').replace(/\D/g, '')
    if (!n) continue
    set.add(n)
    // Argentina: WhatsApp manda 549…, la cuenta puede tenerlo como 54… (o al revés).
    if (/^549\d{10}$/.test(n)) set.add(`54${n.slice(3)}`)
    if (/^54\d{10}$/.test(n)) set.add(`549${n.slice(2)}`)
  }
  return set
}

export const nombreCiudad = (id: string) => (id ? buscarCiudad(id).nombre : 'Sin ciudad')
