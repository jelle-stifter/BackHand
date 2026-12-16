// Proefversie: HTTPS + WSS server. Enige dependency: ws.
import https from 'node:https'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { openStore } from './store.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8443)
const HOST = process.env.HOST || '0.0.0.0' // alle netwerkkaarten, geen vast IP in de code
const CERT = process.env.CERT || path.join(here, 'certs', 'server.pem')
const KEY = process.env.KEY || path.join(here, 'certs', 'server-key.pem')
const DATA_DIR = process.env.DATA_DIR || path.join(here, 'data')
const TEST_HTTP = process.env.POC_TEST_HTTP === '1' // alleen voor geautomatiseerde tests
const HTTP_PORT = Number(process.env.HTTP_PORT || 8080) // gewone http, zonder certificaat (standaard voor iPad/Pi)

export const POSITIONS = ['LH', 'RH', 'LO', 'RO', 'M', 'C', 'CC', 'BR', 'P']
export const ATTACK_TYPES = ['positie', 'tegenaanval', 'snelle', 'overtal', 'ondertal']

// Alleen deze bestanden worden aangeboden (geen padtruc mogelijk).
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/laptop': ['laptop.html', 'text/html; charset=utf-8'],
  '/ipad': ['ipad.html', 'text/html; charset=utf-8'],
  '/common.js': ['common.js', 'text/javascript; charset=utf-8'],
  '/laptop.js': ['laptop.js', 'text/javascript; charset=utf-8'],
  '/ipad.js': ['ipad.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
}

const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1']
const ID_RE = /^[a-z0-9-]{8,64}$/

