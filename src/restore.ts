import { busy, connected, type Card, type Session, type Project } from './graph.ts'

type OldCard = Card & { experiment?: unknown; worktree?: unknown; runNow?: boolean; planStep?: object; checkpoints?: unknown; dependencies?: string[] }
type OldSession = Session & { experiment?: unknown }

export function restoreLive(project: {cards: OldCard[]; sessions: OldSession[]; groups?: Project['groups']}): Project {
  const sessions = new Map(project.sessions.map(session => [session.id,session]))
  const ids = new Set(project.cards.map(card => card.id))
  return connected({
    ...project,
    sessions:project.sessions.map(({id,name,root}) => ({id,name,root})),
    // Legacy properties are intentionally removed from restored cards.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    cards:project.cards.map(({experiment,worktree,runNow,planStep,checkpoints,dependencies,...card}) => {
      if (planStep && card.draft) {
        const brief = sessions.get(card.session ?? '')?.root
        if (brief && ids.has(brief)) card.refs = [...new Set([brief,...card.refs ?? []])]
      }
      const refs = dependencies?.filter(id => ids.has(id) && id !== card.id && (card.omitParent || !card.parents.includes(id))) ?? []
      if (refs.length) card.refs = [...new Set([...card.refs ?? [],...refs])]
      if (busy(card)) {
        card.run = 'Stopped'
        card.text = 'The page closed before the reply arrived. Start a new run to try again.'
      }
      return card
    }),
  })
}
