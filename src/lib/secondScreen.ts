import { db } from '../db/schema'
import { repo } from '../db/repo'
import { ACTION_META } from './actions'
import { POSITION_POINT } from './positions'
import { SHOT_TYPES } from './shots'
import type { PositionCode } from '../types'

/**
 * Tweede scherm (Pi / iPad): bij elk schot (doelpunt, gestopt, naast, 7m; van beide teams) stuurt de app een bericht naar de
 * proefserver op de laptop (poc-ipad, https/wss, zonder internet). Op het tweede scherm verschijnt het
 * schotkaart zoals in het rapport (schietpositie, stuit, baltraject, doelvak, notitie); wat daar wordt ingevuld komt
 * terug en wordt in de actie opgeslagen (x/y, bounce, path, goalCell, note).
 * De verbinding staat alleen open zolang het live-scherm open is. Berichten die nog niet zijn bevestigd
 * blijven bewaard en worden opnieuw verstuurd, de server filtert dubbelen op id.
 */
export type SecondScreenStatus = 'uit' | 'verbinden' | 'verbonden' | 'geen verbinding'

const KEY_ON = 'backhand.secondScreen.on'
const KEY_OUT = 'backhand.secondScreen.outbox'
const KEY_URL = 'backhand.secondScreen.url'
const KEY_DONE = 'backhand.secondScreen.done' // id -> laatst overgenomen invoer
// Eerst gewone http (geen certificaat nodig); lukt dat niet, dan https met certificaat. De server luistert op beide.
const DEFAULT_URLS = ['ws://localhost:8080/ws?role=laptop', 'wss://localhost:8443/ws?role=laptop']
let urlIndex = 0

type P = { x: number; y: number }
interface Outgoing {
  id: string
  number: number
  ts: number
  shooter?: P
  label?: string
  name?: string
}
/** Wat het tweede scherm terugstuurt. null = leeggemaakt, ontbrekend = niet aangeraakt. */
interface Details {
  corner?: number
  shooter?: P | null
  bounce?: P | null
  path?: P[] | null
  note?: string
}
interface ServerGoal {
  id: string
  kind?: string
  status: string
  details?: Details | null
}

const read = <T>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* geen opslag beschikbaar: dan alleen in het geheugen */
  }
}

let ws: WebSocket | null = null
let status: SecondScreenStatus = 'uit'
let running = 0 // aantal schermen dat de verbinding nodig heeft
let timer: ReturnType<typeof setTimeout> | undefined
let beat: ReturnType<typeof setInterval> | undefined
let lastRx = 0
let fails = 0
let outbox: Outgoing[] = read<Outgoing[]>(KEY_OUT, [])
const listeners = new Set<() => void>()

export const isEnabled = () => read<string>(KEY_ON, 'aan') !== 'uit'
export const getStatus = () => status
export const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

function setStatus(s: SecondScreenStatus) {
  if (status === s) return
  status = s
  listeners.forEach((f) => f())
}

function sendOutbox() {
  if (!ws || ws.readyState !== 1) return
  for (const o of outbox) ws.send(JSON.stringify({ t: 'goal', kind: 'doel', id: o.id, number: o.number, ts: o.ts, init: o.shooter ? { shooter: o.shooter } : undefined, label: o.label, name: o.name }))
}
function ack(id: string) {
  const next = outbox.filter((o) => o.id !== id)
  if (next.length !== outbox.length) {
    outbox = next
    write(KEY_OUT, outbox)
  }
}

const okPoint = (p: unknown): p is P =>
  !!p && typeof (p as P).x === 'number' && typeof (p as P).y === 'number' &&
  Number.isFinite((p as P).x) && Number.isFinite((p as P).y) &&
  (p as P).x >= 0 && (p as P).x <= 1 && (p as P).y >= 0 && (p as P).y <= 1
const samePoint = (a?: P | null, b?: P | null) =>
  a && b ? Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 : !a && !b
const samePath = (a?: P[], b?: P[]) =>
  (a?.length ?? 0) === (b?.length ?? 0) && (a ?? []).every((p, i) => samePoint(p, (b as P[])[i]))

