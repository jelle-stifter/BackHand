import { useEffect, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/schema'
import { repo } from '../db/repo'
import { useMatchClock } from '../hooks/useMatchClock'
import { useMatchAccess, useMemberships } from '../hooks/useAccess'
import { useDisplayName } from '../hooks/useDisplayName'
import { useWakeLock } from '../hooks/useWakeLock'
import { useSecondScreen } from '../hooks/useSecondScreen'
import { liveLockedByOther } from '../lib/access'
import { refreshMatch } from '../lib/sync'
import {
  activePenalties,
  capGameMs,
  clockForRemaining,
  countdownMs,
  parseCountdown,
  halfEnded,
  withPeriodEnd,
  MAX_TIMEOUTS_PER_HALF,
  timeoutsInPeriod,
  periodChange,
  periodStartMs,
  HALF_MS,
} from '../lib/clock'
import type { FlowSpec } from '../lib/flows'
import { foulCardRows, topScorerRows } from '../lib/live'
import { needsOutline, matchColors, textOn } from '../lib/teamColors'
import {
  opponentTeamId,
  ownSide,
  ownTeamId,
  shortName,
} from '../lib/ownTeam'
import { periodLabel } from '../lib/periods'
import { score } from '../lib/stats'
import { formatClock } from '../lib/time'
import FlowSheet from '../components/live/FlowSheet'
import MatchPrep from '../components/MatchPrep'
import Overlay from '../components/Overlay'
import { FoulsPanel, PenaltyList, ScorersPanel } from '../components/live/LivePanels'
import LiveHistory from '../components/live/LiveHistory'
import StatsPage from './StatsPage'
import type { Action, ActionType, Match, Player, Side, Team } from '../types'

export default function LivePage({ matchId }: { matchId: string }) {
  const matches = useLiveQuery(
    () => db.matches.where('id').equals(matchId).toArray(),
    [matchId],
  )
  const teams = useLiveQuery(() => db.teams.toArray(), [])
  const match = matches?.[0]
  const access = useMatchAccess(match)
  const { uid } = useMemberships()
  // Before the live screen opens, ask the server who is scoring (the local copy can be old).
  const [checked, setChecked] = useState(!uid)
  useEffect(() => {
    if (!uid) return
    let alive = true
    const done = () => alive && setChecked(true)
    const timer = setTimeout(done, 3000)
    refreshMatch(matchId)
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer)
        done()
      })
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [matchId, uid])
  const { name: myName } = useDisplayName()
  const players = useLiveQuery(
    async () =>
      match
        ? db.players
            .where('teamId')
            .anyOf(match.homeTeamId, match.awayTeamId)
            .toArray()
        : [],
    [match?.homeTeamId, match?.awayTeamId],
  )
  const actions = useLiveQuery(
    () => db.actions.where('matchId').equals(matchId).toArray(),
    [matchId],
  )

  if (matches === undefined || !teams || !players || !actions) return null
  if (!match)
    return (
      <div className="card">
        <p>
          Wedstrijd niet gevonden.{' '}
          <a href="#/matches" className="font-semibold underline">
            Terug naar wedstrijden
          </a>
        </p>
      </div>
    )

  // A normal player only sees statistics, never the live screen.
  if (access === 'view') return <StatsPage matchId={match.id} />

  if (!checked) return <p className="py-6 text-center text-slate-500">Wedstrijd controleren…</p>

  // Someone else is scoring this match right now.
  const lockedBy = liveLockedByOther(match, uid, Date.now())
  if (lockedBy && uid) {
    return (
      <div className="card space-y-3">
        <h2 className="page-title">{lockedBy} scoort al</h2>
        <p className="text-slate-600">
          Twee mensen tegelijk scoren geeft dubbele acties. Neem alleen over als de ander echt
          stopt.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-primary"
            onClick={() =>
              void repo.updateMatch(match.id, { liveBy: uid, liveByName: myName, liveAt: Date.now() })
            }
          >
            Overnemen
          </button>
          <a href={`#/stats/${match.id}`} className="btn inline-flex items-center no-underline">
            Statistieken bekijken
          </a>
          <a href="#/matches" className="btn inline-flex items-center no-underline">
            ← Wedstrijden
          </a>
        </div>
      </div>
    )
  }

  return (
    <LiveScreen
      key={match.id}
      uid={uid}
      myName={myName}
      match={match}
      teams={teams}
      players={players}
      actions={actions}
    />
  )
}

