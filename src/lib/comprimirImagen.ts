// Achica una foto en el navegador antes de subirla (WebP, o JPG si no hay WebP).
// Devuelve null si no pudo (se sube la original).
export async function comprimirImagen(file: File, maxDim = 1200, calidad = 0.8): Promise<File | null> {
  try {
    const img = document.createElement('img')
    img.src = URL.createObjectURL(file)
    await new Promise((ok, mal) => { img.onload = ok; img.onerror = mal })
    const escala = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * escala)
    canvas.height = Math.round(img.naturalHeight * escala)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(img.src)
    const blob =
      (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/webp', calidad))) ||
      (await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', calidad)))
    return blob ? new File([blob], file.name.replace(/\.\w+$/, blob.type === 'image/webp' ? '.webp' : '.jpg'), { type: blob.type }) : null
  } catch {
    return null
  }
}
