// Qué datos extra tiene sentido pedir según el tipo de producto, para no
// marear al vendedor: talles solo en ropa y calzado, colores donde el color
// importa, "para quién" en lo que se usa puesto. Lo usa Vender (src/app/vender).

export type TipoTalle = 'ropa' | 'calzado' | 'ninos' | null

const sinTildes = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// Categorías donde el color suele importar al comprar.
const CON_COLOR = ['ropa', 'hogar', 'celulares-y-telefonos', 'joyas-y-relojes', 'deportes-y-fitness', 'accesorios-para-vehiculos', 'arte-libreria-y-merceria', 'souvenirs-cotillon-y-fiestas', 'belleza-y-cuidado-personal', 'mascotas']

export function variantesDeProducto(categoriaId: string, rubroId: string, rubroLabel = '') {
  // Sin el prefijo de la categoría ("ropa-accesorios-de-moda-lentes" no es ropa).
  const texto = sinTildes(`${rubroId.startsWith(`${categoriaId}-`) ? rubroId.slice(categoriaId.length + 1) : rubroId} ${rubroLabel}`)
  const esBebe = categoriaId === 'bebes' || /bebe/.test(texto)
  const esCalzado = /calzado|zapat|zapatill|sandalia|ojota|bota|botin|mocasin|pantufla|chancla/.test(texto)
  const esRopa =
    (categoriaId === 'ropa' && !/accesorios-de-moda|carteras|bolso|mochila|billetera|cinturon|lente|gorra|sombrero/.test(texto)) ||
    /ropa|chompa|abrigo|campera|pantalon|jean|polera|remera|camisa|vestido|pijama|buzo|short|calza|enterito|body/.test(texto)
  const talles: TipoTalle = esCalzado ? (esBebe ? 'ninos' : 'calzado') : esRopa ? (esBebe ? 'ninos' : 'ropa') : null
  return {
    talles,
    colores: !!talles || CON_COLOR.includes(categoriaId),
    // "Mujer / Hombre / Niños / Unisex" solo para lo que se usa puesto.
    publico: !!talles || ['ropa', 'joyas-y-relojes', 'belleza-y-cuidado-personal'].includes(categoriaId),
  }
}

// Opciones rápidas (se tocan para marcar/desmarcar; igual se puede escribir otro).
export const TALLES_RAPIDOS: Record<Exclude<TipoTalle, null>, string[]> = {
  ropa: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Único'],
  calzado: ['34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44'],
  ninos: ['RN', '3m', '6m', '9m', '12m', '18m', '2', '4', '6', '8', '10', '12', '14', '16'],
}

export const COLORES_RAPIDOS = ['Negro', 'Blanco', 'Gris', 'Azul', 'Rojo', 'Rosa', 'Verde', 'Amarillo', 'Beige', 'Marrón', 'Celeste', 'Lila']