/**
 * Zet wat op het tweede scherm is ingevuld in de actie (ook bij "Later invullen": wat al is ingevuld blijft staan).
 * Net als Bewerk in het rapport. Alleen wat verschilt wordt weggeschreven, dus herhalen kan geen kwaad.
 */
export async function applyDetails(g: ServerGoal) {
  if (g.kind !== 'doel' || (g.status !== 'saved' && g.status !== 'later') || !g.details) return
  const d = g.details
  // De server stuurt bij elke verbinding alles opnieuw. Wat al is overgenomen niet nog eens, anders
  // verdwijnt wat daarna in het rapport (Bewerk) is verbeterd.
  const seen = JSON.stringify(d)
  if (read<Record<string, string>>(KEY_DONE, {})[g.id] === seen) return
  const action = await db.actions.get(g.id)
  if (!action) return
  const patch: Parameters<typeof repo.updateAction>[1] = {}
  // Bij een stop of block hoort de schietpositie bij de schutter van de tegenstander: die past niet in het vlak van
  // het keepersteam, dus de positie wordt daar niet opgeslagen (het baltraject begint wel bij de schutter).
  const ofShooter = action.type === 'save' || action.type === 'block'
  if (typeof d.corner === 'number' && Number.isInteger(d.corner) && d.corner >= 0 && d.corner <= 8 && action.goalCell !== d.corner) {
    patch.goalCell = d.corner
  }
  const here: P | null = typeof action.x === 'number' && typeof action.y === 'number' ? { x: action.x, y: action.y } : null
  if (ofShooter) {
    // zie hierboven
  } else if (okPoint(d.shooter) && !samePoint(here, d.shooter)) {
    patch.x = d.shooter.x
    patch.y = d.shooter.y
  } else if (d.shooter === null && here) {
    patch.x = undefined
    patch.y = undefined
  }
  if (okPoint(d.bounce) && !samePoint(action.bounce, d.bounce)) patch.bounce = d.bounce
  else if (d.bounce === null && action.bounce) patch.bounce = undefined
  if (Array.isArray(d.path) && d.path.length > 1 && d.path.every(okPoint) && !samePath(action.path, d.path)) patch.path = d.path
  else if (d.path === null && (action.path?.length ?? 0) > 0) patch.path = undefined
  if (typeof d.note === 'string') {
    const note = d.note.trim().slice(0, 500)
    if (note && note !== action.note) patch.note = note
    else if (!note && action.note) patch.note = undefined
  }
  if (Object.keys(patch).length > 0) await repo.updateAction(g.id, patch)
  const done = Object.entries(read<Record<string, string>>(KEY_DONE, {})).filter(([id]) => id !== g.id)
  write(KEY_DONE, Object.fromEntries([...done, [g.id, seen]].slice(-300)))
}

function onMessage(raw: string) {
  lastRx = Date.now()
  let m: { t: string; id?: string; goals?: ServerGoal[]; goal?: ServerGoal }
  try {
    m = JSON.parse(raw)
  } catch {
    return
  }
  if (m.t === 'hello' && m.goals) {
    for (const g of m.goals) {
      ack(g.id) // de server kent dit doelpunt al
      void applyDetails(g)
    }
    sendOutbox()
  } else if ((m.t === 'goal' || m.t === 'update') && m.goal) {
    ack(m.goal.id)
    void applyDetails(m.goal)
  } else if ((m.t === 'ack' || m.t === 'nack') && m.id) {
    ack(m.id)
  }
}

function drop() {
  if (ws) {
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
    try {
      ws.close()
    } catch {
      /* al dicht */
    }
    ws = null
  }
  if (running > 0 && isEnabled()) {
    if (status !== 'verbonden') urlIndex++ // lukte het verbinden niet: volgende keer het andere adres proberen
    setStatus('geen verbinding')
    fails++
    clearTimeout(timer)
    timer = setTimeout(open, Math.min(1000 * (1 + fails), 10_000)) // niet te vaak proberen als de server uit staat
  }
}

