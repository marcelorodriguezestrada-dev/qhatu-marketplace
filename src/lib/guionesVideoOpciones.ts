// Opciones de los guiones de video (las usan la pantalla de Vender y el servidor).

export const ESTILOS_VIDEO = [
  { id: 'mostrar', label: '👀 Mostrar el producto', ayuda: 'Detalles de cerca, cómo se ve puesto o en uso' },
  { id: 'antes-despues', label: '✨ Antes y después', ayuda: 'El problema y cómo lo resuelve' },
  { id: 'tendencia', label: '🔥 Tendencia / audio viral', ayuda: 'Formato de moda con transiciones rápidas' },
  { id: 'detras', label: '🎥 Detrás de escena', ayuda: 'Cómo preparás los pedidos, tu local' },
  { id: 'unboxing', label: '📦 Unboxing', ayuda: 'Abrir el paquete como lo recibe el cliente' },
  { id: 'precio', label: '💸 Adiviná el precio', ayuda: 'Juego con el precio al final' },
] as const

export const REDES_VIDEO = ['TikTok', 'Instagram Reels', 'YouTube Shorts', 'Estado de WhatsApp'] as const
