import { useState } from 'react'
import { supabase } from '../lib/supabase'

// Gebruikersnaam + wachtwoord: Supabase wil een e-mailadres, dus we maken er een
// vast (nep)adres van. Er wordt nooit een mail naar verstuurd.
const USERNAME_DOMAIN = 'backhand.netlify.app'
const toEmail = (name: string) => `${name.trim().toLowerCase()}@${USERNAME_DOMAIN}`
/** Supabase answers in English; give the common cases in Dutch. */
function dutch(message: string): string {
  if (message === 'Invalid login credentials') return 'Gebruikersnaam of wachtwoord klopt niet.'
  if (/already registered/i.test(message)) return 'Deze gebruikersnaam is al in gebruik.'
  if (/fetch|network|load failed/i.test(message)) return 'Geen verbinding. Controleer je internet en probeer opnieuw.'
  if (/rate limit|too many/i.test(message)) return 'Te veel pogingen. Wacht even en probeer opnieuw.'
  return `Inloggen is niet gelukt (${message}).`
}
const validUsername = (name: string) => /^[a-z0-9._-]{3,30}$/i.test(name.trim())

export default function LoginPage() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [status, setStatus] = useState<'idle' | 'sending' | 'confirm' | 'error'>('idle')
  const [error, setError] = useState('')

  async function google() {
    if (!supabase) return
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    })
    if (error) {
      setError(dutch(error.message))
      setStatus('error')
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    if (!validUsername(username)) {
      setError('Gebruikersnaam: 3 tot 30 tekens, alleen letters, cijfers, punt, streepje of underscore.')
      setStatus('error')
      return
    }
    setStatus('sending')
    setError('')
    const creds = { email: toEmail(username), password }
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword(creds)
      if (error) {
        setError(dutch(error.message))
        setStatus('error')
      } else {
        setStatus('idle')
      }
      return
    }
    const { data, error } = await supabase.auth.signUp({
      ...creds,
      options: { data: { display_name: username.trim() } },
    })
    if (error) {
      setError(dutch(error.message))
      setStatus('error')
    } else if (!data.session) {
      // E-mailbevestiging staat aan in Supabase: eerst de mail bevestigen.
      setStatus('confirm')
    } else {
      setStatus('idle')
    }
  }

  return (
    <div className="mx-auto max-w-sm py-10">
      <h2 className="mb-1 text-2xl font-bold">Inloggen</h2>
      <button
        type="button"
        onClick={google}
        className="mb-4 mt-4 flex min-h-11 w-full items-center justify-center gap-3 cursor-pointer rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 shadow-sm transition hover:border-slate-400 hover:bg-slate-50 hover:shadow active:scale-[0.98] active:bg-slate-100"
      >
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
          <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/>
          <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/>
          <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/>
          <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.500 42.600 14.600 48 24 48z"/>
        </svg>
        Doorgaan met Google
      </button>
      <p className="mb-3 text-center text-xs text-slate-500">
        of met gebruikersnaam en wachtwoord
      </p>
      {status === 'confirm' ? (
        <p role="status" className="rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">
          Je account is gemaakt maar nog niet actief. Vraag de beheerder van de app om het te activeren.
        </p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="login-email">
            Gebruikersnaam
          </label>
          <input
            id="login-email"
            type="text"
            required
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 px-3"
          />
          <label className="block text-sm font-medium" htmlFor="login-password">
            Wachtwoord
          </label>
          <input
            id="login-password"
            type="password"
            required
            minLength={6}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-11 w-full rounded-lg border border-slate-300 px-3"
          />
          {mode === 'signup' && (
            <p className="text-xs text-slate-500">Minimaal 6 tekens.</p>
          )}
          <button
            type="submit"
            disabled={status === 'sending'}
            className="min-h-11 w-full cursor-pointer rounded-lg font-semibold text-white transition hover:brightness-110 active:scale-[0.98] active:brightness-90 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:brightness-100"
            style={{ background: 'var(--brand)' }}
          >
            {status === 'sending' ? 'Bezig…' : mode === 'login' ? 'Inloggen' : 'Account maken'}
          </button>
          {status === 'error' && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'signup' : 'login')
              setStatus('idle')
              setError('')
            }}
            className="w-full cursor-pointer text-sm font-medium text-slate-600 underline"
          >
            {mode === 'login' ? 'Nog geen account? Account maken' : 'Al een account? Inloggen'}
          </button>
        </form>
      )}
      <p className="mt-6 text-xs text-slate-500">
        Inloggen is optioneel. Zonder account werkt Backhand lokaal op dit apparaat, ook offline.
      </p>
    </div>
  )
}
