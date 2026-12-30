import { createContext, isValidElement, memo, useContext, useMemo, useRef, type ReactNode } from 'react'
import Markdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CodeBlock } from './code.tsx'
import { fileLocation, linkPaths } from './file-links.ts'
import { workspace } from './store.ts'

export const OpenFile = createContext<(path: string, line?: number) => void>(() => {})

const remarkPlugins = [remarkGfm, linkPaths]
const urlTransform = (url: string) => fileLocation(url, workspace.cwd) ? url : defaultUrlTransform(url)

export const Formatted = memo(function Formatted({ text, preview }: { text: string; preview?: boolean }) {
  const open = useContext(OpenFile)
  const openRef = useRef(open)
  openRef.current = open

  const components = useMemo<Components>(() => ({
    img: ({ alt }) => <span>{alt}</span>,
    a: ({ href, children }) => {
      if (!preview && href?.startsWith('https://')) return <a href={href} target="_blank" rel="noreferrer">{children}</a>
      const file = href && fileLocation(href, workspace.cwd)
      return file ? <button className="sourceLink" title={href} onClick={() => openRef.current(file.path, file.line)}>{children}</button>
        : <span className="fileRef" title={href}>{children}</span>
    },
    pre: ({ children }) => {
      if (preview) return <pre>{children}</pre>
      const child = isValidElement<{ className?: string; children?: ReactNode }>(children) ? children : null
      if (!child) return <pre>{children}</pre>
      const lang = /language-([^\s]+)/.exec(child.props.className ?? '')?.[1]
      const code = String(child.props.children ?? '').replace(/\n$/, '')
      return <CodeBlock code={code} lang={lang}/>
    },
    table: ({ children }) => <div className="messageTable"><table>{children}</table></div>,
  }), [preview])

  const rendered = useMemo(() => {
    if (preview && !text.includes('.') && !/[\n*_`~[<>]|^([#+-]|\d+[.)])/.test(text)) return text
    return <Markdown urlTransform={urlTransform} remarkPlugins={remarkPlugins} components={components}>{text}</Markdown>
  }, [text, preview, components])

  return <>{rendered}</>
})

export const Preview = memo(function Preview({ text, length = 600 }: { text: string; length?: number }) {
  return <div className="preview"><Formatted text={text.slice(0, length)} preview/></div>
})
