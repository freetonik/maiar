import { overview, size, type Agent, type Card, type Project } from '../graph.ts'

const cards: Card[] = []
const sessions: Project['sessions'] = [overview]
const byId = new Map<string, Card>()
let minutes = 9 * 60 + 8

// Each exchange takes one column. Forks keep their own row until another split.
function add(card: Omit<Card, 'time'>) {
  minutes += card.agent ? 2 : 5
  const time = Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0')
  const result = { ...card, time }
  result.y -= size(result).h / 2
  cards.push(result)
  byId.set(result.id, result)
  return result
}

function ask(id: string, from: string, y: number, title: string, text: string, session?: string) {
  const parent = byId.get(from)
  const prompt = add({ id: id + '-prompt', title, text, kind: 'prompt', parents: from ? [from] : [],
    x: parent ? parent.x + 530 : 0, y })
  if (session) sessions.push({ id, name: session, root: prompt.id })
  return prompt
}

function reply(prompt: Card, id: string, agent: Agent, title: string, text: string, kind: Card['kind'] = 'note',
  version = byId.get(prompt.parents[0])?.version ?? -1, y = prompt.y + size(prompt).h/2) {
  return add({ id, parents: [prompt.id], x: prompt.x + 410, y, agent, title, text, kind, version })
}

function exchange(id: string, from: string, y: number, title: string, question: string,
  agent: Agent, heading: string, answer: string, session?: string) {
  reply(ask(id, from, y, title, question, session), id, agent, heading, answer)
}

function run(id: string, from: string, y: number, question: string, agent: Agent, session?: string) {
  const source = byId.get(from)!
  reply(ask(id, from, y, 'Run acceptance tests', question, session), id, agent, 'Feature tests',
    'Run the same five checks against ' + source.title + '.', 'tests')
}

exchange('brief', '', 0, 'Duplicate reads', 'The profile header and activity feed both load user 42 on mount. Can we avoid the second network call?',
  'Claude', 'One render, two reads', 'Both views call getUser(42) before either request resolves. The SDK forwards each call to fetchUser independently.')

exchange('trace', 'brief', -1960, 'Capture a cold start', 'Sketch the smallest trace that distinguishes concurrent reads from a second page visit.',
  'Gemini', 'Cold start trace', 'At 0 ms the header reads 42. The feed reads 42 at 6 ms. Both calls are pending until the first response at 84 ms.', 'Traffic analysis')
exchange('metric', 'trace', -1960, 'Count the duplicates', 'Which metric would show whether this helps without using user IDs as labels?',
  'Claude', 'Count joins per client', 'Count reads that join an existing request. Divide by opted-in reads. Keep account identifiers out of metric labels.')
exchange('budget', 'metric', -1960, 'Set a target', 'What would success look like for a burst of ten calls with four distinct IDs?',
  'GPT-5', 'Four upstream calls', 'If every call overlaps within one client, the four unique IDs need four fetches. The other six reads should join them.')
exchange('late', 'budget', -1960, 'Check late arrivals', 'What if call ten arrives after its first request settles?',
  'Gemini', 'A fifth fetch is correct', 'The last caller needs fresh data. Count it as a new request and measure overlap separately from the total call count.')

exchange('scope', 'brief', 1960, 'Scope by account', 'The server hosts several tenants. Is a module-level map keyed by ID safe here?',
  'Claude', 'Keep state per client', 'Different accounts can both have user 42. A shared module map could return one tenant’s response to another.', 'Client isolation')
exchange('keys', 'scope', 1960, 'Choose the key', 'What goes in the key if two regions have different results for the same ID?',
  'GPT-5', 'Region belongs to the client', 'Create one client per region and credential set. With a fixed fetcher, a numeric user ID is enough inside that boundary.')
exchange('logout', 'keys', 1960, 'Handle sign-out', 'Our application rotates credentials on login. Can the old instance stay alive?',
  'Gemini', 'Replace it at sign-in', 'Construct a fresh SDK client when the account changes. Ignore completions from the old instance in the view layer.')
exchange('boundary', 'logout', 1960, 'Design a boundary test', 'Give me a test case for two clients with overlapping IDs.',
  'Claude', 'Different fixtures for 42', 'Hold both fetches open. Resolve one as Ada and the other as Lin. Each caller must receive its own account’s fixture.')

run('baseline', 'brief', 0, 'Run the proposed checks on the original SDK. Which behavior is missing?', 'Gemini', 'Feature contract')
exchange('contract', 'baseline', 0, 'Define the contract', 'Make sharing optional. Write the implementation plan across the API, client and tests.',
  'Claude', 'Implementation plan', 'Add deduplicate to Options. Keep a map inside each client and release settled entries. Test retries, freshness, isolation and defaults.')
exchange('toggle', 'contract', -1300, 'Place the toggle', 'Should callers opt in per request or once per client?',
  'Gemini', 'Client option', 'A single client option keeps getUser(id) compatible. With a per-call flag two overlapping calls could disagree about sharing.', 'Public API')
