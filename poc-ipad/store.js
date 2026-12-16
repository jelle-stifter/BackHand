// Opslag: een logbestand (goals.jsonl), elke regel is een gebeurtenis.
// Elke gebeurtenis wordt eerst naar schijf geschreven (fsync) en pas daarna bevestigd.
// Bij het opstarten worden alle regels opnieuw afgespeeld. Zo gaat niets verloren bij een herstart.
import fs from 'node:fs'
import path from 'node:path'

export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'goals.jsonl')
  const goals = new Map()

  // Beslist of een gebeurtenis iets verandert (idempotent: dubbel versturen doet niets).
  function wouldChange(e) {
    if (e.type === 'goal') return !goals.has(e.id)
    if (e.type === 'details') {
      const g = goals.get(e.id)
      if (!g) return false
      if (g.status === 'saved') return false // opgeslagen blijft opgeslagen
      return !(g.status === e.status && JSON.stringify(g.details) === JSON.stringify(e.details))
    }
    return false
  }

  function apply(e) {
    if (e.type === 'goal') {
      goals.set(e.id, {
        id: e.id,
        number: e.number,
        createdAt: e.createdAt,
        kind: e.kind, // 'doel' = invoer zoals de schotkaart in het rapport (vanuit de Backhand-app), anders het proefformulier
        init: e.init, // beginwaarden vanuit de app (schietpositie)
        name: e.name, // naam van de speler (alleen als de app die kent)
        label: e.label, // kopje op het tweede scherm (Goal, Gestopt, Naast, ...), alleen bij kind='doel'
        status: 'pending',
        details: null,
        updatedAt: e.createdAt,
      })
    } else if (e.type === 'details') {
      const g = goals.get(e.id)
      g.status = e.status
      g.details = e.details
      g.updatedAt = e.at
    }
  }

  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line.trim()) continue
      let e
      try {
        e = JSON.parse(line)
      } catch {
        continue // half geschreven regel (stroomuitval): overslaan
      }
      if (wouldChange(e)) apply(e)
    }
    // Eindigt het bestand zonder nieuwe regel (afgebroken schrijfactie)? Dan eerst een regeleinde.
    const buf = fs.readFileSync(file)
    if (buf.length > 0 && buf[buf.length - 1] !== 0x0a) fs.appendFileSync(file, '\n')
  }

  const fd = fs.openSync(file, 'a')

  function commit(e) {
    if (!wouldChange(e)) return false
    fs.writeSync(fd, JSON.stringify(e) + '\n')
    fs.fsyncSync(fd)
    apply(e)
    return true
  }

  return {
    file,
    all: () => [...goals.values()].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)),
    get: (id) => goals.get(id),
    addGoal(id, number, createdAt, kind, init, label, name) {
      return commit({ type: 'goal', id, number, createdAt, ...(kind ? { kind } : {}), ...(init ? { init } : {}), ...(label ? { label } : {}), ...(name ? { name } : {}) })
    },
    setDetails(id, status, details, at) {
      return commit({ type: 'details', id, status, details, at })
    },
    close() {
      fs.closeSync(fd)
    },
  }
}
