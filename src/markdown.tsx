import { memo } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export const Formatted = memo(function Formatted({ text, preview }: { text: string; preview?: boolean }) {
  if (preview && !/[\n*_`~[<>]|^([#+-]|\d+[.)])/.test(text)) return text
  return <Markdown remarkPlugins={[remarkGfm]} components={{
    img: ({ alt }) => <span>{alt}</span>,
    a: ({ href, children }) => !preview && href?.startsWith('https://')
      ? <a href={href} target="_blank" rel="noreferrer">{children}</a>
      : <span className="fileRef" title={href}>{children}</span>,
    table: ({ children }) => <div className="messageTable"><table>{children}</table></div>,
  }}>{text}</Markdown>
})

export function Preview({ text }: { text: string }) {
  return <div className="preview"><Formatted text={text.slice(0,600)} preview/></div>
}
