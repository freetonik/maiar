const count = n => Number.isFinite(n) && n > 0 ? n : 0
const sum = list => list.reduce((a,b) => ({
  input:a.input+b.input,cached:a.cached+b.cached,output:a.output+b.output,thinking:a.thinking+b.thinking}))

// Each CLI counts differently. Here input leaves out what the provider had cached, and output includes thinking.
export function usageReader(agent) {
  const parts = new Map()
  const add = (key,input,cached,output,thinking) =>
    parts.set(key,{input:count(input),cached:count(cached),output:count(output),thinking:count(thinking)})
  return {
    read(event) {
      if (agent === 'Antigravity') {
        // The final result may cover earlier turns. Steps belong to this one, and their last update has the totals.
        const {step_index:step,usage:u} = event?.step_update ?? {}
        if (u) add(step ?? parts.size,u.input_tokens,u.cache_read_tokens,u.output_tokens,u.thinking_tokens)
      } else if (agent === 'Local') {
        const u = event?.type === 'message_end' && event.message?.role === 'assistant' && event.message.usage
        if (u) add(parts.size,count(u.input)+count(u.cacheWrite),u.cacheRead,u.output,u.reasoning)
      } else if (agent === 'Codex') {
        const u = event?.type === 'turn.completed' && event.usage
        if (u) add(0,count(u.input_tokens)-count(u.cached_input_tokens),u.cached_input_tokens,u.output_tokens,u.reasoning_output_tokens)
      } else {
        const u = event?.type === 'result' && event.usage
        if (u) add(0,count(u.input_tokens)+count(u.cache_creation_input_tokens),u.cache_read_input_tokens,u.output_tokens,u.output_tokens_details?.thinking_tokens)
      }
    },
    total() {
      const usage = parts.size ? sum([...parts.values()]) : undefined
      return usage && usage.input+usage.cached+usage.output ? usage : undefined
    },
  }
}