function open() {
  clearTimeout(timer)
  if (ws || running === 0 || !isEnabled()) return
  setStatus('verbinden')
  let sock: WebSocket
  try {
    sock = new WebSocket(read<string>(KEY_URL, '') || DEFAULT_URLS[urlIndex % DEFAULT_URLS.length])
  } catch {
    return drop()
  }
  ws = sock
  sock.onopen = () => {
    fails = 0
    lastRx = Date.now()
    setStatus('verbonden')
    sendOutbox()
  }
  sock.onmessage = (ev) => onMessage(String(ev.data))
  sock.onclose = () => {
    if (ws === sock) drop()
  }
  sock.onerror = () => {}
}

/** Open de verbinding zolang een scherm hem nodig heeft. Geeft een functie terug om te stoppen. */
export function start(): () => void {
  running++
  if (running === 1) {
    beat = setInterval(() => {
      if (!ws || ws.readyState !== 1) return
      if (Date.now() - lastRx > 8000) return drop() // niets gehoord: verbinding is dood
      ws.send('{"t":"ping"}')
    }, 3000)
  }
  if (!isEnabled()) setStatus('uit')
  else open()
  return () => {
    running = Math.max(0, running - 1)
    if (running === 0) {
      clearInterval(beat)
      clearTimeout(timer)
      if (ws) {
        ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
        ws.close()
        ws = null
      }
      setStatus('uit')
    }
  }
}

export function setEnabled(on: boolean) {
  write(KEY_ON, on ? 'aan' : 'uit')
  if (!on) {
    clearTimeout(timer)
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
      ws.close()
      ws = null
    }
    setStatus('uit')
  } else if (running > 0) {
    fails = 0
    open()
  }
}

/** Stuur een doelpunt van het eigen team naar het tweede scherm (alleen als de functie aan staat). */
export function announceGoal(actionId: string, shirtNumber: number, shooter?: P, label?: string, name?: string) {
  if (!isEnabled()) return
  if (!outbox.some((o) => o.id === actionId)) {
    outbox.push({ id: actionId, number: shirtNumber, ts: Date.now(), ...(shooter ? { shooter } : {}), ...(label ? { label } : {}), ...(name ? { name } : {}) })
    outbox = outbox.slice(-50)
    write(KEY_OUT, outbox)
  }
  sendOutbox()
}

/** De naam van een speler voor op het tweede scherm; leeg als er alleen een standaardnaam ("Speler 9") of niets staat. */
const shownName = (name?: string) => {
  const n = (name ?? '').trim()
  return n && !/^speler\s*\d+$/i.test(n) ? n.slice(0, 40) : undefined
}

/** Acties met een schot: doelpunt, gestopt, naast, 7m. Een Save of Block hoort bij de schutter van de tegenstander. */
export const secondScreenType = (type: string) => SHOT_TYPES.includes(type as never) || type === 'save' || type === 'block'

/**
 * Wat het tweede scherm moet laten zien bij een opgeslagen actie: rugnummer van de schutter (eigen of tegenstander),
 * een kopje en de beginpositie. null = geen schot, of de schutter is niet bekend (dan is er geen rugnummer).
 */
export function secondScreenShot(
  d: { type: string; teamId: string; playerId: string; shooterId?: string; position?: PositionCode },
  saved: { x?: number; y?: number },
  ownTeamId: string,
  players: { id: string; number: number; teamId: string; name?: string }[],
): { number: number; label: string; name?: string; shooter?: P } | null {
  if (!secondScreenType(d.type)) return null
  const stop = d.type === 'save' || d.type === 'block'
  const who = players.find((p) => p.id === (stop ? d.shooterId : d.playerId))
  if (!who) return null
  const base = stop ? (d.type === 'save' ? 'Gestopt' : 'Geblokt') : d.type === 'goal' ? 'Goal' : ACTION_META[d.type as keyof typeof ACTION_META].label // het scherm toont "Goal #7"
  const label = `${base}${who.teamId === ownTeamId ? '' : ' (tegen)'}`.slice(0, 24)
  const shooter =
    stop || typeof saved.x !== 'number' || typeof saved.y !== 'number'
      ? stop && d.position
        ? POSITION_POINT[d.position]
        : undefined
      : { x: saved.x, y: saved.y }
  return { number: who.number, label, ...(shownName(who.name) ? { name: shownName(who.name) } : {}), ...(shooter ? { shooter } : {}) }
}
