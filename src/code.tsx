import { useState, useEffect } from 'react'
import { Check, CircleCheck, CircleX, CodeXml, Copy, Download, FileText, GitCompare, Maximize2, Play, Terminal } from 'lucide-react'
import { DiffLines } from './diff-lines.tsx'
import { checks } from './demo/users.test.ts'
import tests from './demo/users.test.ts?raw'
import { client as base } from './demo/original/users.ts'
import original from './demo/original/users.ts?raw'
import { client as pending } from './demo/users.ts'
import pendingCode from './demo/users.ts?raw'
import { client as cleanup } from './demo/cleanup.ts'
import cleanupCode from './demo/cleanup.ts?raw'
import { client as cache } from './demo/cache.ts'
import cacheCode from './demo/cache.ts?raw'
import originalTypes from './demo/original/types.ts?raw'
import types from './demo/types.ts?raw'
import type { Card } from './graph.ts'

const clients = [pending, cleanup, cache]
const sources = [pendingCode, cleanupCode, cacheCode]
const split = (source: string) => source ? source.trimEnd().split('\n') : []

function diff(before: string, source: string) {
  const lines = split(source)
  const originalLines = split(before)
  let row = 0
  const result = []
  for (let n = 0; n < lines.length; n++) {
    while (row < originalLines.length && !lines.slice(n).includes(originalLines[row])) {
      result.push({ line: originalLines[row], sign: '-', num: ++row })
    }
    const match = lines[n] === originalLines[row]
    if (match) row++
    result.push({ line: lines[n], sign: match ? ' ' : '+', num: n+1 })
  }
  return result
}

export const proposals = sources.map(source => [
  { path: 'users.ts', source, before: original },
  { path: 'types.ts', source: types, before: originalTypes },
  { path: 'users.test.ts', source: tests, before: '' },
].map(file => ({ ...file, changes: diff(file.before, file.source) })))

function unified(files: typeof proposals[number]) {
  return files.map(({ path, before, source, changes }) => [
    'diff --git a/' + path + ' b/' + path,
    ...(before ? ['--- a/' + path] : ['new file mode 100644', '--- /dev/null']),
    '+++ b/' + path,
    '@@ -' + (before ? '1' : '0') + ',' + split(before).length + ' +1,' + split(source).length + ' @@',
    ...changes.map(c => c.sign + c.line),
  ].join('\n') + '\n').join('')
}

function highlight(line: string) {
  return line.split(/\b(import|export|type|from|Options|boolean|interface|return|const|function|new|if|finally|async|try|await|number|string|Map|Promise|User|FetchUser)\b/g)
        .map((word,j) => j%2 ? <span key={j} className={/^[A-Z]|number|string/.test(word) ? 'type' : 'keyword'}>{word}</span> : word)
}

export function Code({ source = original }: { source?: string }) {
  return <pre className="source">{split(source).map((line, i) =>
    <span key={i}><em>{i+1}</em><b> </b>{highlight(line)}{'\n'}</span>)}</pre>
}

function useChecks(card: Card) {
  const [results, setResults] = useState<Awaited<ReturnType<typeof checks>>>([])
  const [runs, setRuns] = useState(0)
  const factory = clients[card.version ?? -1] ?? base
  useEffect(() => { checks(factory).then(setResults) }, [factory, runs])
  const failed = results.filter(r => !r.ok).length
  return { results, runs, rerun: () => setRuns(runs+1), original: factory === base,
    status: <span className={'status ' + (failed ? 'fail' : '')}>{failed ? failed + ' failed' : results.length + ' passed'}</span> }
}

export function Outcome({ card }: { card: Card }) {
  return useChecks(card).status
}

function Report({ report, card, expanded }: { report: ReturnType<typeof useChecks>; card: Card; expanded: boolean }) {
  const { results, runs, rerun, original, status } = report
  return <div className="results">
    <div className="row">
      <h2>{card.kind === 'patch' ? 'Patch tests' : 'Feature tests'}</h2>
      <div className="end">{status}</div>
    </div>
    {results.map(r => <div key={r.label} className="row test">{r.ok ? <CircleCheck/> : <CircleX className="fail"/>}{r.label}</div>)}
    <div className="row test-footer"><span>{original ? 'Original' : 'Patch ' + ((card.version ?? 0)+1)} · {runs ? 'Run ' + (runs+1) : 'users.ts'}</span>
      <button className="end" onClick={rerun}><Play size={13}/>Run tests</button></div>
    {expanded && <details><summary>Test source</summary><Code source={tests}/></details>}
  </div>
}

