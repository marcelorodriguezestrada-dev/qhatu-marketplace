// Qué se puede publicar en Vender → Publicar (pestañas como Mercado Libre):
// productos, vehículos e inmuebles son "productos" con su categoría propia
// (Autos, Motos y Otros / Inmuebles, del árbol de categorías) y sus datos
// (marca, año, km… / operación, m², dormitorios…) en `atributos`. Vehículos
// e inmuebles no se compran con carrito: el comprador CONTACTA al vendedor.
// Los servicios tienen su propio registro (/publicar-servicio).

export type TipoPublicacion = 'productos' | 'vehiculos' | 'inmuebles'

export const CATEGORIA_DE_TIPO: Record<Exclude<TipoPublicacion, 'productos'>, string> = {
  vehiculos: 'autos-motos-y-otros',
  inmuebles: 'inmuebles',
}

// Rubros que se venden "por contacto" (sin carrito ni compra directa).
export const esSoloContacto = (rubro: string | null | undefined) => /^(autos-motos-y-otros|inmuebles)(-|$)/.test(String(rubro || ''))

export type CampoAtributo = { id: string; label: string; tipo: 'texto' | 'numero' | 'opciones'; opciones?: string[]; ej?: string; sufijo?: string }

export const CAMPOS_VEHICULO: CampoAtributo[] = [
  { id: 'marca', label: 'Marca', tipo: 'texto', ej: 'Toyota' },
  { id: 'modelo', label: 'Modelo', tipo: 'texto', ej: 'Corolla' },
  { id: 'anio', label: 'Año', tipo: 'numero', ej: '2015' },
  { id: 'km', label: 'Kilómetros', tipo: 'numero', ej: '85000', sufijo: 'km' },
  { id: 'combustible', label: 'Combustible', tipo: 'opciones', opciones: ['Gasolina', 'Diésel', 'GNV', 'Híbrido', 'Eléctrico'] },
  { id: 'transmision', label: 'Transmisión', tipo: 'opciones', opciones: ['Manual', 'Automática'] },
  { id: 'color', label: 'Color', tipo: 'texto', ej: 'Blanco' },
]

export const CAMPOS_INMUEBLE: CampoAtributo[] = [
  { id: 'superficie', label: 'Superficie', tipo: 'numero', ej: '120', sufijo: 'm²' },
  { id: 'dormitorios', label: 'Dormitorios', tipo: 'numero', ej: '3' },
  { id: 'banos', label: 'Baños', tipo: 'numero', ej: '2' },
  { id: 'zona', label: 'Zona o barrio', tipo: 'texto', ej: 'Zona Central' },
]

export const OPERACIONES_INMUEBLE = ['Venta', 'Alquiler', 'Anticrético'] as const

// Etiqueta legible de un atributo guardado (para la ficha del producto).
const TODOS = [...CAMPOS_VEHICULO, ...CAMPOS_INMUEBLE, { id: 'operacion', label: 'Operación', tipo: 'texto' } as CampoAtributo]
export function filasAtributos(atributos: Record<string, unknown> | null | undefined): { label: string; valor: string }[] {
  if (!atributos || typeof atributos !== 'object') return []
  return TODOS.filter((c) => atributos[c.id] !== undefined && atributos[c.id] !== '' && atributos[c.id] !== null).map((c) => {
    const v = atributos[c.id]
    const texto = typeof v === 'number' ? v.toLocaleString('es-BO') : String(v)
    return { label: c.label, valor: c.sufijo ? `${texto} ${c.sufijo}` : texto }
  })
}

// Para el servidor: solo campos conocidos, texto corto o número.
export function sanearAtributos(x: unknown): Record<string, string | number> | null {
  if (!x || typeof x !== 'object') return null
  const out: Record<string, string | number> = {}
  for (const c of TODOS) {
    const v = (x as any)[c.id]
    if (v === undefined || v === null || v === '') continue
    if (c.tipo === 'numero') {
      const n = Number(String(v).replace(/[^\d.]/g, ''))
      if (Number.isFinite(n) && n >= 0) out[c.id] = n
    } else out[c.id] = String(v).trim().slice(0, 60)
  }
  return Object.keys(out).length ? out : null
}
