export const cards = [
  { id: 'start', kind: 'prompt', title: 'Handle retries', parents: [], time: '10:24', x: 0, y: 164,
    text: 'Keep a request from retrying twice.' },
  { id: 'analysis', kind: 'note', title: 'Implementation plan', agent: 'Claude', parents: ['start'], time: '10:25', x: 390, y: 0,
    text: 'Track retries per request.' },
  { id: 'tests', kind: 'note', title: 'Retry tests', agent: 'Codex', parents: ['start'], time: '10:26', x: 390, y: 267,
    text: 'Two retries run after a timeout.' },
  { id: 'patch', kind: 'note', title: 'Fix duplicate retries', agent: 'Claude', parents: ['analysis', 'tests'], time: '10:28', x: 812, y: 18,
    text: 'Run one retry after a timeout.' },
]
