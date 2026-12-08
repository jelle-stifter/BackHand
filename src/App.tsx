import { useEffect, useState } from 'react'
import TeamsPage from './pages/TeamsPage'
import MatchesPage from './pages/MatchesPage'
import LivePage from './pages/LivePage'
import StatsPage from './pages/StatsPage'
import SeasonPage from './pages/SeasonPage'
import SheetPage from './pages/SheetPage'
import HomePage from './pages/HomePage'
import PlayerPage from './pages/PlayerPage'
import LoginPage from './pages/LoginPage'
import AccountPage from './pages/AccountPage'
import RunningMatchBar from './components/RunningMatchBar'
import { useAuth } from './hooks/useAuth'
import { onlineEnabled, supabase } from './lib/supabase'
import { saveMemberships } from './lib/membershipCache'
import { startSyncEngine } from './lib/syncEngine'
import { useSyncStatus } from './hooks/useSyncStatus'
import { useDisplayName } from './hooks/useDisplayName'
import { useInstallPrompt } from './hooks/useInstallPrompt'
import { currentTheme, setTheme, type Theme } from './lib/theme'

const ROUTES = [
  { path: '#/home', label: 'Overzicht' },
  { path: '#/matches', label: 'Wedstrijden' },
  { path: '#/season', label: 'Seizoen' },
  { path: '#/teams', label: 'Teams' },
] as const