exchange('default', 'toggle', -1300, 'Choose the default', 'Would enabling it by default change behavior for existing integrations?',
  'Claude', 'Preserve call counts', 'Some custom fetchers record each invocation. Default to independent requests so those integrations keep their existing behavior.')
exchange('types', 'default', -1300, 'Check type compatibility', 'How do we avoid forcing SDK consumers to change their options objects?',
  'GPT-5', 'Optional boolean', 'Use deduplicate?: boolean in Options. Old objects remain valid and an omitted flag takes the independent path.')
exchange('mutation', 'types', -1300, 'Document mutation', 'Should teams change the flag on an existing client during a rollout?',
  'Claude', 'Recreate on flag changes', 'The client reads the flag at call time. Switching mid-flight could split a cohort, so create a new client when the flag changes.')

exchange('cancel', 'contract', 1300, 'Plan cancellation', 'If the header unmounts while the feed still waits, who owns cancellation?',
  'GPT-5', 'Detach one subscriber', 'The header can stop listening. Aborting the shared request would also interrupt the feed, so do not pass its signal downstream.', 'Cancellation design')
exchange('abort', 'cancel', 1300, 'Explore abort support', 'What would it take to cancel the upstream operation only after everyone leaves?',
  'Claude', 'Reference counting', 'Each subscriber needs a release hook. A shared controller can abort when the last subscriber leaves, provided the transport accepts a signal.')
exchange('timeout', 'abort', 1300, 'Limit stalled requests', 'What happens if the transport never settles?',
  'Gemini', 'Pending entries stay live', 'A hanging promise keeps its map entry and blocks later reads. Configure a transport deadline until the SDK supports cancellation.')
exchange('defer', 'timeout', 1300, 'Split the release', 'Can we ship sharing before we change the transport interface?',
  'GPT-5', 'Defer cancellation', 'Keep the fetchUser signature stable in this release. Track abort signals and subscriber cleanup as a separate change.')

const request = ask('implement', 'contract', 0, 'Compare implementations',
  'Implement opt-in sharing across all three files. Try three approaches and run the same checks on each.', 'Implementation forks')
reply(request, 'cache', 'Gemini', 'Promise cache', 'Memoize each request by ID. This candidate keeps settled promises, so it needs a freshness and retry review.', 'patch', 2, -620)
reply(request, 'pending', 'GPT-5', 'Pending map', 'Share the pending promise for one ID. Delete it on settlement with Promise.finally so a retry can start immediately.', 'patch', 0, 0)
reply(request, 'cleanup', 'Claude', 'Async cleanup', 'Await the fetch inside try/finally. A second caller reads the stored task while the first caller owns cleanup.', 'patch', 1, 620)

run('cache-check', 'cache', -620, 'Test the promise cache. Include a repeat call after a network failure.', 'Claude')
run('pending-check', 'pending', 0, 'Verify the pending map against all five acceptance checks.', 'Gemini')
run('cleanup-check', 'cleanup', 620, 'Run the same suite against the async wrapper. Keep the fixtures unchanged.', 'GPT-5')
exchange('stale', 'cache-check', -620, 'Diagnose the failures', 'Why do both the retry and freshness checks fail?',
  'GPT-5', 'Settled entries survive', 'The map returns the first result forever. A rejection poisons the key and a successful response hides later profile edits.', 'Cache failure analysis')
exchange('evict', 'stale', -620, 'Try a short TTL', 'Would a 100 ms expiry fix the failed checks?',
  'Gemini', 'Time is the wrong boundary', 'A fast rejection would still block immediate retries. A slow fetch could outlive the timer and start twice.')
exchange('reject', 'evict', -620, 'Record the decision', 'Capture why we dropped memoization so it does not come back during review.',
  'Claude', 'Reject persistent caching', 'We only share overlapping reads. Persistent caching needs a separate invalidation policy and breaks read-after-write behavior.')

exchange('identity', 'cleanup-check', 620, 'Check identity', 'Does an async wrapper preserve promise identity for all callers?',
  'Gemini', 'Same work, new promises', 'The wrapper adopts the inner promise’s result but returns its own promise. One network call can still produce two promise objects.', 'Async wrapper review')
exchange('await', 'identity', 620, 'Inspect return await', 'Can we simplify return await task to return task inside the try block?',
  'GPT-5', 'Keep the await', 'Without await, finally deletes the key when the function returns. Another caller can start a second request before the first settles.')
exchange('fallback', 'await', 620, 'Save the fallback', 'Summarize when we would prefer this variant.',
  'Claude', 'Explicit cleanup path', 'Use the wrapper if cleanup later needs local error handling. Today the shorter pending-map version has fewer moving parts.')

exchange('lifetime', 'pending-check', 0, 'Review settlement', 'Can a failed fetch remain in the pending map while the caller retries?',
  'Claude', 'Cleanup precedes retry', 'The map stores the promise returned by finally. Its cleanup runs before the caller handles the rejection, so a retry sees an empty slot.', 'Pending map review')
