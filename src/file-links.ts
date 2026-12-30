const reference = /^(.*?)(?::(\d+)(?:[:–-]\d+)?|#L(\d+)(?:-L?\d+)?)?$/

export function fileLocation(value: string,cwd: string) {
  try { value = decodeURIComponent(value) } catch { return }
  const match = reference.exec(value)
  if (!match) return
  const path = match[1].replace(/^\.\//,'')
  const relative = path.startsWith(cwd+'/') ? path.slice(cwd.length+1) : path
  if (!relative || relative.startsWith('/') || relative.includes(':') || relative.split('/').includes('..')) return
  return {path:relative,line:Number(match[2] ?? match[3]) || undefined}
}

type Node = {type:string; value?:string; children?:Node[]; url?:string}
export function linkPaths() {
  const pattern = /(?<![\w/.:])(?!(?:e\.g|i\.e)\b)(?:\.?\/)?(?:[\w.@+-]+\/)*[\w@+-]+\.[a-zA-Z][a-zA-Z0-9]{0,9}(?::\d+(?:[:–-]\d+)?|#L\d+(?:-L?\d+)?)?(?![\w/])/g
  function visit(node: Node) {
    if (!node.children || node.type === 'link' || node.type === 'linkReference') return
    node.children = node.children.flatMap(child => {
      if (child.type !== 'text' && child.type !== 'inlineCode') { visit(child); return [child] }
      const value = child.value ?? ''
      const parts: Node[] = []
      let pos = 0
      for (const match of value.matchAll(pattern)) {
        const path = match[0]
        if (child.type === 'inlineCode' && path !== value) continue
        if (match.index > pos) parts.push({type:'text',value:value.slice(pos,match.index)})
        parts.push({type:'link',url:path,children:[{type:child.type,value:path}]})
        pos = match.index + path.length
      }
      if (!parts.length) return [child]
      if (pos < value.length) parts.push({type:'text',value:value.slice(pos)})
      return parts
    })
  }
  return visit
}