export function Results({ card, expanded }: { card: Card; expanded: boolean }) {
  return <Report card={card} expanded={expanded} report={useChecks(card)}/>
}

const tabs = { Diff: GitCompare, Code: CodeXml, Tests: Terminal, Notes: FileText }
export type Tab = { mode: keyof typeof tabs; index: number }
export function Patch({ card, expand, initial, trace }: { card: Card; expand?: (tab: Tab) => void; initial?: Tab; trace?: (index: number) => void }) {
  const [tab, select] = useState<keyof typeof tabs>(initial?.mode ?? 'Diff')
  const [index, setIndex] = useState(initial?.index ?? 0)
  const [copied, copy] = useState(false)
  const report = useChecks(card)
  const files = proposals[card.version ?? 0]
  const file = files[index]
  const changes = files.flatMap(f => f.changes)
  return <div className="patchBody">
    <div className="row filename">
      <strong>3 files changed</strong>
      <span className="plus">+{changes.filter(c => c.sign === '+').length}</span>
      <span className="minus">−{changes.filter(c => c.sign === '-').length}</span>
      <button className="end checkPatch" title="View patch results" onClick={() => select('Tests')}>{report.status}</button>
      <a title="Download all three files as a patch" download="atlas.patch"
        href={'data:text/plain;charset=utf-8,' + encodeURIComponent(unified(files))}><Download size={17}/></a>
    </div>
    <div className="filebar row">
      {files.map((f,i) => <button key={f.path} className={index === i && (tab === 'Code' || tab === 'Diff') ? 'active' : ''}
        onClick={() => { setIndex(i); copy(false); if (tab !== 'Code') select('Diff') }}>
        <span className="ts">TS</span>{f.path}
      </button>)}
      {(tab === 'Code' || tab === 'Diff') && <button className="end" title={'Copy ' + file.path} onClick={async () => {
        await navigator.clipboard.writeText(file.source)
        copy(true)
        setTimeout(() => copy(false), 1200)
      }}>{copied ? <Check size={15}/> : <Copy size={15}/>}</button>}
    </div>
    <div className="pane" key={tab+index}>
      {tab === 'Tests' ? <Report card={card} report={report} expanded={!expand}/> : tab === 'Notes' ? <p>{card.text}</p> :
        tab === 'Diff' ? <DiffLines render={highlight} inline={!!expand}
          source={{ node:card.id, index, path:file.path, revision:card.title }}
          rows={file.changes.map(({ sign, line, num }) => ({ raw:sign + line,
            before:sign === '-' ? num : undefined, after:sign === '-' ? undefined : num }))}/> : <Code source={file.source}/>}
    </div>
    <div className="tabs row">{(Object.keys(tabs) as (keyof typeof tabs)[]).map(t => {
      const Icon = tabs[t]
      return <button key={t} className={t === tab ? 'active' : ''} onClick={() => select(t)}><Icon/>{t}</button>
    })}{trace && <button className="end" onClick={() => trace(index)}>File history</button>}
      {expand && <button className="end" title="Expand patch" onClick={() => expand({ mode: tab, index })}><Maximize2/></button>}</div>
  </div>
}

export function SourceFiles({ version, initial, plan }: { version?: number; initial?: Tab; plan: boolean }) {
  const [index, choose] = useState(initial?.index ?? 0)
  const files = proposals[version ?? 0] ?? proposals[0]
  const changed = version != null && version >= 0
  return <>
    <h3>{changed ? 'Proposed files' : index === 2 ? 'New tests' : 'Original files'}</h3>
    <div className="filebar row">{files.filter(f => plan || changed || f.before).map((file,i) =>
      <button key={file.path} className={index === i ? 'active' : ''} onClick={() => choose(i)}>
        <span className="ts">TS</span>{file.path}
      </button>)}</div>
    <Code source={changed || index === 2 ? files[index].source : files[index].before}/>
  </>
}