function useHash() {
  const [hash, setHash] = useState(window.location.hash || '#/home')
  useEffect(() => {
    const on = () => setHash(window.location.hash || '#/home')
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

export default function App() {
  const hash = useHash()
  const { session } = useAuth()
  const sync = useSyncStatus()
  const { name: myName } = useDisplayName()
  const installApp = useInstallPrompt()
  const userId = session?.user.id
  const [theme, setThemeState] = useState<Theme>(currentTheme)
  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    setThemeState(next)
  }

  // Automatic sync while logged in (also queues changes made without internet).
  useEffect(() => {
    if (!userId) return
    return startSyncEngine()
  }, [userId])
  const matchId = /^#\/match\/([^/?]+)/.exec(hash)?.[1] ?? null
  const statsId = /^#\/stats\/([^/?]+)/.exec(hash)?.[1] ?? null
  const playerId = /^#\/player\/([^/?]+)/.exec(hash)?.[1] ?? null
  const sheetId = /^#\/sheet\/([^/?]+)/.exec(hash)?.[1] ?? null

  return (
    <div className="flex min-h-screen flex-col">
      <header className="app-header text-white" style={{ background: 'var(--nav)' }}>
        {/* On a phone the menu gets its own row, so no item is cut off (height: --header-h). */}
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 max-[480px]:h-[var(--header-h)] max-[480px]:flex-wrap max-[480px]:content-start max-[480px]:gap-y-0 sm:gap-8 sm:px-4">
          <a href="#/home" className="flex min-h-11 items-center gap-2.5 no-underline">
            <img src="/favicon.svg" alt="" aria-hidden className="h-8 w-8" />
            <span className="hidden text-lg font-bold tracking-tight text-white sm:inline">
              Backhand
            </span>
          </a>
          <nav className="flex h-full min-w-0 gap-0.5 overflow-x-auto max-[480px]:order-last max-[480px]:h-11 max-[480px]:w-full max-[480px]:justify-between max-[480px]:[scrollbar-width:none] sm:gap-1" aria-label="Hoofdmenu">
            {ROUTES.map((r) => {
              const active =
                hash.startsWith(r.path) ||
                (r.path === '#/matches' && (matchId !== null || statsId !== null || sheetId !== null)) ||
                (r.path === '#/season' && playerId !== null)
              return (
                <a
                  key={r.path}
                  href={r.path}
                  aria-current={active ? 'page' : undefined}
                  className="flex min-h-11 items-center self-center rounded-md px-2.5 text-sm font-medium no-underline max-[360px]:px-1.5 sm:px-3.5"
                  style={{
                    color: active ? '#fff' : '#94a3b8',
                    background: active ? 'rgb(255 255 255 / 0.1)' : 'transparent',
                  }}
                >
                  {r.label}
                </a>
              )
            })}
          </nav>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Schakel naar licht thema' : 'Schakel naar donker thema'}
            title={theme === 'dark' ? 'Licht thema' : 'Donker thema'}
            className="ml-auto flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-lg text-slate-300 transition hover:bg-white/10 hover:text-white active:bg-white/20"
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
          {onlineEnabled && (
            <div className="flex items-center gap-2 text-sm">
              {session ? (
                <>
                  <span
                    className="hidden max-w-32 truncate font-semibold text-white sm:inline"
                    title="Jouw naam (te wijzigen bij Online)"
                  >
                    {myName}
                  </span>
                  {sync.state !== 'idle' || sync.pending > 0 ? (
                    <span
                      className={`sm:hidden text-lg leading-none ${
                        sync.state === 'error'
                          ? 'text-red-400'
                          : sync.state === 'offline'
                            ? 'text-amber-300'
                            : 'text-gray-300'
                      }`}
                      role="status"
                      aria-label={
                        sync.state === 'offline'
                          ? `Offline, ${sync.pending} wijzigingen wachten`
                          : sync.state === 'error'
                            ? 'Synchronisatiefout'
                            : 'Synchroniseren'
                      }
                    >
                      ●
                    </span>
                  ) : null}
                  {sync.state !== 'idle' || sync.pending > 0 ? (
                    <span
                      className="hidden text-xs text-slate-300 sm:inline"
                      role="status"
                      title={sync.message || undefined}
                    >
                      {sync.state === 'offline'
                        ? `Offline · ${sync.pending} wachten`
                        : sync.state === 'error'
                          ? 'Sync-fout'
                          : sync.pending > 0
                            ? `${sync.pending} versturen…`
                            : 'Synchroniseren…'}
                    </span>
                  ) : null}
                  <a
                    href="#/account"
                    className="flex min-h-11 items-center rounded-md px-2.5 font-medium text-slate-300 no-underline transition hover:bg-white/10 hover:text-white active:bg-white/20"
                  >
                    Online
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        sync.pending > 0 &&
                        !confirm(
                          `${sync.pending} wijziging(en) zijn nog niet verzonden. Log je met een ander account in, dan worden ze niet geüpload. Toch uitloggen?`,
                        )
                      )
                        return
                      // Forget the role on this device only when you log out on purpose.
                      saveMemberships(null, [])
                      void supabase?.auth.signOut()
                    }}
                    className="min-h-11 cursor-pointer rounded-md px-2.5 font-medium text-slate-300 transition hover:bg-white/10 hover:text-white active:bg-white/20"
                  >
                    Uitloggen
                  </button>
                </>
              ) : (
                <a
                  href="#/login"
                  className="flex min-h-11 items-center rounded-md px-2.5 font-medium text-slate-300 no-underline transition hover:bg-white/10 hover:text-white active:bg-white/20"
                >
                  Inloggen
                </a>
              )}
            </div>
          )}
        </div>
      </header>
      <RunningMatchBar currentMatchId={matchId} />
      <main className="mx-auto w-full max-w-6xl flex-1 p-4 md:py-8">
        <h1 className="sr-only">
          Backhand: {hash.startsWith('#/login') || hash.startsWith('#/account') ? 'Online' : ROUTES.find((r) => hash.startsWith(r.path))?.label ??
            (matchId ? 'Live wedstrijd' : statsId ? 'Statistieken' : sheetId ? 'Rapport' : playerId ? 'Speler' : 'Overzicht')}
        </h1>
        {hash.startsWith('#/login') ? (
          session ? (
            <p className="py-10 text-center">
              Ingelogd als <strong>{myName}</strong>.{' '}
              <a href="#/home">Naar overzicht</a>
            </p>
          ) : (
            <LoginPage />
          )
        ) : hash.startsWith('#/account') ? (
          session ? (
            <AccountPage />
          ) : (
            <LoginPage />
          )
        ) : playerId ? (
          <PlayerPage key={playerId} playerId={playerId} />
        ) : sheetId ? (
          <SheetPage key={sheetId} matchId={sheetId} />
        ) : statsId ? (
          <StatsPage key={statsId} matchId={statsId} />
        ) : matchId ? (
          <LivePage key={matchId} matchId={matchId} />
        ) : hash.startsWith('#/season') ? (
          <SeasonPage />
        ) : hash.startsWith('#/teams') ? (
          <TeamsPage />
        ) : hash.startsWith('#/matches') ? (
          <MatchesPage />
        ) : (
          <HomePage />
        )}
      </main>
      <footer className="app-footer">
        <strong>Backhand</strong> · handbalstatistieken · Gemaakt door{' '}
        <strong>Jelle Stifter</strong>
        {installApp.canInstall && (
          <>
            {' · '}
            <button type="button" className="font-semibold underline" onClick={() => void installApp.install()}>
              App installeren
            </button>
          </>
        )}
      </footer>
    </div>
  )
}
