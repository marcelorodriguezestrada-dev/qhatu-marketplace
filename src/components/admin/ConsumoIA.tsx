'use client'

import { useEffect, useState } from 'react'

// Admin → Números → "🧠 Consumo de IA": tokens y pedidos de hoy por modelo
// (Groq / Gemini), el límite de pedidos por día que informa Groq y el de
// tokens por día (referencia editable). Ver src/lib/medidorIA.ts.

type Modelo = { nombre: string; tokens: number; pedidos: number; limitados: number; limite: { pedidosDia: number | null; pedidosQuedan: number | null; tokensMinuto: number | null; at: string } | null; tokensDia: number | null; tokensDiaEsReferencia: boolean }
type Datos = { hoy: string; modelos: Modelo[]; rutas: { nombre: string; tokens: number; pedidos: number }[]; dias: { dia: string; tokens: number; pedidos: number }[]; actualizado: string | null; error?: string }

const num = (n: number) => Math.round(n).toLocaleString('es-BO')

// Para qué se usó (las rutas más comunes con nombre entendible).
const QUE_ES: Record<string, string> = {
  'api/whatsapp': 'Bot de WhatsApp',
  'api/generate-description': 'Vender → Generar descripción con IA',
  'api/productos/detectar-categoria': 'Vender → Mirar la foto',
  'api/productos': 'Revisión automática de productos nuevos',
  'api/marketing/estrategia': 'Marketing → Estrategia con IA',
  'api/marketing/guiones': 'Marketing → Guiones de video',
  'api/admin/agentes': 'Agentes → Ejecutar ahora',
  'api/agentes/cron': 'Agentes → Tareas automáticas',
  'api/admin/prospectos/prospectar': 'Captar tiendas → Agente Comercial',
  otro: 'Otros',
}

function Barra({ valor, maximo }: { valor: number; maximo: number }) {
  const pct = Math.min(100, (valor / Math.max(1, maximo)) * 100)
  const color = pct >= 90 ? 'bg-maroon' : pct >= 60 ? 'bg-amber-500' : 'bg-teal'
  return (
    <div className="h-2 rounded-full bg-panelalt border border-line overflow-hidden mt-1" role="meter" aria-valuemin={0} aria-valuemax={maximo} aria-valuenow={valor}>
      <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  )
}

