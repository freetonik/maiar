import type { Asset } from './graph.ts'

function decode(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Cannot read this image.'))
    image.src = url
  })
}

function draw(image: HTMLImageElement, width: number, height: number, limit: number, type: string) {
  const scale = Math.min(1,limit/Math.max(width,height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1,Math.round(width*scale))
  canvas.height = Math.max(1,Math.round(height*scale))
  canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)
  return { url:canvas.toDataURL(type,.92), width:canvas.width, height:canvas.height }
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

const accepted = /^image\/(png|jpeg|webp|gif)$/
export async function agentImages(files: Asset[] = []) {
  // Maiar's server takes 20 MB of images in one request.
  const limit = Math.min(4e6,18e6/files.length)
  return Promise.all(files.map(async file => {
    let { url, type } = file
    const bytes = url.length*.75
    if (!accepted.test(type) || bytes > limit || Math.max(file.width ?? 0,file.height ?? 0) > 2000) {
      const image = await decode(url)
      const size = [image.naturalWidth || 1280,image.naturalHeight || 960,2000] as const
      type = bytes > limit ? 'image/jpeg' : 'image/png'
      url = draw(image,...size,type).url
      if (url.length*.75 > limit && type === 'image/png') url = draw(image,...size,type = 'image/jpeg').url
    }
    return { name:file.name, type, data:url.slice(url.indexOf(',')+1) }
  }))
}
