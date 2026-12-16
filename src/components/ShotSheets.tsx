import { ShotPicture } from './ShotOverview'
import { KIND_LABEL, KINDS, summarize, type ShotKind, type ShotRecord } from '../lib/shotMap'
import { ownTeamId } from '../lib/ownTeam'
import type { Match, Player } from '../types'

const pct = (goals: number, total: number) => (total === 0 ? '–' : `${Math.round((goals / total) * 100)}%`)

function Line({ shots }: { shots: ShotRecord[] }) {
  const s = summarize(shots)
  return (
    <>
      {s.goals}/{s.total} ({pct(s.goals, s.total)}) · {s.stops} gestopt · {s.misses} naast
    </>
  )
}

/**
 * Schotbeelden per speler voor het afdrukken/PDF: A4 staand, een pagina per soort schot
 * (veld, penalty, break, SMU). Per pagina eerst het hele team, daarna elke speler met schoten van die soort.
 * Alleen zichtbaar bij het afdrukken; op het scherm staat het buiten beeld.
 */
export default function ShotSheets({
  match,
  teamName,
  players,
  shots,
}: {
  match: Match
  teamName: (id: string) => string
  players: Player[]
  shots: ShotRecord[]
}) {
  const teamId = ownTeamId(match)
  const own = shots.filter((s) => s.teamId === teamId)
  const who = (id: string) => {
    const p = players.find((x) => x.id === id)
    return p ? `#${p.number} ${p.name}` : 'Onbekende speler'
  }
  const number = (id: string) => players.find((x) => x.id === id)?.number ?? 999

  return (
    <div className="shotsheet-root print-only">
      {own.length === 0 && (
        <section className="shotsheet-page">
          <header className="shotsheet-head">
            <h2>Schotbeelden · {teamName(teamId)}</h2>
          </header>
          <p className="shotsheet-empty">Geen schoten voor dit team in deze wedstrijd.</p>
        </section>
      )}
      {KINDS.filter((k: ShotKind) => own.some((s) => s.kind === k)).map((kind: ShotKind) => {
        const ofKind = own.filter((s) => s.kind === kind)
        const ids = [...new Set(ofKind.map((s) => s.playerId))].sort((a, b) => number(a) - number(b))
        return (
          <section key={kind} className="shotsheet-page" aria-label={KIND_LABEL[kind]}>
            <header className="shotsheet-head">
              <h2>
                {KIND_LABEL[kind]} · {teamName(teamId)}
              </h2>
              <div>
                {match.date.split('-').reverse().join('-')} · {teamName(match.homeTeamId)} – {teamName(match.awayTeamId)}
              </div>
            </header>
            {ofKind.length === 0 ? (
              <p className="shotsheet-empty">Geen schoten van dit soort.</p>
            ) : (
              <div className="shotsheet-grid">
                <div className="shotsheet-card shotsheet-total">
                  <div className="shotsheet-name">Hele team</div>
                  <div className="shotsheet-sum">
                    <Line shots={ofKind} />
                  </div>
                  <ShotPicture compact shots={ofKind} label={`${KIND_LABEL[kind]}, hele team`} />
                </div>
                {ids.map((id) => {
                  const mine = ofKind.filter((s) => s.playerId === id)
                  return (
                    <div key={id || 'onbekend'} className="shotsheet-card">
                      <div className="shotsheet-name">{who(id)}</div>
                      <div className="shotsheet-sum">
                        <Line shots={mine} />
                      </div>
                      <ShotPicture compact shots={mine} label={`${KIND_LABEL[kind]}, ${who(id)}`} />
                    </div>
                  )
                })}
              </div>
            )}
            <p className="shotsheet-legend">
              Zwart = doelpunt, rood = gestopt of naast. Lijn: schietpositie (stip) via de stuit (open cirkel) naar het
              vak in het doel (rechts, gezien vanuit de schutter).
            </p>
          </section>
        )
      })}
    </div>
  )
}
