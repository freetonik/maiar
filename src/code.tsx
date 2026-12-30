import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Check, Copy } from 'lucide-react'
import hljs from 'highlight.js/lib/common'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import './viewer.css'

hljs.registerLanguage('dockerfile', dockerfile)

const ALIASES: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  vue: 'xml', svelte: 'xml', html: 'xml', htm: 'xml', svg: 'xml',
  yml: 'yaml', sh: 'bash', zsh: 'bash', shell: 'bash',
  h: 'c', hpp: 'cpp', hh: 'cpp', hxx: 'cpp', cc: 'cpp', cxx: 'cpp',
  rs: 'rust', py: 'python', rb: 'ruby', toml: 'ini',
  md: 'markdown', mdx: 'markdown', mk: 'makefile', dockerfile: 'dockerfile',
  jsonc: 'json', cs: 'csharp', kt: 'kotlin', pl: 'perl',
}

const DOTFILES: Record<string, string> = {
  '.bashrc': 'bash', '.zshrc': 'bash', '.bash_profile': 'bash', '.zprofile': 'bash', '.profile': 'bash',
}

export function splitPath(path: string) {
  const i = path.lastIndexOf('/')
  return i < 0 ? { name: path, dir: '' } : { name: path.slice(i + 1), dir: path.slice(0, i) }
}

export function languageFor(lang?: string): string | undefined {
  if (!lang) return
  const key = lang.trim().toLowerCase()
  if (!key || key === 'text' || key === 'txt' || key === 'plain' || key === 'plaintext') return
  const resolved = ALIASES[key] ?? key
  return hljs.getLanguage(resolved) ? resolved : undefined
}

export function languageForPath(path?: string): string | undefined {
  if (!path) return
  const base = path.split('/').at(-1)?.toLowerCase() ?? ''
  if (!base) return
  if (base === 'dockerfile' || base.startsWith('dockerfile.') || base.endsWith('.dockerfile')) return 'dockerfile'
  if (base === 'makefile' || base === 'gnumakefile' || base.startsWith('makefile.')) return 'makefile'
  if (DOTFILES[base]) return DOTFILES[base]
  const dot = base.lastIndexOf('.')
  return dot > 0 ? languageFor(base.slice(dot + 1)) : undefined
}

function createLru<T>(limit = 64, maxChars = 4_000_000) {
  const map = new Map<string, { value: T; size: number }>()
  let total = 0
  return {
    get(key: string) {
      const entry = map.get(key)
      if (!entry) return
      map.delete(key)
      map.set(key, entry)
      return entry.value
    },
    set(key: string, value: T, size: number) {
      const prev = map.get(key)
      if (prev) { total -= prev.size; map.delete(key) }
      map.set(key, { value, size })
      total += size
      while (map.size > limit || (total > maxChars && map.size > 1)) {
        const oldest = map.keys().next().value
        if (oldest === undefined) break
        total -= map.get(oldest)!.size
        map.delete(oldest)
      }
    },
  }
}

const codeCache = createLru<string>()
const lineCache = createLru<string[]>()

function tooMinified(text: string) {
  return text.length > 400_000 && text.slice(0, 8192).split('\n').length < 8
}

// Keep multi-line token spans balanced across independently rendered rows.
export function balanceLines(html: string) {
  const stack: string[] = []
  return html.split('\n').map(line => {
    const prefix = stack.join('')
    for (const [tag] of line.matchAll(/<span [^>]+>|<\/span>/g)) {
      if (tag === '</span>') stack.pop()
      else stack.push(tag)
    }
    return prefix + line + '</span>'.repeat(stack.length)
  })
}

export function highlightCode(code: string, lang?: string): string | undefined {
  const language = languageFor(lang)
  if (!language || tooMinified(code)) return
  const key = language + '\0' + code
  const cached = codeCache.get(key)
  if (cached !== undefined) return cached
  const html = hljs.highlight(code, { language, ignoreIllegals: true }).value
  codeCache.set(key, html, code.length)
  return html
}

