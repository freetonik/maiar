import { getChangeKey, parseDiff } from 'react-diff-view'
import { excerpt, type DiffRow } from './diff-context.ts'

export function parseWorkingTree(patch: string) {
  if (!patch.trim()) return []
  return parseDiff(patch).map(file => {
    const path = file.type === 'delete' ? file.oldPath : file.newPath
    const rows: DiffRow[] = []
    const keys: string[] = []
    let added = 0, removed = 0
    for (const hunk of file.hunks) {
      rows.push({raw:hunk.content})
      keys.push('')
      for (const change of hunk.changes) {
        keys.push(getChangeKey(change))
        if (change.type === 'insert') {
          added++
          rows.push({raw:'+'+change.content,after:change.lineNumber})
        } else if (change.type === 'delete') {
          removed++
          rows.push({raw:'-'+change.content,before:change.lineNumber})
        } else rows.push({raw:' '+change.content,before:change.oldLineNumber,after:change.newLineNumber})
      }
    }
    return {file,path,added,removed,rows,keys}
  })
}

export function worktreeSelection(diff: ReturnType<typeof parseWorkingTree>[number], a: string, b: string) {
  const start = diff.keys.indexOf(a), end = diff.keys.indexOf(b)
  if (!a || !b || start < 0 || end < 0) return
  const part = excerpt({node:'',index:0,path:diff.path,revision:'Working tree'},diff.rows,start,end)
  const rows = diff.rows.slice(part.start,part.end+1)
  const after = rows.flatMap(r => r.after ?? [])
  const numbers = after.length ? after : rows.flatMap(r => r.before ?? [])
  return {
    range:{path:diff.path,start:numbers[0],end:numbers[numbers.length-1],diffLabel:part.label},
    text:part.text,keys:diff.keys.slice(part.start,part.end+1).filter(Boolean),
  }
}
