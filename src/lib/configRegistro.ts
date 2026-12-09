import { getDb } from '@/lib/firebaseAdmin'
import { enCache, olvidarCache } from '@/lib/cacheLecturas'

// Cómo se registra la gente (Admin → Usuarios → "🔐 Registro"), en
// config/registro:
// - verificarEmail: pedir el código que llega por mail antes de dejar usar
//   la cuenta. Apagado = registro simple: email + WhatsApp + contraseña y listo.
// - conGoogle: mostrar el botón "Continuar con Google".
export type ConfigRegistro = { verificarEmail: boolean; conGoogle: boolean }

export const REGISTRO_POR_DEFECTO: ConfigRegistro = { verificarEmail: true, conGoogle: true }

export function leerConfigRegistro(): Promise<ConfigRegistro> {
  return enCache('configRegistro', 60_000, async () => {
    const d = (await getDb().collection('config').doc('registro').get()).data() || {}
    return {
      verificarEmail: typeof d.verificarEmail === 'boolean' ? d.verificarEmail : REGISTRO_POR_DEFECTO.verificarEmail,
      conGoogle: typeof d.conGoogle === 'boolean' ? d.conGoogle : REGISTRO_POR_DEFECTO.conGoogle,
    }
  }).catch(() => REGISTRO_POR_DEFECTO)
}

export async function guardarConfigRegistro(cambios: Partial<ConfigRegistro>) {
  await getDb().collection('config').doc('registro').set({ ...cambios, updatedAt: new Date().toISOString() }, { merge: true })
  olvidarCache('configRegistro')
  return leerConfigRegistro()
}
