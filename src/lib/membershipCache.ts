import type { Membership } from './cloud'

/**
 * Last known memberships of the logged-in account, kept on the device so the
 * app knows your role without internet (a coach in a hall without wifi).
 */
const KEY = 'backhand.memberships'
export const MEMBERSHIPS_EVENT = 'backhand-memberships'

export interface CachedMemberships {
  uid: string | null
  list: Membership[]
}

/** Account that has online teams on this device; stays after logging out. */
const OWNER_KEY = 'backhand.onlineOwner'
/** Set when another account with online teams logs in: the old upload queue is not theirs. */
const DROP_KEY = 'backhand.dropQueue'

const EMPTY: CachedMemberships = { uid: null, list: [] }

export function loadMemberships(): CachedMemberships {
  try {
    const raw = globalThis.localStorage?.getItem(KEY)
    if (!raw) return EMPTY
    const data = JSON.parse(raw) as CachedMemberships
    return Array.isArray(data.list) ? data : EMPTY
  } catch {
    return EMPTY
  }
}

function rememberOwner(uid: string, list: Membership[]) {
  try {
    const owner = globalThis.localStorage?.getItem(OWNER_KEY)
    if (list.some((m) => m.status === 'approved')) {
      if (owner && owner !== uid) globalThis.localStorage?.setItem(DROP_KEY, '1')
      globalThis.localStorage?.setItem(OWNER_KEY, uid)
    } else if (owner === uid) globalThis.localStorage?.removeItem(OWNER_KEY)
  } catch {
    // Storage blocked: nothing to remember.
  }
}

/** True once after another account took over this device. */
export function takeDropQueue(): boolean {
  try {
    if (!globalThis.localStorage?.getItem(DROP_KEY)) return false
    globalThis.localStorage.removeItem(DROP_KEY)
    return true
  } catch {
    return false
  }
}

export function saveMemberships(uid: string | null, list: Membership[]) {
  if (uid !== null) rememberOwner(uid, list)
  // Unchanged: do not wake every screen up again.
  if (JSON.stringify(loadMemberships()) === JSON.stringify(uid === null ? EMPTY : { uid, list })) return
  try {
    if (uid === null) globalThis.localStorage?.removeItem(KEY)
    else globalThis.localStorage?.setItem(KEY, JSON.stringify({ uid, list }))
  } catch {
    // Storage blocked: the app then simply behaves as if not logged in.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MEMBERSHIPS_EVENT))
}

/**
 * True when this device has at least one approved online team, also while
 * logged out: those changes are queued and uploaded after logging in again.
 */
export function hasOnlineTeams(): boolean {
  if (loadMemberships().list.some((m) => m.status === 'approved')) return true
  try {
    return Boolean(globalThis.localStorage?.getItem(OWNER_KEY))
  } catch {
    return false
  }
}
