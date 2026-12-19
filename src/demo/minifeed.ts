import { bounds, size, type Card, type Project } from '../graph.ts'

const session = { id: 'minifeed', name: 'Minifeed · Codex', root: 'mf-issues' }

// Condensed from the Nov 26 and Nov 28 Codex threads. Times are UTC.
// Branches group work by PR, including the two topics in the same follow-up.
const history: Card[] = []
// Several PR cards can point to one reply. Resolve saved cards by ID without copying transcripts into the graph.
export const sourceTurns = new Map<string, string>()
let day = '26 Nov'
function add(id: string, from: string, column: number, row: number, time: string,
  title: string, text: string, pr?: number) {
  const prompt = id.startsWith('ask-') || !from
  const [parent, ...refs] = from.split(' ')
  const card: Card = {
    id: 'mf-' + id, session: session.id, parents: parent ? ['mf-' + parent] : [],
    refs: refs.length ? refs.map(key => 'mf-' + key) : undefined,
    x: column * 435, y: row * 285, time: day + ' · ' + time,
    kind: prompt ? 'prompt' : 'note', agent: prompt ? undefined : 'Codex', title, text, pr,
  }
  card.y -= size(card).h / 2
  sourceTurns.set(card.id, prompt ? card.id : sourceTurns.get(card.parents[0])!)
  history.push(card)
}

add('issues', '', 0, 0, '11:34', 'Six separate PRs',
  'Implement issues #143, #107, #104, #100, #144 and #145. Give each issue its own branch and pull request.')
add('batch', 'issues', 1, 0, '11:44', 'Six branches opened',
  'The branches merged cleanly in a local check. The build and 33 tests passed. Two PRs needed migrations.')
add('contrast', 'batch', 2, -2.5, '11:44', 'Dark mode highlights',
  'Issue #143 changed how search matches appear in dark mode.', 146)
add('cache', 'batch', 2, -1.5, '11:44', 'Random post cache',
  'Issue #107 limited the number of posts in the random cache. The cost of choosing those posts remained an open question.', 147)
add('reader', 'batch', 2, -.5, '11:44', 'Random post reader',
  'Issue #100 reused the post view, skipped unverified blogs and added a button to load another post.', 149)
add('admin', 'batch', 2, .5, '11:44', 'Admin dashboard',
  'Issue #144 split the dashboard into pages and limited each feed page to 50 blogs. New indexes required a migration.', 150)
add('accounts', 'batch', 2, 1.5, '11:44', 'Account controls',
  'Issue #104 added email changes and account deletion. The PR included a database migration.', 148)
add('cleanup', 'batch', 2, 2.5, '11:44', 'Search cleanup',
  'Deleting a blog removed its posts from search but left the blog entry behind. Issue #145 addressed that entry.', 151)

add('ask-cost', 'cache reader', 3, -1, '11:56', 'Query cost and reader layout',
  'Could random selection time out? Put the original post in an iframe between a full-width header and related posts.')
add('cost', 'ask-cost', 4, -1.5, '12:00', 'The limit still scans',
  'Local SQLite took about 22 ms at 50k rows and 125 ms at 1m. D1 was unverified. Codex left the PR unchanged.', 147)
add('frame', 'ask-cost', 4, -.5, '12:00', 'Original page in frame',
  'The reader now shows the blog page, with a direct link for sites that block embedding. Related posts appear below.', 149)
add('ask-height', 'frame', 5, -.5, '12:06', 'Fill the viewport',
  'Move Show original beside Next Post. Remove the item link, collapse related posts without JS and fill the remaining height.')
add('height', 'ask-height', 6, -.5, '12:08', 'The 30em cap',
  'A shared style capped iframe height. The reader overrides it and uses a native disclosure for related posts. Both states were checked.', 149)
add('ask-color', 'height', 7, -.5, '13:32', 'Distinguish the frame',
  'Give the header and footer a purple background and a text-colored border against the embedded page.')
add('color', 'ask-color', 8, -.5, '13:32', 'Reader controls',
  'Applied the requested purple background to the header and related-posts footer, with borders against the iframe.', 149)
add('ask-surf', 'color', 9, -.5, '13:38', 'Rename the reader',
  'Rename random to surf. Replace Users with Surf → in the main menu and remove the old submenu link.')