exchange('sync', 'lifetime', 0, 'Check synchronous throws', 'What if a custom fetcher throws before returning a promise?',
  'GPT-5', 'No partial entry', 'The call happens before pending.set. A synchronous exception leaves the map untouched and preserves the original throw behavior.')
exchange('decision', 'sync', 0, 'Choose the release patch', 'Compare both passing variants against the cache. Which should ship?',
  'Claude', 'Ship the pending map', 'Both cleanup strategies pass. The pending map preserves promise identity and keeps getUser synchronous. The permanent cache fails two checks.')

exchange('guide', 'decision', -1020, 'Draft usage notes', 'Show an integration example that enables sharing for the profile page.',
  'Gemini', 'Opt in once', 'Create the SDK with client({ fetchUser, deduplicate: true }). Pass that same instance to the header and feed.', 'Integration guide')
exchange('examples', 'guide', -1020, 'Clarify the lifetime', 'Readers keep assuming requests stay cached. Write a counterexample.',
  'Claude', 'Sequential reads are fresh', 'Two calls started together share one fetch. Await the first call before starting the second and the SDK makes two requests.')
exchange('migration', 'examples', -1020, 'Write upgrade notes', 'Do existing consumers need a migration?',
  'GPT-5', 'No required changes', 'Leave deduplicate unset to preserve the old behavior. Enable it only on clients whose reads can safely share a response.')
exchange('changelog', 'migration', -1020, 'Prepare the changelog', 'Give me one release note, including the main limitation.',
  'Gemini', 'Optional request sharing', 'A client can now share overlapping getUser calls for the same ID. It does not cache results after the request settles.')

exchange('rollout', 'decision', 1020, 'Design a canary', 'How would you enable this gradually without mixing account cohorts?',
  'Claude', 'Start with one cohort', 'Assign the flag at client construction. Start with internal accounts and compare upstream calls per profile view against the control.', 'Canary rollout')
exchange('guardrail', 'rollout', 1020, 'Choose guardrails', 'What else should we watch besides the request count?',
  'GPT-5', 'Check recovery and latency', 'Track retry success after a network error, slow profile loads and pending requests by age. Lower traffic alone is insufficient.')
exchange('rollback', 'guardrail', 1020, 'Prepare rollback', 'Give on-call a reversible way to stop sharing.',
  'Gemini', 'Disable for new clients', 'Turn off the flag and recreate active clients. Let requests on the old clients finish without forwarding their results to new views.')
exchange('gate', 'rollback', 1020, 'Set the release gate', 'Which evidence is still missing before we expand the rollout?',
  'Claude', 'Canary data outstanding', 'The local suite covers behavior. We still need a cross-account integration check and a comparison of canary latency with the control.')

exchange('snippet', 'guide', -1960, 'Review the code sample', 'The example constructs a client inside each component. Does sharing still work?',
  'GPT-5', 'Two maps defeat sharing', 'If every component constructs a client, each map sees one read. Move client construction to the signed-in application scope.', 'Example app')
exchange('provider', 'snippet', -1960, 'Decide ownership', 'Where should we create the instance in a server-rendered app?',
  'Claude', 'One per incoming request', 'Build the client in the request handler and pass it to the render tree. A process-wide instance could mix accounts.')
exchange('hydration', 'provider', -1960, 'Test hydration', 'Will the browser join a pending request on the server?',
  'Gemini', 'Separate runtimes', 'No. The map only exists in one runtime. Transfer completed data during hydration if a second browser fetch is wasteful.')

exchange('drill', 'rollout', 1960, 'Rehearse an outage', 'Suppose an upstream timeout affects all ten subscribers. What should the dashboard show?',
  'Gemini', 'Count both impact and load', 'Report ten failed reads and one upstream timeout. Counting only transport errors would hide the impact on callers.', 'Failure drill')
exchange('storm', 'drill', 1960, 'Simulate retry pressure', 'What if every caller retries as soon as its promise rejects?',
  'Claude', 'Retry timing matters', 'Overlapping retries share the next fetch. Retries staggered beyond settlement still reach the transport. Keep a bounded retry policy.')
exchange('policy', 'storm', 1960, 'Choose retry ownership', 'Should each component or the transport implement backoff?',
  'GPT-5', 'Back off inside fetchUser', 'Keep the transport promise pending through retries. Subscribers can then share one backoff schedule and one final result.')

run('final', 'decision', 0, 'Rerun the five checks on the exact proposal selected for release.', 'GPT-5')
exchange('summary', 'final', 0, 'Write the PR body', 'Summarize the change and remaining risks for the reviewer.',
  'Claude', 'Ready for review', 'Three files add opt-in sharing, pending-only cleanup and five checks. Review transport timeouts and client isolation before rollout.', 'Release review')
exchange('handoff', 'summary', 0, 'List open items', 'Leave the next engineer a short handoff. Separate the patch from deployment.',
  'Gemini', 'Deployment still pending', 'The patch passes locally. Next, verify account switching in the application and collect canary data. Cancellation stays out of scope.')

export const release: Project = { cards, sessions }
