'use client'

import { useEffect, useState } from 'react'
import { buscarCiudad } from '@/data/ciudades'

// Admin → Personas → "📢 Comunicados": avisos de capacitaciones,
// inauguraciones y novedades a los usuarios (ver /api/admin/comunicados).

type Datos = { tipo: string; titulo: string; fecha: string; hora: string; lugar: string; link: string; mensaje: string }
type Resumen = { total: number; conEmail: number; conWhatsapp: number; conBot: number; lista: { uid: string; email: string | null; nombre: string; tienda: string; whatsapp: string; ciudad: string; bot: boolean }[] }
type Manual = { uid: string; nombre: string; tienda: string; whatsapp: string; texto: string }

const TIPOS = [
  { id: 'capacitacion', label: '🎓 Capacitación' },
  { id: 'inauguracion', label: '🎉 Inauguración' },
  { id: 'aviso', label: '📢 Aviso' },
  { id: 'saludo', label: '🥂 Saludo / Fiestas' },
]

// Saludos listos (se pueden editar antes de mandar). En nov/dic el "año nuevo" es el que viene.
const ANIO_NUEVO = new Date().getMonth() >= 10 ? new Date().getFullYear() + 1 : new Date().getFullYear()
const SALUDOS = [
  { id: 'anio', label: '🎆 Feliz Año', titulo: '¡Feliz Año Nuevo! 🎆', mensaje: `Desde Clasi Click te deseamos un feliz ${ANIO_NUEVO} lleno de salud, alegría y muchas ventas 🙌\n\nGracias por ser parte de nuestra comunidad este año. ¡Vamos por un año nuevo con más clientes y más oportunidades para todos! 🥂` },
  { id: 'navidad', label: '🎄 Navidad', titulo: '¡Feliz Navidad! 🎄', mensaje: 'Te deseamos una Navidad llena de paz y alegría junto a los tuyos ❤️\n\nGracias por elegir Clasi Click. ¡Felices fiestas!' },
  { id: 'madre', label: '💐 Día de la Madre', titulo: '¡Feliz Día de la Madre! 💐', mensaje: 'Un saludo enorme a todas las mamás de nuestra comunidad. ¡Que tengan un día hermoso! 💐' },
  { id: 'gracias', label: '🙏 Agradecimiento', titulo: '¡Gracias por ser parte de Clasi Click! 🙏', mensaje: 'Queríamos agradecerte por confiar en nosotros. Cada compra y cada producto publicado hace crecer el comercio de nuestra ciudad 💪' },
]
const VACIO: Datos = { tipo: 'capacitacion', titulo: '', fecha: '', hora: '', lugar: '', link: '', mensaje: '' }

