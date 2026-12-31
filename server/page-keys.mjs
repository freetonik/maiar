import { createHash, randomBytes } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const secret = () => randomBytes(32).toString('base64url')
const print = text => createHash('sha256').update(text).digest('hex')

// Any program on this computer can connect to Maiar and pretend to be a browser, including commands an agent runs.
// So a page also needs a key. It gets one from the link Maiar prints, and each link works once.
// The file holds only fingerprints of the keys, so reading it does not let anyone in.
export function pageKeys({ port, show, file = join(homedir(),'.cache','maiar','browsers') }) {
  const known = new Set()
  try { for (const line of readFileSync(file,'utf8').split('\n')) if (line) known.add(line) } catch { /* No browser yet. */ }
  let code = secret(), shown = false
  const link = () => {
    if (!shown) show(`http://127.0.0.1:${port}/#open=${code}`)
    shown = true
  }
  return {
    link,
    has: key => typeof key === 'string' && known.has(print(key)),
    trade(given) {
      if (typeof given !== 'string' || print(given) !== print(code)) return
      code = secret()
      shown = false
      const key = secret()
      known.add(print(key))
      try {
        mkdirSync(dirname(file),{recursive:true})
        appendFileSync(file,print(key)+'\n',{mode:0o600})
      } catch { /* The key then works until Maiar restarts. */ }
      return key
    },
  }
}