add('surf', 'ask-surf', 10, -.5, '13:39', 'From random to Surf',
  'The route became /surf. The code, styles and navigation followed the new name. The build and 20 tests passed.', 149)

add('ask-scope', 'admin', 3, .5, '13:46', 'Reduce migration scope',
  'Drop everything that needs a database migration. Remove the migration file and simplify this PR.')
add('scope', 'ask-scope', 4, .5, '13:48', 'Keep existing data',
  'Removed the indexes, recommendation tracking and job changes. Pagination and status pages stayed. The build and 22 tests passed.', 150)
add('ask-feeds', 'scope', 5, .5, '13:49', 'Find a blog',
  'There is no easy way to find a blog on /admin/feeds.')
add('feeds', 'ask-feeds', 6, .5, '13:50', 'Search across pages',
  'Search now accepts a title, site URL, RSS URL, ID or SQID. Paging preserves the filters. All 23 tests passed.', 150)

day = '28 Nov'
add('review', '', 12, 0, '09:30', 'Simplify Minifeed',
  'Review the architecture and authentication. What can we simplify? Would dropping paid accounts help?')
add('findings', 'review', 13, 0, '09:32', 'Keep reader accounts',
  'Keep one Worker and D1. Free accounts preserve follows and favorites. The review identified five fixes.')
add('ask-fixes', 'findings', 14, -.5, '09:37', 'One fix per PR',
  'Fix the three high-priority and two medium-priority findings. Open a separate PR for each.')
add('fixes', 'ask-fixes', 15, -.5, '09:47', 'Five fixes reviewed',
  'All five PRs passed the build check. The combined Worker started locally and 41 tests passed. Existing type errors remained.')
add('render', 'fixes', 16, -2.5, '09:47', 'Search and reader',
  'Escaped search terms and reader metadata. Restricted outbound links to HTTP and HTTPS.', 153)
add('sanitize', 'fixes', 16, -1.5, '09:47', 'Article rendering',
  'Replaced a denylist with an allowlist. Applied the same rules to stored articles and escaped fallback text.', 154)
add('recovery', 'fixes', 16, -.5, '09:47', 'Account recovery',
  'Limited reset links to 30 minutes. Successful resets revoke sessions and consume outstanding links.', 155)
add('email', 'fixes', 16, .5, '09:47', 'Unique email addresses',
  'Made email lookups consistent across account flows. The rollout required checking for duplicates before migration.', 156)
add('roles', 'fixes', 16, 1.5, '09:47', 'Admin role',
  'Moved admin access to an explicit database role and required same-origin POSTs for changes.', 157)
add('ask-rss', 'findings', 14, .5, '09:57', 'Reduce database load',
  'Could Cloudflare Workers Cache reduce the load on Minifeed?')
add('rss', 'ask-rss', 15, 2.5, '09:58', 'Start with public RSS',
  'The public feed rebuilt XML for the same 100 posts on each request. Codex proposed a five-minute cache on a separate entrypoint.')
add('ask-pilot', 'rss', 16, 2.5, '10:00', 'Try the pilot',
  'Implement the RSS pilot as a pull request.')
add('pilot', 'ask-pilot', 17, 2.5, '10:04', 'RSS pilot incomplete',
  'Codex reported 36 passing tests before the turn failed. The thread ended without confirmation of the local D1 check or a PR.')

// Place the replay below existing work on first load. Keep moved nodes on later loads.
export function withMinifeed(project: Project): Project {
  if (project.sessions.some(s => s.id === session.id)) {
    const joint = project.cards.find(c => c.id === 'mf-ask-cost')
    if (joint?.parents.length !== 2) return project
    // Earlier copies of this demo used two solid edges for the joint follow-up.
    return { ...project, cards: project.cards.map(c => c === joint
      ? { ...c, parents: c.parents.slice(0,1), refs: c.parents.slice(1) } : c) }
  }
  const existing = bounds(project.cards)
  const offset = existing.y + existing.h + 440 - bounds(history).y
  const cards = history.map(c => ({ ...c, y: c.y + offset }))
  return { cards: [...project.cards, ...cards], sessions: [project.sessions[0], session, ...project.sessions.slice(1)] }
}