const num3 = (n) => Math.round(n * 1000) / 1000
function cleanPoint(p) {
  if (!p || typeof p !== 'object' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null
  return { x: num3(Math.min(1, Math.max(0, p.x))), y: num3(Math.min(1, Math.max(0, p.y))) }
}

// Details van het tweede scherm. Alleen bekende velden, met grenzen (de server vertrouwt de invoer niet).
function cleanDetails(d) {
  if (!d || typeof d !== 'object') return null
  const out = {}
  if (POSITIONS.includes(d.position)) out.position = d.position
  if (Number.isInteger(d.corner) && d.corner >= 0 && d.corner <= 8) out.corner = d.corner
  if (ATTACK_TYPES.includes(d.attackType)) out.attackType = d.attackType
  if (d.assist === 'none') out.assist = 'none'
  else if (Number.isInteger(d.assist) && d.assist >= 1 && d.assist <= 99) out.assist = d.assist
  // Schotkaart zoals in het rapport: schietpositie, stuit, baltraject (null = leeggemaakt), notitie.
  for (const k of ['shooter', 'bounce']) {
    if (d[k] === null) out[k] = null
    else if (cleanPoint(d[k])) out[k] = cleanPoint(d[k])
  }
  if (d.path === null) out.path = null
  else if (Array.isArray(d.path)) {
    const pts = d.path.slice(0, 600).map(cleanPoint).filter(Boolean)
    out.path = pts.length > 1 ? pts : null
  }
  if (typeof d.note === 'string') out.note = d.note.trim().slice(0, 500)
  return out
}

// Een kromme aanvraag (bv. "//") mag de server niet laten crashen.
function parseUrl(raw) {
  try {
    return new URL(raw, 'http://x')
  } catch {
    return new URL('http://x/ongeldig')
  }
}

export function startServer({ port = PORT, host = HOST, dataDir = DATA_DIR, cert = CERT, key = KEY, plainHttp = TEST_HTTP, httpPort } = {}) {
  const store = openStore(dataDir)
  const handler = (req, res) => {
    const url = parseUrl(req.url)
    const entry = Object.hasOwn(FILES, url.pathname) ? FILES[url.pathname] : null
    if (req.method !== 'GET' || !entry) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Niet gevonden')
      return
    }
    fs.readFile(path.join(here, 'public', entry[0]), (err, buf) => {
      if (err) {
        res.writeHead(500)
        res.end('Fout')
        return
      }
      res.writeHead(200, { 'content-type': entry[1], 'cache-control': 'no-store' })
      res.end(buf)
    })
  }
  const server = plainHttp
    ? http.createServer(handler)
    : https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, handler)

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })
  const attach = (srv) =>
    srv.on('upgrade', (req, socket, head) => {
      const url = parseUrl(req.url)
      const role = url.searchParams.get('role')
      if (url.pathname !== '/ws' || (role !== 'laptop' && role !== 'ipad')) {
        socket.destroy()
        return
      }
      // Alleen de laptop zelf mag doelpunten insturen; vanaf het netwerk kan niemand nepmeldingen sturen.
      if (role === 'laptop' && !LOOPBACK.includes(req.socket.remoteAddress)) {
        socket.destroy()
        return
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.role = role
        wss.emit('connection', ws)
      })
    })
  attach(server)
  // Tweede poort met gewone http (geen certificaat nodig): zelfde pagina's, zelfde opslag, zelfde verbindingen.
  const plain = httpPort === undefined ? null : http.createServer(handler)
  if (plain) attach(plain)

  const send = (ws, msg) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(msg))
  }
  const broadcast = (msg) => wss.clients.forEach((c) => send(c, msg))
  const presence = () => {
    const p = { t: 'presence', laptop: 0, ipad: 0 }
    wss.clients.forEach((c) => {
      if (c.readyState === 1) p[c.role]++
    })
    return p
  }

  wss.on('connection', (ws) => {
    ws.isAlive = true
    ws.on('pong', () => (ws.isAlive = true))
    send(ws, { t: 'hello', goals: store.all() })
    broadcast(presence())

    ws.on('message', (raw) => {
      ws.isAlive = true
      let m
      try {
        m = JSON.parse(raw.toString())
      } catch {
        return
      }
      if (!m || typeof m !== 'object') return
      if (m.t === 'ping') return send(ws, { t: 'pong' })
      if (typeof m.id !== 'string' || !ID_RE.test(m.id)) return

      if (m.t === 'goal' && ws.role === 'laptop') {
        const number = Number(m.number)
        if (!Number.isInteger(number) || number < (m.kind === 'doel' ? 0 : 1) || number > 99) return send(ws, { t: 'nack', id: m.id })
        const ts = Number.isFinite(m.ts) && Math.abs(m.ts - Date.now()) < 7 * 24 * 3600e3 ? m.ts : Date.now()
        const kind = m.kind === 'doel' ? 'doel' : undefined
        const init = kind && m.init && cleanPoint(m.init.shooter) ? { shooter: cleanPoint(m.init.shooter) } : undefined
        // Kopje (Goal, Gestopt, Naast, ...): alleen letters, cijfers, spaties en een paar tekens, hoogstens 24.
        const label = kind && typeof m.label === 'string' && /^[\p{L}\p{N} ()+.-]{1,24}$/u.test(m.label) ? m.label : undefined
        const name = kind && typeof m.name === 'string' && /^[\p{L}\p{N} .'()-]{1,40}$/u.test(m.name.trim()) ? m.name.trim() : undefined
        const isNew = store.addGoal(m.id, number, ts, kind, init, label, name)
        send(ws, { t: 'ack', id: m.id })
        if (isNew) broadcast({ t: 'goal', goal: store.get(m.id) })
      } else if (m.t === 'submit' && ws.role === 'ipad') {
        if (!store.get(m.id) || (m.status !== 'saved' && m.status !== 'later')) return send(ws, { t: 'nack', id: m.id })
        const changed = store.setDetails(m.id, m.status, cleanDetails(m.data), Date.now())
        send(ws, { t: 'ack', id: m.id })
        if (changed) broadcast({ t: 'update', goal: store.get(m.id) })
      }
    })
    ws.on('close', () => broadcast(presence()))
    ws.on('error', () => {})
  })

  // Dode verbindingen (kabel eruit) opruimen.
  const beat = setInterval(() => {
    wss.clients.forEach((c) => {
      if (!c.isAlive) return c.terminate()
      c.isAlive = false
      c.ping()
    })
  }, 5000)

  const listen = (srv, p) =>
    new Promise((resolve, reject) => {
      srv.once('error', reject)
      srv.listen(p, host, () => resolve())
    })
  return listen(server, port)
    .then(() => (plain ? listen(plain, httpPort) : undefined))
    .then(() => ({
      server,
      port: server.address().port,
      httpPort: plain ? plain.address().port : undefined,
      store,
      close: () =>
        new Promise((r) => {
          clearInterval(beat)
          wss.clients.forEach((c) => c.terminate())
          wss.close()
          let open = plain ? 2 : 1
          const done = () => {
            if (--open === 0) {
              store.close()
              r()
            }
          }
          server.close(done)
          server.closeAllConnections?.()
          if (plain) {
            plain.close(done)
            plain.closeAllConnections?.()
          }
        }),
    }))
}

function printUrls(s, secure) {
  console.log('Server draait. Open op de iPad (zelfde netwerk of kabel) een van deze adressen:')
  const names = [`${os.hostname().toLowerCase()}.local`]
  for (const list of Object.values(os.networkInterfaces()))
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) names.push(a.address)
  const web = s.httpPort ?? s.port
  const scheme = s.httpPort !== undefined || TEST_HTTP ? 'http' : 'https'
  console.log(`  Laptop: ${scheme}://localhost:${web}/laptop`)
  for (const n of names) console.log(`  Tweede scherm: ${scheme}://${n}:${web}/ipad`)
  if (secure) console.log(`  (Met certificaat kan ook: https://localhost:${s.port}/ipad)`)
  console.log(`Gegevens: ${path.join(DATA_DIR, 'goals.jsonl')}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Zonder certificaat: alleen gewone http (geen installatie nodig). Met certificaat: ook https op de andere poort.
  const secure = !TEST_HTTP && fs.existsSync(CERT) && fs.existsSync(KEY)
  const opts = TEST_HTTP ? {} : secure ? { httpPort: HTTP_PORT } : { plainHttp: true, port: HTTP_PORT }
  startServer(opts)
    .then((s) => printUrls(s, secure))
    .catch((e) => {
      console.error('Starten mislukt:', e.code === 'EADDRINUSE' ? 'een poort is al in gebruik (draait de server al?)' : e.message)
      process.exit(1)
    })
}