export default function ConsumoIA({ password }: { password: string }) {
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState<{ modelo: string; valor: string } | null>(null)

  const cargar = () =>
    fetch('/api/admin/consumo-ia', { headers: { 'x-admin-password': password } })
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : (setDatos(d), setError(''))))
      .catch(() => setError('No se pudo cargar el consumo de IA.'))
  useEffect(() => {
    if (password) cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [password])

  async function guardarLimite() {
    if (!editando) return
    const d = await fetch('/api/admin/consumo-ia', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-password': password }, body: JSON.stringify({ modelo: editando.modelo, tokensDia: Number(editando.valor.replace(/\D/g, '')) }) }).then((r) => r.json())
    if (d.error) setError(d.error)
    setEditando(null)
    cargar()
  }

  const total = datos?.modelos.reduce((t, m) => t + m.tokens, 0) || 0
  const pedidos = datos?.modelos.reduce((t, m) => t + m.pedidos, 0) || 0

  return (
    <div className="bg-panel border border-line rounded-xl p-5 mb-5">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <div>
          <div className="font-display text-lg font-bold text-ink">🧠 Consumo de IA</div>
          <div className="font-body text-xs text-inksoft">Tokens que gastó la IA hoy (Groq y Gemini) y cuánto te queda del plan gratis.</div>
        </div>
        <button onClick={cargar} className="font-body text-xs px-3 py-1.5 rounded-lg border border-line bg-panelalt text-ink">↻ Actualizar</button>
      </div>
      {error && <div className="font-body text-sm text-maroon bg-panelalt border border-line rounded-lg p-3 my-3">{error}</div>}
      {!datos && !error && <div className="font-body text-sm text-inksoft my-3">Cargando…</div>}

      {datos && (
        <>
          <div className="my-4 flex items-baseline gap-2 flex-wrap">
            <span className="font-display text-3xl font-bold text-ink tabular-nums">{num(total)}</span>
            <span className="font-body text-sm text-inksoft">tokens hoy · {num(pedidos)} pedidos a la IA</span>
          </div>

          {datos.modelos.length === 0 ? (
            <div className="font-body text-sm text-inksoft mb-4">Todavía no se usó la IA hoy (o recién empezó a medirse).</div>
          ) : (
            <div className="grid gap-2.5 mb-4">
              {datos.modelos.map((m) => {
                const l = m.limite
                const usadosPedidos = l?.pedidosDia != null && l.pedidosQuedan != null ? l.pedidosDia - l.pedidosQuedan : null
                return (
                  <div key={m.nombre} className="border border-line rounded-lg p-3">
                    <div className="font-body text-sm font-semibold text-ink break-all">{m.nombre}</div>
                    <div className="grid gap-3 mt-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                      <div>
                        <div className="font-body text-xs text-inksoft">Tokens hoy</div>
                        <div className="font-body text-sm text-ink tabular-nums">
                          <b>{num(m.tokens)}</b>
                          {m.tokensDia ? <> de {num(m.tokensDia)} por día ({Math.round((m.tokens / m.tokensDia) * 100)}%)</> : ' · sin límite cargado'}
                        </div>
                        {m.tokensDia ? <Barra valor={m.tokens} maximo={m.tokensDia} /> : null}
                        {editando?.modelo === m.nombre ? (
                          <div className="flex gap-1.5 mt-1.5">
                            <input value={editando.valor} onChange={(e) => setEditando({ ...editando, valor: e.target.value })} className="w-28 font-body text-xs border border-line rounded-md px-2 py-1" inputMode="numeric" />
                            <button onClick={guardarLimite} className="font-body text-xs px-2 py-1 rounded-md bg-ink text-white border-none">Guardar</button>
                          </div>
                        ) : (
                          <button onClick={() => setEditando({ modelo: m.nombre, valor: String(m.tokensDia || '') })} className="font-body text-[11px] underline text-inksoft bg-transparent border-none p-0 mt-1">
                            {!m.tokensDia ? 'poner un límite por día' : m.tokensDiaEsReferencia ? 'límite de referencia · cambiar' : 'cambiar límite'}
                          </button>
                        )}
                      </div>
                      <div>
                        <div className="font-body text-xs text-inksoft">Pedidos a la IA hoy</div>
                        {l?.pedidosDia != null ? (
                          <>
                            <div className="font-body text-sm text-ink tabular-nums">
                              <b>{num(usadosPedidos ?? m.pedidos)}</b> de {num(l.pedidosDia)} por día · quedan <b>{num(l.pedidosQuedan ?? 0)}</b>
                            </div>
                            <Barra valor={usadosPedidos ?? m.pedidos} maximo={l.pedidosDia} />
                            <div className="font-body text-[10px] text-inksoft mt-1">Dato real de Groq ({new Date(l.at).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit' })}){l.tokensMinuto ? ` · máx. ${num(l.tokensMinuto)} tokens por minuto` : ''}</div>
                          </>
                        ) : (
                          <div className="font-body text-sm text-ink tabular-nums"><b>{num(m.pedidos)}</b>{m.nombre.startsWith('gemini') ? ' · Gemini no informa su límite' : ''}</div>
                        )}
                        {m.limitados > 0 && <div className="font-body text-[11px] text-maroon mt-1">⛔ {m.limitados} pedido(s) rechazados por límite</div>}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {datos.rutas.length > 0 && (
            <>
              <div className="font-body text-sm font-semibold text-ink mb-2">En qué se gastó hoy</div>
              <div className="border border-line rounded-lg mb-4">
                {datos.rutas.map((r) => (
                  <div key={r.nombre} className="flex justify-between gap-3 px-3 py-2 border-b border-line last:border-0 font-body text-sm">
                    <span className="text-ink">{QUE_ES[r.nombre] || r.nombre}</span>
                    <span className="text-inksoft tabular-nums">{num(r.tokens)} tokens · {num(r.pedidos)} pedidos</span>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="font-body text-sm font-semibold text-ink mb-2">Últimos 7 días</div>
          <table className="w-full font-body text-sm mb-2">
            <tbody>
              {datos.dias.map((d) => (
                <tr key={d.dia} className="border-b border-line last:border-0">
                  <td className="py-1.5 pr-2 text-inksoft">{d.dia === datos.hoy ? 'Hoy' : d.dia}</td>
                  <td className="py-1.5 px-2 text-right tabular-nums text-ink">{d.tokens ? `${num(d.tokens)} tokens` : '—'}</td>
                  <td className="py-1.5 pl-2 text-right tabular-nums text-inksoft">{d.pedidos ? `${num(d.pedidos)} pedidos` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="font-body text-[11px] text-inksoft">
            El límite de <b>pedidos por día</b> lo informa Groq en cada respuesta (es exacto). El de <b>tokens por día</b> es una referencia del plan gratis: confirmalo en{' '}
            <a href="https://console.groq.com/settings/limits" target="_blank" rel="noreferrer" className="underline">console.groq.com → Limits</a> y cambialo si es distinto. Los números de hoy pueden tardar ~30 s en aparecer.
          </div>
        </>
      )}
    </div>
  )
}
