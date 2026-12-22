import process from 'node:process'
import { URL } from 'node:url'

export function localProvider(env = process.env) {
  const {MAIAR_LOCAL_BASE_URL:base,MAIAR_LOCAL_MODEL:model,MAIAR_LOCAL_API_KEY:key} = env
  if (!base && !model && !key) return
  if (!base || !model?.trim()) throw new Error('Set MAIAR_LOCAL_BASE_URL and MAIAR_LOCAL_MODEL to enable the Local agent.')
  const url = URL.parse(base)
  if (!url || !['http:','https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
      !['127.0.0.1','localhost','[::1]'].includes(url.hostname)) {
    throw new Error('MAIAR_LOCAL_BASE_URL must be an HTTP or HTTPS loopback URL without credentials, a query, or a fragment.')
  }
  return {base:url.href.replace(/\/$/,''),model:model.trim(),key:!!key}
}

export function localArgs(provider) {
  const args = ['-c','model_provider="maiar_local"',
    '-c','model_providers.maiar_local.name="Local"',
    '-c','model_providers.maiar_local.base_url=' + JSON.stringify(provider.base),
    '-c','model_providers.maiar_local.wire_api="responses"',
    '-c','model_providers.maiar_local.requires_openai_auth=false',
    '-c','web_search="disabled"',
    '-c','shell_environment_policy.exclude=["MAIAR_LOCAL_API_KEY"]']
  if (provider.key) args.push('-c','model_providers.maiar_local.env_key="MAIAR_LOCAL_API_KEY"')
  return args
}
