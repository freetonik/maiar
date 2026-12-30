import { Buffer } from 'node:buffer'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, sep } from 'node:path'

const extensions = new Map([
  ['image/png','png'],['image/jpeg','jpg'],['image/webp','webp'],['image/gif','gif'],
])
const maxCount = 8
const maxImage = 10*1024*1024
const maxTotal = 2*maxImage
export const encodedImageLimit = 4*(Math.ceil(maxTotal/3)+maxCount-1)
export const imageTotalError = 'Images must total 20 MB or less.'

export function imageDataLength(images) {
  if (!Array.isArray(images)) return 0
  return images.reduce((length,image) => length + (typeof image?.data === 'string' ? image.data.length : 0),0)
}

export function validateImages(images) {
  if (images === undefined) return
  if (!Array.isArray(images)) throw new Error('Images must be an array.')
  if (images.length > maxCount) throw new Error('Attach at most 8 images.')
  let total = 0
  for (const image of images) {
    if (typeof image?.name !== 'string' || !image.name.trim()) throw new Error('Each image must have a name.')
    if (!extensions.has(image.type)) throw new Error('Images must be PNG, JPEG, WebP, or GIF.')
    const data = image.data
    if (typeof data !== 'string' || !data || data.length % 4) {
      throw new Error('Each image must contain valid base64 without a data URL prefix.')
    }
    const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
    const payload = data.slice(0,data.length-padding)
    if (/[^A-Za-z0-9+/]/.test(payload) || padding === 2 && !/[AQgw]$/.test(payload) ||
      padding === 1 && !/[AEIMQUYcgkosw048]$/.test(payload)) {
      throw new Error('Each image must contain valid base64 without a data URL prefix.')
    }
    const size = data.length/4*3-padding
    if (size > maxImage) throw new Error('Each image must be 10 MB or less.')
    total += size
    if (total > maxTotal) throw new Error(imageTotalError)
  }
}

// Classify a request that hit the raw cap using only its retained JSON prefix.
export function oversizedImageBody(body,contextLimit) {
  const tokens = /["{}[\]:,]|[^\s"{}[\]:,]+/g
  const stringEnd = /["\\]/g
  let depth = 0, imageArray = false, key, value, imageChars = 0
  for (let match; (match = tokens.exec(body));) {
    const token = match[0]
    if (token === '"') {
      const start = tokens.lastIndex
      stringEnd.lastIndex = start
      let end
      while ((end = stringEnd.exec(body))?.[0] === '\\') stringEnd.lastIndex++
      tokens.lastIndex = end ? stringEnd.lastIndex : body.length
      const length = (end?.index ?? body.length) - start
      if (depth === 3 && imageArray && value === 'data') imageChars += length
      key = undefined
      if ((depth === 1 || depth === 3 && imageArray) && length <= 36 && end) {
        try { key = JSON.parse(body.slice(start-1,tokens.lastIndex)) } catch { key = undefined }
      }
    } else if (token === ':') {
      value = key
      continue
    } else {
      if (token === '[' && depth === 1 && value === 'images') imageArray = true
      if (token === '{' || token === '[') depth++
      if (token === '}' || token === ']') {
        depth--
        if (depth === 1) imageArray = false
      }
      key = undefined
    }
    value = undefined
  }
  return body.length - imageChars <= contextLimit
}

async function imageDirectory(cwd) {
  const checkout = await realpath(cwd)
  for (const candidate of new Set([tmpdir(),'/tmp','/var/tmp'])) {
    const base = await realpath(candidate).catch(() => undefined)
    if (!base || base.includes(',')) continue
    const path = relative(checkout,base)
    if (path === '..' || path.startsWith('..'+sep) || isAbsolute(path)) return mkdtemp(join(base,'maiar-images-'))
  }
  throw new Error('Cannot create a temporary image directory outside the checkout.')
}

export async function withImages(images,cwd,signal,run) {
  const dir = await imageDirectory(cwd)
  try {
    const attachments = []
    for (const {type,data} of images) {
      signal?.throwIfAborted()
      const path = join(dir,`image-${attachments.length+1}.${extensions.get(type)}`)
      await writeFile(path,Buffer.from(data,'base64'),{mode:0o600,flag:'wx'})
      attachments.push({path,type})
    }
    return await run(attachments)
  } finally { await rm(dir,{recursive:true,force:true}) }
}
