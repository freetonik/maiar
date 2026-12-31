import type { Asset } from './graph.ts'
import { fileName, type Output } from './outputs.ts'

function decode(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Cannot read this image.'))
    image.src = url
  })
}

function draw(image: HTMLImageElement, width: number, height: number, limit: number, type: string, marks?: HTMLImageElement) {
  const scale = Math.min(1,limit/Math.max(width,height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1,Math.round(width*scale))
  canvas.height = Math.max(1,Math.round(height*scale))
  for (const layer of marks ? [image,marks] : [image]) canvas.getContext('2d')!.drawImage(layer,0,0,canvas.width,canvas.height)
  return { url:canvas.toDataURL(type,.92), width:canvas.width, height:canvas.height }
}

// What was drawn on an image, as a transparent picture of the same size.
export function marksUrl({ marks, width, height }: Asset) {
  return marks && 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${marks}</svg>`)
}

// Store the proportions so an image has its final size on the first frame.
// Very large images are reduced once, here, to keep the canvas and its saves fast.
export async function measured(file: Asset): Promise<Asset> {
  if (!file.type.startsWith('image/')) return file
  const image = await decode(file.url).catch(() => undefined)
  if (!image) return file
  const width = image.naturalWidth || 640, height = image.naturalHeight || 480
  if (Math.max(width,height) <= 2600 || !/png|jpeg|webp/.test(file.type)) return { ...file, width, height }
  return { ...file, ...draw(image,width,height,2600,file.type) }
}

type Made = Output & { type?: string; data?: string }
// What a run made. The browser decides what is a picture. The rest is listed by name.
export async function sortOutputs(made: Made[] = []) {
  const images: Asset[] = [], others: Output[] = []
  for (const { path, size, type, data } of made) {
    const image = data ? await measured({ name:fileName(path), path, type:type!, url:`data:${type};base64,${data}` }) : undefined
    if (image?.width) images.push(image)
    else others.push({ path, size })
  }
  return { images, others }
}

const accepted = /^image\/(png|jpeg|webp|gif)$/
export async function agentImages(files: Asset[] = []) {
  // Maiar's server takes 20 MB of images in one request.
  const limit = Math.min(4e6,18e6/files.length)
  return Promise.all(files.map(async file => {
    let { url, type } = file
    const bytes = url.length*.75, drawn = marksUrl(file)
    if (drawn || !accepted.test(type) || bytes > limit || Math.max(file.width ?? 0,file.height ?? 0) > 2000) {
      const [image,marks] = await Promise.all([decode(url),drawn ? decode(drawn) : undefined])
      const size = [image.naturalWidth || 1280,image.naturalHeight || 960,2000] as const
      type = bytes > limit ? 'image/jpeg' : 'image/png'
      url = draw(image,...size,type,marks).url
      if (url.length*.75 > limit && type === 'image/png') url = draw(image,...size,type = 'image/jpeg',marks).url
    }
    return { name:file.name, type, data:url.slice(url.indexOf(',')+1) }
  }))
}