// Lo mismo que arma el servidor (para la vista previa).
function vistaPrevia(d: Datos) {
  const emoji = TIPOS.find((t) => t.id === d.tipo)?.label.split(' ')[0] || '📢'
  if (d.tipo === 'saludo') return [`${emoji} *${d.titulo || 'Título'}*`, '\nHola María 👋', d.mensaje ? `\n${d.mensaje}` : '', '', d.link ? `🔗 ${d.link}` : '', '', '— Clasi Click'].join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(d.fecha) ? new Date(`${d.fecha}T12:00:00Z`).toLocaleDateString('es-BO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : ''
  return [
    `${emoji} *${d.titulo || 'Título'}*`,
    '\nHola María 👋',
    d.mensaje ? `\n${d.mensaje}` : '',
    '',
    fecha ? `📅 ${fecha}${d.hora ? ` · ${d.hora} h` : ''}` : d.hora ? `🕐 ${d.hora} h` : '',
    d.lugar ? `📍 ${d.lugar}` : '',
    d.link ? `🔗 ${d.link}` : '',
    '',
    '— Clasi Click',
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

export default function Comunicados({ password }: { password: string }) {
  const [d, setD] = useState<Datos>(VACIO)
  const [publico, setPublico] = useState({ tipo: '', ciudad: '' })
  const [canales, setCanales] = useState({ app: true, email: true, bot: true })
  const [resumen, setResumen] = useState<Resumen | null>(null)
  const [historial, setHistorial] = useState<any[]>([])
  const [emailConfigurado, setEmailConfigurado] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const [resultado, setResultado] = useState<any>(null)
  const [manual, setManual] = useState<Manual[]>([])
  const [mandados, setMandados] = useState<Set<string>>(new Set())

  const h = { 'x-admin-password': password }
  const post = (body: any) => fetch('/api/admin/comunicados', { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json())

  const cargarHistorial = () =>
    fetch('/api/admin/comunicados', { headers: h }).then((r) => r.json()).then((x) => { setHistorial(x.comunicados || []); setEmailConfigurado(x.emailConfigurado !== false) }).catch(() => {})
  useEffect(() => {
    if (password) cargarHistorial()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [password])

  // A quiénes les llegaría (se recalcula al cambiar el público).
  useEffect(() => {
    if (!password) return
    setResumen(null)
    post({ accion: 'destinatarios', publico }).then((x) => (x.error ? setError(x.error) : setResumen(x))).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [password, publico.tipo, publico.ciudad])

  async function enviar() {
    if (!d.titulo.trim()) return setError('Poné un título.')
    if (!confirm(`¿Enviar "${d.titulo}" a ${resumen?.total ?? '?'} usuario(s)?`)) return
    setEnviando(true)
    setError('')
    try {
      const x = await post({ accion: 'enviar', comunicado: d, publico, canales })
      if (x.error) return setError(x.error)
      setResultado(x.resultado)
      setManual(x.manual || [])
      setMandados(new Set())
      cargarHistorial()
    } finally {
      setEnviando(false)
    }
  }

  const ciudades = Array.from(new Set((resumen?.lista || []).map((x) => x.ciudad).filter(Boolean)))
  const campo = 'w-full px-3 py-2 rounded-lg border border-line font-body text-sm bg-panel'

  return (
    <div className="grid gap-5">
      <div className="bg-panel border border-line rounded-xl p-5">
        <div className="font-display text-lg font-bold text-ink">📢 Comunicados</div>
        <div className="font-body text-xs text-inksoft mb-4">Avisá a tus usuarios de capacitaciones, inauguraciones o novedades por la app, email y WhatsApp.</div>

        <div className="font-body text-xs font-semibold text-ink mb-1.5">1. ¿Qué querés comunicar?</div>
        <div className="flex flex-wrap gap-1.5 mb-3">
          {TIPOS.map((t) => (
            <button key={t.id} type="button" onClick={() => setD({ ...d, tipo: t.id })} className={`px-3 py-1.5 rounded-lg border font-body text-sm ${d.tipo === t.id ? 'border-ink bg-ink text-white' : 'border-line bg-panel text-ink'}`}>{t.label}</button>
          ))}
        </div>
        {d.tipo === 'saludo' && (
          <div className="bg-tealsoft border border-teal rounded-lg p-3 mb-3">
            <div className="font-body text-xs font-semibold text-teal mb-1.5">Elegí un saludo listo (después lo podés cambiar):</div>
            <div className="flex flex-wrap gap-1.5">
              {SALUDOS.map((s) => (
                <button key={s.id} type="button" onClick={() => setD({ ...d, titulo: s.titulo, mensaje: s.mensaje, fecha: '', hora: '', lugar: '' })} className={`px-3 py-1.5 rounded-lg border font-body text-sm ${d.titulo === s.titulo ? 'border-teal bg-teal text-white' : 'border-line bg-panel text-ink'}`}>{s.label}</button>
              ))}
            </div>
          </div>
        )}
        <input value={d.titulo} onChange={(e) => setD({ ...d, titulo: e.target.value })} placeholder="Título (ej. Capacitación: cómo vender más por WhatsApp)" className={`${campo} mb-2`} />
        <textarea value={d.mensaje} onChange={(e) => setD({ ...d, mensaje: e.target.value })} placeholder="Mensaje (qué es, para quién, qué van a aprender, si hay que inscribirse…)" className={`${campo} min-h-[90px] mb-2`} />
        {d.tipo !== 'saludo' && (
        <>
        <div className="grid gap-2 mb-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <label className="font-body text-[11px] text-inksoft">Fecha<input type="date" value={d.fecha} onChange={(e) => setD({ ...d, fecha: e.target.value })} className={campo} /></label>
          <label className="font-body text-[11px] text-inksoft">Hora<input type="time" value={d.hora} onChange={(e) => setD({ ...d, hora: e.target.value })} className={campo} /></label>
        </div>
        <input value={d.lugar} onChange={(e) => setD({ ...d, lugar: e.target.value })} placeholder="Lugar (ej. Calle Bolívar 123, Potosí) — opcional" className={`${campo} mb-2`} />
        </>
        )}
        <input value={d.link} onChange={(e) => setD({ ...d, link: e.target.value })} placeholder="Link (Zoom, Meet, inscripción, ubicación…) — opcional" className={`${campo} mb-4`} />

        <div className="font-body text-xs font-semibold text-ink mb-1.5">2. ¿A quién?</div>
        <div className="flex flex-wrap gap-2 mb-1">
          <select value={publico.tipo} onChange={(e) => setPublico({ ...publico, tipo: e.target.value })} className="px-2 py-1.5 rounded-md border border-line font-body text-sm bg-panel">
            <option value="">Todos los usuarios</option>
            <option value="tiendas">🏪 Solo tiendas</option>
            <option value="compradores">🛒 Solo compradores</option>
          </select>
          <select value={publico.ciudad} onChange={(e) => setPublico({ ...publico, ciudad: e.target.value })} className="px-2 py-1.5 rounded-md border border-line font-body text-sm bg-panel">
            <option value="">📍 Todas las ciudades</option>
            {(publico.ciudad && !ciudades.includes(publico.ciudad) ? [...ciudades, publico.ciudad] : ciudades).map((c) => <option key={c} value={c}>{buscarCiudad(c).nombre}</option>)}
          </select>
        </div>
        <div className="font-body text-xs text-inksoft mb-4">
          {resumen ? <>👥 <b>{resumen.total}</b> usuario(s) · ✉️ {resumen.conEmail} con email · 📱 {resumen.conWhatsapp} con WhatsApp · 📲 {resumen.conBot} le escribieron al bot en las últimas 24 h</> : 'Calculando…'}
        </div>

        <div className="font-body text-xs font-semibold text-ink mb-1.5">3. ¿Por dónde?</div>
        <div className="grid gap-1.5 mb-4">
          {[
            { id: 'app', t: '🔔 Aviso en la app (campanita)', a: 'Gratis. Lo ven al entrar a Clasi Click.' },
            { id: 'email', t: '✉️ Email', a: emailConfigurado ? 'Gratis hasta 100 por día (Resend).' : '⚠️ Falta configurar RESEND_API_KEY en Vercel: no se va a mandar.' },
            { id: 'bot', t: '📲 WhatsApp automático por el bot', a: `Gratis, pero WhatsApp solo permite escribirle primero a quien le escribió al bot en las últimas 24 h (${resumen?.conBot ?? 0} ahora). Al resto se lo mandás vos con un toque (abajo).` },
          ].map((x) => (
            <label key={x.id} className="flex items-start gap-2 px-3 py-2 rounded-lg border border-line bg-panelalt cursor-pointer">
              <input type="checkbox" className="mt-1" checked={(canales as any)[x.id]} onChange={(e) => setCanales({ ...canales, [x.id]: e.target.checked })} />
              <span className="font-body text-sm text-ink">{x.t}<span className="block text-[11px] text-inksoft">{x.a}</span></span>
            </label>
          ))}
        </div>

        <div className="font-body text-xs font-semibold text-ink mb-1.5">Así se ve en WhatsApp</div>
        <div className="font-body text-sm text-ink bg-[#E7FFDB] border border-line rounded-lg px-3 py-2.5 mb-4 whitespace-pre-line max-w-md">{vistaPrevia(d)}</div>

        {error && <div className="font-body text-sm text-maroon mb-3">{error}</div>}
        <button type="button" onClick={enviar} disabled={enviando || !d.titulo.trim() || !resumen?.total} className="w-full py-2.5 rounded-lg border-none bg-maroon text-white font-body text-sm font-semibold disabled:opacity-50">
          {enviando ? 'Enviando…' : `📢 Enviar a ${resumen?.total ?? '…'} usuario(s)`}
        </button>
      </div>

      {resultado && (
        <div className="bg-panel border border-teal rounded-xl p-5">
          <div className="font-body text-sm font-semibold text-ink mb-1">✅ Comunicado enviado</div>
          <div className="font-body text-sm text-ink">
            🔔 {resultado.app} en la app · ✉️ {resultado.emailSinConfigurar ? 'email sin configurar' : `${resultado.email} emails${resultado.emailErrores ? ` (${resultado.emailErrores} con error)` : ''}`} · 📲 {resultado.bot} por el bot
          </div>
          {manual.length > 0 && (
            <>
              <div className="font-body text-sm font-semibold text-ink mt-4 mb-1">📱 Mandalo a mano a los demás ({mandados.size}/{manual.length})</div>
              <div className="font-body text-[11px] text-inksoft mb-2">Tocá &quot;Enviar&quot;: se abre tu WhatsApp con el mensaje listo. Queda tildado para que sepas a quién ya le mandaste.</div>
              <div className="border border-line rounded-lg max-h-96 overflow-y-auto">
                {manual.map((m) => (
                  <div key={m.uid} className={`flex items-center gap-2 px-3 py-2 border-b border-line last:border-0 ${mandados.has(m.uid) ? 'opacity-50' : ''}`}>
                    <div className="flex-1 min-w-0 font-body text-sm text-ink truncate">{mandados.has(m.uid) ? '✓ ' : ''}{m.tienda || m.nombre || `+${m.whatsapp}`} <span className="text-[11px] text-inksoft">+{m.whatsapp}</span></div>
                    <a
                      href={`https://wa.me/${m.whatsapp}?text=${encodeURIComponent(m.texto)}`}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => setMandados((s) => new Set(s).add(m.uid))}
                      className="shrink-0 px-3 py-1.5 rounded-md bg-[#25D366] text-white font-body text-xs font-semibold no-underline"
                    >
                      Enviar
                    </a>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {historial.length > 0 && (
        <div className="bg-panel border border-line rounded-xl p-5">
          <div className="font-body text-sm font-semibold text-ink mb-2">Enviados</div>
          {historial.map((c) => (
            <div key={c.id} className="font-body text-xs border-b border-line last:border-0 py-2">
              <div className="text-ink"><b>{c.titulo}</b> <span className="text-inksoft">· {new Date(c.createdAt).toLocaleString('es-BO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>
              <div className="text-inksoft">
                {c.destinatarios} usuario(s){c.publico?.tipo ? ` · ${c.publico.tipo === 'tiendas' ? 'tiendas' : 'compradores'}` : ''}{c.publico?.ciudad ? ` · ${buscarCiudad(c.publico.ciudad).nombre}` : ''} · 🔔 {c.resultado?.app || 0} · ✉️ {c.resultado?.email || 0} · 📲 {c.resultado?.bot || 0}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
