import { linkPaths, fileLocation } from './file-links.ts'
import { workspace } from './store.ts'
import { createContext, useContext, memo } from 'react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'

export const OpenFile = createContext<(path:string,line?:number) => void>(() => {})

export const Formatted = memo(function Formatted({ text, preview }: { text: string; preview?: boolean }) {
  const open = useContext(OpenFile)
  if (preview && !text.includes('.') && !/[\n*_`~[<>]|^([#+-]|\d+[.)])/.test(text)) return text
  return <Markdown urlTransform={url => fileLocation(url,workspace.cwd) ? url : defaultUrlTransform(url)} remarkPlugins={[remarkGfm,linkPaths]} components={{
    img: ({ alt }) => <span>{alt}</span>,
    a: ({href,children}) => {
      if (!preview && href?.startsWith('https://')) return <a href={href} target="_blank" rel="noreferrer">{children}</a>
      const file = href && fileLocation(href,workspace.cwd)
      return file ? <button className="sourceLink" title={href} onClick={() => open(file.path,file.line)}>{children}</button>
        : <span className="fileRef" title={href}>{children}</span>
    },
    table: ({ children }) => <div className="messageTable"><table>{children}</table></div>,
  }}>{text}</Markdown>
})

export function Preview({ text }: { text: string }) {
  return <div className="preview"><Formatted text={text.slice(0,600)} preview/></div>
}
