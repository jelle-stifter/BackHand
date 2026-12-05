import { useEffect, useSyncExternalStore } from 'react'
import { getStatus, isEnabled, setEnabled, start, subscribe } from '../lib/secondScreen'

/** Houdt de verbinding met het tweede scherm open zolang het live-scherm open is. */
export function useSecondScreen() {
  useEffect(() => start(), [])
  const status = useSyncExternalStore(subscribe, getStatus)
  return {
    status,
    enabled: isEnabled(),
    toggle: () => setEnabled(!isEnabled()),
  }
}