/** Action buttons are always grey; team colours are only used for names, dots and the score. */
const BUTTON_GREY = '#52525b'

/** A big touch button on the live screen (at least 44px, mostly much bigger). */
function PadButton({
  children,
  color,
  textColor,
  onClick,
  disabled,
  className = '',
}: {
  children: ReactNode
  color: string
  textColor?: string
  onClick: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      style={{ background: color, color: textColor ?? textOn(color) }}
      className={`min-h-[56px] rounded-xl px-0.5 text-base font-bold leading-tight shadow-sm transition active:scale-[0.97] disabled:opacity-40 sm:text-lg xl:text-base 2xl:text-lg ${className}`}
    >
      {children}
    </button>
  )
}

function LiveScreen({
  uid,
  myName,
  match,
  teams,
  players,
  actions,
}: {
  uid: string | null
  myName: string
  match: Match
  teams: Team[]
  players: Player[]
  actions: Action[]
}) {
  const [flow, setFlow] = useState<FlowSpec | null>(null)
  const [showPrep, setShowPrep] = useState(false)
  const [editClock, setEditClock] = useState<{ min: string; sec: string; error: string } | null>(null)
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null)

  const clock = useMatchClock(
    match.clockMs,
    match.clockStartedAt,
    (patch) => {
      void repo.updateMatch(match.id, patch)
    },
    match.finishedAt,
  )

  // Keep the screen on while scoring.
  useWakeLock(!match.finishedAt)

  // Verbinding met het tweede scherm (Pi/iPad) voor het doelschema bij een doelpunt.
  const second = useSecondScreen()

  // Tell others that I am scoring (advisory lock, refreshed while this screen is open).
  useEffect(() => {
    // A finished match is only looked at: do not claim it.
    if (!uid || match.finishedAt) return
    const claim = () =>
      void repo.updateMatch(match.id, { liveBy: uid, liveByName: myName, liveAt: Date.now() })
    claim()
    const id = setInterval(claim, 30_000)
    return () => clearInterval(id)
  }, [uid, myName, match.id, match.finishedAt])

  // A toast disappears by itself.
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(t)
  }, [toast])

  const period = match.currentPeriod
  const periods = match.format
  const finished = Boolean(match.finishedAt)
  const gameMs = capGameMs(clock.ms, period)
  const ended = halfEnded(clock.ms, period)

  // At 0:00 the clock stops by itself; the screen then shows 30:00 again.
  useEffect(() => {
    if (clock.running && ended) {
      clock.release()
      // The screen may have been closed when it hit 0:00: keep the moment it really did.
      const left = periodStartMs(period) + HALF_MS - match.clockMs
      const endedAt = Math.min(Date.now(), (match.clockStartedAt ?? Date.now()) + left)
      void repo.updateMatch(match.id, {
        clockMs: periodStartMs(period) + HALF_MS,
        clockStartedAt: undefined,
        periodEnds: withPeriodEnd(match.periodEnds, period, endedAt),
      })
    }
  }, [clock, ended, match.id, match.periodEnds, match.clockMs, match.clockStartedAt, period])

  const ownId = ownTeamId(match)
  const oppId = opponentTeamId(match)
  const teamOf = (id: string) => teams.find((t) => t.id === id)
  const own = ownSide(match) // the side of our own team (HVM)
  const teamColors = matchColors(match)
  const homeColor = teamColors.home
  const awayColor = teamColors.away
  const colors = {
    own: { main: own === 'home' ? homeColor : awayColor },
    opp: { main: own === 'home' ? awayColor : homeColor },
  }
  const result = score(actions, match.homeTeamId, match.awayTeamId)
  // Our own team is always on the left, the opponent on the right.
  const leftSide: Side = own
  const rightSide: Side = own === 'home' ? 'away' : 'home'
  const sideColor = (s: Side) => (s === 'home' ? homeColor : awayColor)
  const sideTeamId = (s: Side) => (s === 'home' ? match.homeTeamId : match.awayTeamId)

  // If a team has exactly one keeper and none is set yet, set it (sequentially
  // to avoid read-modify-write races on the shared activeGoalkeeper object).
  const gkHome = match.activeGoalkeeper.home
  const gkAway = match.activeGoalkeeper.away
  useEffect(() => {
    void (async () => {
      const sides = [
        ['home', match.homeTeamId, gkHome],
        ['away', match.awayTeamId, gkAway],
      ] as const
      for (const [s, tid, current] of sides) {
        const ks = players.filter((p) => p.teamId === tid && p.isGoalkeeper)
        if (!current && ks.length === 1) await repo.setActiveGoalkeeper(match.id, s, ks[0].id)
      }
    })()
  }, [match.id, match.homeTeamId, match.awayTeamId, gkHome, gkAway, players])

  const flash = (text: string, error = false) => setToast({ text, error })

  function toggleClock() {
    if (finished) return
    if (ended) {
      flash(period < periods ? 'Ga eerst naar de volgende helft (+)' : 'De wedstrijd is afgelopen', true)
      return
    }
    // The first Start is the start whistle: remember the real time for the report.
    if (!clock.running && !match.startedAt) void repo.updateMatch(match.id, { startedAt: Date.now() })
    clock.toggle()
  }

  async function changePeriod(delta: 1 | -1) {
    if (finished) return
    const change = periodChange(period, delta, periods, match.periodClock)
    if (!change) return
    if (clock.running && !confirm('De klok loopt nog. Toch van helft wisselen?')) return
    const periodClock = [...(match.periodClock ?? [])]
    periodClock[period - 1] = Math.round(capGameMs(clock.get(), period))
    clock.release()
    await repo.updateMatch(match.id, {
      currentPeriod: change.period,
      clockMs: change.clockMs,
      clockStartedAt: undefined,
      periodClock,
      // Going to the next half: the half that was playing is over (real time, for the report).
      // Going back: that half is being played again, so its end time is dropped.
      periodEnds:
        delta === 1
          ? withPeriodEnd(match.periodEnds, period, Date.now())
          : (match.periodEnds ?? []).slice(0, change.period - 1),
    })
  }

  /** Set the countdown of this half by hand (e.g. the hall clock says something else). */
  async function saveClock() {
    if (!editClock) return
    const remaining = parseCountdown(editClock.min, editClock.sec)
    if (remaining === null)
      return setEditClock({ ...editClock, error: 'Vul een tijd in tussen 00:00 en 30:00.' })
    const next = clockForRemaining(remaining, period)
    const running = clock.running
    clock.release()
    // A running clock keeps running from the new value.
    await repo.updateMatch(match.id, { clockMs: next, clockStartedAt: running ? Date.now() : undefined })
    setEditClock(null)
    flash(`Klok gezet op ${formatClock(remaining)}`)
  }

  async function undo() {
    if (finished) return
    const undone = await repo.undoLast(match.id)
    flash(
      undone === 'timeout'
        ? 'Timeout ongedaan gemaakt'
        : undone
          ? 'Laatste actie ongedaan gemaakt'
          : 'Niets om ongedaan te maken',
      !undone,
    )
  }

  async function finishMatch() {
    if (
      !confirm(
        'Wedstrijd beëindigen? De klok stopt en de wedstrijd is niet meer live. Je kunt hem later heropenen.',
      )
    )
      return
    clock.release()
    await repo.updateMatch(match.id, {
      clockMs: Math.round(clock.get()),
      clockStartedAt: undefined,
      finishedAt: Date.now(),
    })
    flash('Wedstrijd beëindigd')
  }

  async function reopenMatch() {
    await repo.updateMatch(match.id, { finishedAt: undefined })
    flash('Wedstrijd heropend')
  }

  const start = (spec: FlowSpec) => {
    if (finished) return flash('Wedstrijd is beëindigd. Heropen hem om acties te loggen.', true)
    setFlow(spec)
  }
  const single = (side: 'own' | 'opp', type: ActionType): FlowSpec => ({ kind: 'single', side, type })

  /** The button set of one side: extended for our own team, simple for the opponent. */
  function sideButtons(isOwn: boolean, color: string) {
    const gap = 'grid gap-2'
    if (isOwn)
      return (
        <div className="flex flex-1 flex-col gap-2">
          <div className={`${gap} flex-1 grid-cols-2`}>
            <PadButton color={color} onClick={() => start({ kind: 'goal', side: 'own' })}>
              Doelpunt
            </PadButton>
            <PadButton color={color} onClick={() => start({ kind: 'penalty', side: 'own' })}>
              7 meter
            </PadButton>
            <PadButton color={color} onClick={() => start(single('own', 'shot'))}>
              Miss
            </PadButton>
            <PadButton color={color} onClick={() => start(single('own', 'off_target'))}>
              Niet op doel
            </PadButton>
          </div>
          <PadButton color={color} className="min-h-[64px]" onClick={() => start({ kind: 'block', side: 'own' })}>
            Block
          </PadButton>
          <div className="rounded-xl bg-black/20 p-2">
            <div className="mb-1 px-1 text-xs font-bold uppercase tracking-wide text-white/60">
              Fouten last
            </div>
            <div className="grid grid-cols-2 gap-2">
              <PadButton color={BUTTON_GREY} className="!text-xs sm:!text-sm xl:!text-xs 2xl:!text-sm" onClick={() => start(single('own', 'bad_pass'))}>
                Passfout
              </PadButton>
              <PadButton color={BUTTON_GREY} className="!text-xs sm:!text-sm xl:!text-xs 2xl:!text-sm" onClick={() => start(single('own', 'technical_foul'))}>
                Technische fout
              </PadButton>
              <PadButton color={BUTTON_GREY} className="col-span-2 !text-xs sm:!text-sm" onClick={() => start(single('own', 'interception'))}>
                Onderschepping
              </PadButton>
            </div>
          </div>
        </div>
      )
    return (
      <div className="grid flex-1 grid-cols-2 gap-2">
        <PadButton color={color} onClick={() => start({ kind: 'goal', side: 'opp' })}>
          Doelpunt
        </PadButton>
        <PadButton color={color} onClick={() => start({ kind: 'save' })}>
          Stop
        </PadButton>
        <PadButton color={color} onClick={() => start(single('opp', 'off_target'))}>
          Niet op doel
        </PadButton>
        <PadButton color={color} onClick={() => start({ kind: 'penalty', side: 'opp' })}>
          7 meter
        </PadButton>
        <PadButton color={color} className="col-span-2" onClick={() => start({ kind: 'block', side: 'opp' })}>
          Block
        </PadButton>
      </div>
    )
  }

  /** Timeout: the clock stops (by hand it starts again); only counted for the report. */
  async function timeout(side: Side) {
    if (finished) return
    if (timeoutsInPeriod(match.timeouts, sideTeamId(side), period) >= MAX_TIMEOUTS_PER_HALF)
      return flash(
        `${shortName(teamOf(sideTeamId(side)))} heeft al ${MAX_TIMEOUTS_PER_HALF} timeouts gehad in deze helft`,
        true,
      )
    const ms = Math.round(capGameMs(clock.get(), period))
    clock.release()
    if (clock.running) await repo.updateMatch(match.id, { clockMs: ms, clockStartedAt: undefined })
    await repo.addTimeout(match.id, { teamId: sideTeamId(side), clockMs: ms, period })
    flash(`Timeout ${shortName(teamOf(sideTeamId(side)))}. Druk op Start om verder te gaan.`)
  }

  const penalties = activePenalties(actions, gameMs)
  const sideHeader = (side: Side) => {
    const t = teamOf(sideTeamId(side))
    const color = sideColor(side)
    const count = timeoutsInPeriod(match.timeouts, sideTeamId(side), period)
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold">
        <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ background: color, boxShadow: needsOutline(color) ? '0 0 0 1.5px #9ca3af' : undefined }} />
        <span className="min-w-0 flex-1 basis-[calc(100%-1.25rem)] truncate">
          {t?.name ?? '?'} <span className="font-normal text-white/60">· {side === 'home' ? 'Thuis' : 'Uit'}</span>
        </span>
        <button
          type="button"
          onClick={() => void timeout(side)}
          disabled={finished || count >= MAX_TIMEOUTS_PER_HALF}
          className="min-h-11 ml-auto shrink-0 rounded-lg border border-white/30 px-3 text-sm font-bold hover:bg-white/10 disabled:opacity-40"
        >
          Timeout
        </button>
        <span
          className="w-8 text-xs tabular-nums text-white/60"
          aria-label={`Timeouts in deze helft: ${count} van ${MAX_TIMEOUTS_PER_HALF}`}
        >
          {count}/{MAX_TIMEOUTS_PER_HALF}
        </span>
      </div>
    )
  }

  const buttonsLocked = finished

  return (
    <div
      className="live-root fixed inset-x-0 bottom-0 top-[var(--header-h)] z-10 overflow-y-auto text-white"
      style={{ background: '#2a2c30', fontFamily: 'system-ui, sans-serif' }}
    >
      {/* Three layouts: narrow (two button columns, panels below), tablet landscape from 1024px
          (history + buttons fill the screen, panels below), wide from 1280px (all six columns). */}
      <div className="mx-auto grid min-h-full max-w-[1440px] grid-cols-2 content-start gap-3 p-3 lg:grid-cols-[12rem_minmax(0,1fr)_15rem_minmax(0,1fr)] lg:grid-rows-[minmax(34rem,calc(100dvh-9.25rem))_auto_auto] xl:h-full xl:grid-cols-[13rem_minmax(0,1fr)_15rem_minmax(0,1fr)_13rem_12rem] xl:grid-rows-[minmax(0,1fr)_auto]">
        {/* Far left: history of the actions */}
        <div className="order-5 col-span-2 flex max-h-96 min-h-0 min-w-0 flex-col lg:order-1 lg:col-span-1 lg:max-h-none">
          <LiveHistory
            staff={teams.flatMap((t) => t.staff ?? [])}
            match={match}
            actions={actions}
            players={players}
            colorOf={(id) => (id === match.homeTeamId ? homeColor : awayColor)}
            teamLabel={(id) => shortName(teamOf(id))}
          />
        </div>

        {/* Left: clock and the buttons of our own team */}
        <div className="order-2 flex min-h-0 min-w-0 flex-col gap-3">
          <button
            type="button"
            onClick={toggleClock}
            disabled={finished}
            aria-label={clock.running ? 'Stop de klok' : 'Start de klok'}
            style={{ background: clock.running ? '#dc2626' : '#16a34a' }}
            className="h-[88px] w-full shrink-0 rounded-2xl px-4 text-3xl font-extrabold shadow-md transition active:scale-[0.97] disabled:opacity-40"
          >
            {clock.running ? 'Stop' : 'Start'}
          </button>
          {sideHeader(leftSide)}
          <fieldset disabled={buttonsLocked} className={`m-0 flex min-h-0 flex-1 flex-col border-0 p-0 ${buttonsLocked ? 'opacity-40 grayscale' : ''}`}>
            {sideButtons(true, BUTTON_GREY)}
          </fieldset>
        </div>

        {/* Middle: score, half, running suspensions (on a narrow screen the score goes on top) */}
        <div className="contents lg:order-3 lg:flex lg:min-h-0 lg:flex-col lg:gap-3">
          <section className="order-1 col-span-2 rounded-2xl bg-black/30 p-3 text-center lg:order-none" aria-label="Stand">
            <h2 className="text-xs font-bold uppercase tracking-widest text-white/60">Stand</h2>
            <div className="mt-2 grid grid-cols-[1fr_auto_1fr] items-center gap-x-2">
              <span
                className="truncate rounded-md px-2 py-0.5 text-lg font-extrabold"
                style={{ background: sideColor(leftSide), color: textOn(sideColor(leftSide)) }}
              >
                {shortName(teamOf(sideTeamId(leftSide)))}
              </span>
              <span />
              <span
                className="truncate rounded-md px-2 py-0.5 text-lg font-extrabold"
                style={{ background: sideColor(rightSide), color: textOn(sideColor(rightSide)) }}
              >
                {shortName(teamOf(sideTeamId(rightSide)))}
              </span>
              <span className="text-6xl font-extrabold tabular-nums leading-none">{result[leftSide]}</span>
              <span className="text-3xl text-white/40">|</span>
              <span className="text-6xl font-extrabold tabular-nums leading-none">{result[rightSide]}</span>
            </div>
            <div className="mt-1 flex justify-between text-xs text-white/60">
              <span>{leftSide === 'home' ? 'Thuis' : 'Uit'}</span>
              <span>{rightSide === 'home' ? 'Thuis' : 'Uit'}</span>
            </div>
            {finished && (
              <div className="mt-2 flex items-center justify-center gap-2">
                <span className="rounded-full bg-white/15 px-3 py-1 text-sm font-semibold">Beëindigd</span>
                <button
                  type="button"
                  onClick={() => void reopenMatch()}
                  className="min-h-11 rounded-lg border border-white/30 px-3 text-sm font-semibold hover:bg-white/10"
                >
                  Heropenen
                </button>
              </div>
            )}
          </section>

          <div className="order-3 col-span-2 flex min-h-0 flex-col gap-3 lg:order-none lg:flex-1">
          <div className="flex items-center justify-between rounded-xl bg-black/25 p-1" aria-label="Helft">
            <button
              type="button"
              aria-label="Vorige helft"
              onClick={() => void changePeriod(-1)}
              disabled={finished || period <= 1}
              className="min-h-11 min-w-11 rounded-lg px-3 text-2xl font-bold hover:bg-white/10 disabled:opacity-30"
            >
              −
            </button>
            <span className="text-sm font-semibold">{periodLabel(periods, period)}</span>
            <button
              type="button"
              aria-label="Volgende helft"
              onClick={() => void changePeriod(1)}
              disabled={finished || period >= periods}
              className="min-h-11 min-w-11 rounded-lg px-3 text-2xl font-bold hover:bg-white/10 disabled:opacity-30"
            >
              +
            </button>
          </div>

          <button
            type="button"
            onClick={() => void undo()}
            disabled={finished}
            className="min-h-14 rounded-xl border border-white/30 px-3 text-base font-bold hover:bg-white/10 disabled:opacity-30"
          >
            Ongedaan maken
          </button>

          <PenaltyList
            penalties={penalties}
            players={players}
            teams={teams}
            colors={{ own: colors.own.main, opp: colors.opp.main }}
            ownTeamId={ownId}
          />
          {/* Also after the start: a latecomer or an injury must be changeable. */}
          {!finished && (
            <button
              type="button"
              onClick={() => setShowPrep(true)}
              className="min-h-11 rounded-xl border border-white/25 px-3 text-sm font-semibold hover:bg-white/10"
            >
              Voorbereiding
            </button>
          )}
          <button
            type="button"
            onClick={second.toggle}
            className="min-h-11 rounded-xl border border-white/25 px-3 text-sm font-semibold hover:bg-white/10"
            title="Tweede scherm (Pi/iPad) toont het doelschema bij een doelpunt. Tik om aan of uit te zetten."
          >
            Tweede scherm: {second.status === 'verbonden' ? '● verbonden' : second.status === 'uit' ? 'uit' : second.status === 'verbinden' ? 'verbinden…' : '✖ niet verbonden'}
          </button>
          </div>
        </div>

        {/* Right: the opponent, same layout as the left side */}
        <div className="order-2 flex min-h-0 min-w-0 flex-col gap-3 lg:order-4">
          <button
            type="button"
            disabled={finished}
            onClick={() => {
              const left = Math.round(countdownMs(clock.get(), period) / 1000)
              setEditClock({ min: String(Math.floor(left / 60)), sec: String(left % 60).padStart(2, '0'), error: '' })
            }}
            className="relative flex h-[88px] w-full shrink-0 items-center justify-center rounded-2xl bg-black/30 px-3 text-5xl font-bold tabular-nums hover:bg-black/40 disabled:opacity-60 sm:text-6xl"
            aria-label={`Wedstrijdklok ${formatClock(countdownMs(clock.ms, period))}, tik om aan te passen`}
            title="Tik om de klok aan te passen"
          >
            {formatClock(countdownMs(clock.ms, period))}
            {!finished && (
              <span aria-hidden className="absolute right-3 top-2 text-base font-normal text-white/40">
                ✎
              </span>
            )}
          </button>
          {sideHeader(rightSide)}
          <fieldset disabled={buttonsLocked} className={`m-0 flex min-h-0 flex-1 flex-col border-0 p-0 ${buttonsLocked ? 'opacity-40 grayscale' : ''}`}>
            {sideButtons(false, BUTTON_GREY)}
          </fieldset>
        </div>

        {/* Right: top scorers */}
        <div className="order-6 flex max-h-96 min-h-0 min-w-0 flex-col gap-3 lg:order-7 lg:col-span-2 xl:order-5 xl:col-span-1 xl:max-h-none">
          <ScorersPanel
            opponent={topScorerRows(actions, oppId)}
            own={topScorerRows(actions, ownId)}
            players={players}
            colors={{ own: colors.own.main, opp: colors.opp.main }}
            actions={actions}
          />
        </div>

        {/* Far right: mistakes and cards per player, next to the top scorers */}
        <div className="order-6 flex max-h-96 min-h-0 min-w-0 flex-col gap-3 lg:order-7 lg:col-span-2 xl:order-6 xl:col-span-1 xl:max-h-none">
          <FoulsPanel
            opponent={foulCardRows(actions, oppId)}
            own={foulCardRows(actions, ownId)}
            players={players}
            actions={actions}
            format={match.format}
            colors={{ own: colors.own.main, opp: colors.opp.main }}
          />
        </div>

        {/* Bottom: one row from the history to the stats panel: cards, 2 minutes, ending the match */}
        <div className="order-4 col-span-2 grid grid-cols-2 gap-2 sm:grid-cols-5 lg:order-6 lg:col-span-4 xl:order-7 xl:col-span-6">
          <PadButton
            color="#eab308"
            textColor="#111"
            disabled={buttonsLocked}
            className={buttonsLocked ? 'grayscale' : ''}
            onClick={() => start({ kind: 'card', type: 'yellow_card' })}
          >
            Geel
          </PadButton>
          <PadButton
            color="#52525b"
            disabled={buttonsLocked}
            className={buttonsLocked ? 'grayscale' : ''}
            onClick={() => start({ kind: 'card', type: 'suspension' })}
          >
            2 Min
          </PadButton>
          <PadButton
            color="#dc2626"
            disabled={buttonsLocked}
            className={buttonsLocked ? 'grayscale' : ''}
            onClick={() => start({ kind: 'card', type: 'red_card' })}
          >
            Rood
          </PadButton>
          <PadButton
            color="#2563eb"
            disabled={buttonsLocked}
            className={buttonsLocked ? 'grayscale' : ''}
            onClick={() => start({ kind: 'card', type: 'blue_card' })}
          >
            Blauw
          </PadButton>
          <button
            type="button"
            onClick={() => void finishMatch()}
            disabled={finished}
            className="min-h-[56px] w-full rounded-xl border border-red-400/60 px-3 font-bold text-red-200 hover:bg-red-500/20 disabled:opacity-30"
          >
            Wedstrijd beëindigen
          </button>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-none fixed top-16 left-1/2 z-40 -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold shadow-lg ${
          toast ? '' : 'hidden'
        }`}
        style={{ background: toast?.error ? '#7f1d1d' : '#374151', color: '#fff' }}
      >
        {toast?.text}
      </div>

      {editClock && (
        <Overlay label="Klok aanpassen" onClose={() => setEditClock(null)}>
          <form
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#1f2124] p-4 text-white shadow-2xl"
            onSubmit={(e) => {
              e.preventDefault()
              void saveClock()
            }}
          >
            <h2 className="mb-1 text-xl font-bold">Klok aanpassen</h2>
            <p className="mb-3 text-sm text-white/60">
              Zet de tijd die nog over is in deze helft ({periodLabel(periods, period)}).
              {clock.running ? ' De klok loopt daarna gewoon door.' : ''}
            </p>
            <div className="flex items-center justify-center gap-2 text-4xl font-bold tabular-nums">
              <input
                autoFocus
                inputMode="numeric"
                aria-label="Minuten"
                value={editClock.min}
                onChange={(e) => setEditClock({ ...editClock, min: e.target.value, error: '' })}
                onFocus={(e) => e.target.select()}
                className="w-24 rounded-lg border border-white/25 bg-black/30 text-center text-4xl text-white"
              />
              <span>:</span>
              <input
                inputMode="numeric"
                aria-label="Seconden"
                value={editClock.sec}
                onChange={(e) => setEditClock({ ...editClock, sec: e.target.value, error: '' })}
                onFocus={(e) => e.target.select()}
                className="w-24 rounded-lg border border-white/25 bg-black/30 text-center text-4xl text-white"
              />
            </div>
            {editClock.error && <p className="mt-2 text-sm font-semibold text-red-300">{editClock.error}</p>}
            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                className="min-h-12 flex-1 rounded-lg bg-white/15 px-4 font-bold hover:bg-white/25"
              >
                Opslaan
              </button>
              <button
                type="button"
                onClick={() => setEditClock(null)}
                className="min-h-12 rounded-lg border border-white/30 px-4 font-semibold hover:bg-white/10"
              >
                Annuleren
              </button>
            </div>
          </form>
        </Overlay>
      )}

      {showPrep && (
        <Overlay label="Voorbereiding" onClose={() => setShowPrep(false)}>
          <div className="max-h-full w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="page-title">Voorbereiding</h2>
              <button className="btn btn-primary" onClick={() => setShowPrep(false)}>
                Klaar
              </button>
            </div>
            <MatchPrep match={match} />
          </div>
        </Overlay>
      )}

      {flow && (
        <FlowSheet
          spec={flow}
          match={match}
          teams={teams}
          players={players}
          actions={actions}
          getClockMs={() => capGameMs(clock.get(), period)}
          onClose={(message) => {
            setFlow(null)
            if (message) flash(message)
          }}
        />
      )}
    </div>
  )
}
