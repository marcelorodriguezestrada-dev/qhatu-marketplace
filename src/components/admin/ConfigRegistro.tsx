'use client'

import { useEffect, useState } from 'react'

// Admin → Usuarios → "🔐 Registro": cómo se crea una cuenta en /login
// (ver src/lib/configRegistro.ts).
type Config = { verificarEmail: boolean; conGoogle: boolean }

export default function ConfigRegistro({ password }: { password: string }) {
  const [config, setConfig] = useState<Config | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!password) return
    fetch('/api/admin/config-registro', { headers: { 'x-admin-password': password } })
      .then((r) => r.json())
      .then((d) => (d.error ? setError(d.error) : setConfig(d)))
      .catch(() => setError('No se pudo leer la configuración.'))
  }, [password])

  async function cambiar(c: Partial<Config>) {
    setGuardando(true)
    setError('')
    try {
      const d = await fetch('/api/admin/config-registro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-password': password },
        body: JSON.stringify(c),
      }).then((r) => r.json())
      if (d.error) setError(d.error)
      else setConfig(d)
    } finally {
      setGuardando(false)
    }
  }

  const opcion = (id: keyof Config, titulo: string, si: string, no: string) => (
    <label className="flex items-start gap-3 py-2.5 border-b border-line last:border-0 cursor-pointer">
      <input type="checkbox" className="mt-1" checked={!!config?.[id]} disabled={!config || guardando} onChange={(e) => cambiar({ [id]: e.target.checked })} />
      <span className="font-body text-sm text-ink">
        <b>{titulo}</b>
        <span className="block text-xs text-inksoft">{config?.[id] ? si : no}</span>
      </span>
    </label>
  )

  return (
    <div className="bg-panel border border-line rounded-xl p-5 mb-5">
      <div className="font-display text-base font-bold text-ink">🔐 Registro de cuentas nuevas</div>
      <div className="font-body text-xs text-inksoft mb-2">
        Siempre se pide <b>email, WhatsApp y contraseña</b>. Elegí si además se confirma el email con un código.
      </div>
      {error && <div className="font-body text-xs text-maroon mb-2">{error}</div>}
      {opcion(
        'verificarEmail',
        'Pedir código de verificación por mail',
        'Activado: después de registrarse le llega un código al mail y tiene que escribirlo para usar la cuenta.',
        'Apagado (registro simple): con email, WhatsApp y contraseña ya puede comprar y vender. Las cuentas que habían quedado esperando el código también quedan habilitadas.'
      )}
      {opcion('conGoogle', 'Mostrar "Continuar con Google"', 'Activado: puede entrar con su cuenta de Google (después se le pide el WhatsApp).', 'Apagado: solo email y contraseña.')}
      <div className="font-body text-[11px] text-inksoft mt-2">Los cambios se ven en el sitio en hasta 1 minuto.</div>
    </div>
  )
}