export function highlightLines(text: string, path: string): string[] | undefined {
  const language = languageForPath(path)
  if (!language || tooMinified(text)) return
  const key = language + '\0' + text
  const cached = lineCache.get(key)
  if (cached !== undefined) return cached
  const lines = balanceLines(hljs.highlight(text, { language, ignoreIllegals: true }).value)
  lineCache.set(key, lines, text.length)
  return lines
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', '#x27': "'", '#39': "'" }
const decodeEntity = (s: string) => s.replace(/&(lt|gt|amp|quot|#x27|#39);/g, (_, k: string) => ENTITIES[k])

export function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;')
}

export type HastNode = { type: 'text'; value: string } | {
  type: 'element'; tagName: string; properties: { className: string[] }; children: HastNode[]
}

export function htmlToTokenNodes(html: string): HastNode[] {
  const root: { children: HastNode[] } = { children: [] }
  const stack: { children: HastNode[] }[] = [root]
  for (const m of html.matchAll(/<span class="([^"]+)">|<\/span>|([^<]+)/g)) {
    if (m[1]) {
      const el: HastNode = { type: 'element', tagName: 'span', properties: { className: m[1].split(' ') }, children: [] }
      stack.at(-1)!.children.push(el)
      stack.push(el)
    } else if (m[2]) {
      stack.at(-1)!.children.push({ type: 'text', value: decodeEntity(m[2]) })
    } else if (stack.length > 1) stack.pop()
  }
  return root.children
}

export type LineMatch = { col: number; len: number; active: boolean }

export function markMatchesInHtml(html: string, matches: LineMatch[]): string {
  if (!matches.length) return html
  let out = '', pos = 0, m = 0, inMark = false
  const openTag = (active: boolean) => active ? '<mark class="svMatch active">' : '<mark class="svMatch">'
  for (let i = 0; i < html.length;) {
    if (html[i] === '<') {
      const close = html.indexOf('>', i)
      if (close < 0) break
      if (inMark) out += '</mark>'
      out += html.slice(i, close + 1)
      if (inMark) out += openTag(matches[m].active)
      i = close + 1
      continue
    }
    let next = i + 1
    if (html[i] === '&') {
      const ent = /^&(?:#\d+|#x[\da-fA-F]+|[a-zA-Z]+);/.exec(html.slice(i, i + 12))
      if (ent) next = i + ent[0].length
    }
    while (m < matches.length && pos >= matches[m].col + matches[m].len) {
      if (inMark) { out += '</mark>'; inMark = false }
      m++
    }
    if (m < matches.length && pos === matches[m].col && !inMark) {
      out += openTag(matches[m].active)
      inMark = true
    }
    out += html.slice(i, next)
    pos++
    if (inMark && m < matches.length && pos >= matches[m].col + matches[m].len) {
      out += '</mark>'
      inMark = false
      m++
    }
    i = next
  }
  if (inMark) out += '</mark>'
  return out
}

export const CodeBlock = memo(function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number>(undefined)
  const html = useMemo(() => highlightCode(code, lang), [code, lang])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  function copy() {
    navigator.clipboard?.writeText(code).catch(() => {})
    setCopied(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1600)
  }

  return <div className={'codeBlock' + (lang ? ' hasLang' : '')}>
    <div className="codeBar">
      {lang && <span className="codeLang">{lang}</span>}
      <button type="button" className={'codeCopy' + (copied ? ' copied' : '')} onClick={copy}
        aria-label={copied ? 'Copied' : 'Copy code'}>
        {copied ? <Check size={12}/> : <Copy size={12}/>}
        <span className="codeCopyLabel">
          <span aria-hidden={copied} className={copied ? 'hidden' : ''}>Copy</span>
          <span aria-hidden={!copied} className={copied ? '' : 'hidden'}>Copied</span>
        </span>
      </button>
    </div>
    <pre className="codePre">
      {html ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }}/> : <code>{code}</code>}
    </pre>
  </div>
})

export const Snippet = memo(function Snippet({ path, start = 1, code, diff = false }: {
  path?: string; start?: number; code: string; diff?: boolean
}) {
  const lines = useMemo(() => code.split('\n'), [code])
  const highlighted = useMemo(() => {
    if (!path) return
    if (!diff) return highlightLines(code, path)
    const stripped = lines.map(l => l.startsWith('@@') ? '' : /^[ +-]/.test(l) ? l.slice(1) : l).join('\n')
    return highlightLines(stripped, path)
  }, [code, path, diff, lines])
  const gutterCh = Math.max(2, String(start + Math.max(0, lines.length - 1)).length)

  return <div className={'snippetView' + (diff ? ' snippetDiff' : '')}
    style={{ '--snippet-ch': gutterCh + 'ch' } as CSSProperties}>
    {lines.map((line, i) => {
      if (diff) {
        const hunk = line.startsWith('@@')
        const kind = hunk ? 'snippetHunk' : line.startsWith('+') ? 'snippetAdd' : line.startsWith('-') ? 'snippetDel' : ''
        const sign = !hunk && /^[ +-]/.test(line) ? line[0] : ''
        const content = sign ? line.slice(1) : line
        return <div key={i} className={'snippetLine ' + kind}>
          {!hunk && <span className="snippetSign" aria-hidden="true">{sign === '-' ? '−' : sign || ' '}</span>}
          {!hunk && highlighted ? <span className="snippetCode hljs" dangerouslySetInnerHTML={{ __html: highlighted[i] }}/> :
            <span className="snippetCode">{hunk ? line : content}</span>}
        </div>
      }
      return <div key={i} className="snippetLine">
        <span className="snippetNum" aria-hidden="true">{start + i}</span>
        {highlighted ? <span className="snippetCode hljs" dangerouslySetInnerHTML={{ __html: highlighted[i] }}/> :
          <span className="snippetCode">{line}</span>}
      </div>
    })}
  </div>
})
