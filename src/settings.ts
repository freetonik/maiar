import { useSyncExternalStore } from 'react'
import { scrollPreference } from './canvas.tsx'

export type Settings = { theme: 'system' | 'light' | 'dark'; scroll: 'zoom' | 'pan' }
const key = 'maiar-settings'
const listeners = new Set<() => void>()
let settings: Settings = { theme:'system', scroll:'zoom' }
try { settings = { ...settings, ...JSON.parse(localStorage.getItem(key) ?? '{}') } } catch { /* Use the defaults. */ }

const dark = matchMedia('(prefers-color-scheme: dark)')
function apply() {
  document.documentElement.dataset.theme = settings.theme === 'system' ? dark.matches ? 'dark' : 'light' : settings.theme
  scrollPreference.pans = settings.scroll === 'pan'
}
apply()
dark.addEventListener('change',apply)

export function changeSettings(changes: Partial<Settings>) {
  settings = { ...settings, ...changes }
  try { localStorage.setItem(key,JSON.stringify(settings)) } catch { /* Keep for this visit. */ }
  apply()
  for (const listener of listeners) listener()
}

export const useSettings = () => useSyncExternalStore(listener => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
},() => settings)
