// Testscript: draait de echte server (node server.js) met een tijdelijk testcertificaat
// en tijdelijke datamap, en gedraagt zich als laptop en tweede scherm.
// Start met: npm test
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import https from 'node:https'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'

const here = path.dirname(fileURLToPath(import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'poc-ipad-test-'))
const certFile = path.join(tmp, 'test.pem')
const keyFile = path.join(tmp, 'test-key.pem')
const dataDir = path.join(tmp, 'data')
const PORT = 18443

const opensslBin = spawnSync('openssl', ['version']).status === 0 ? 'openssl' : 'C:/Program Files/Git/usr/bin/openssl.exe'
const gen = spawnSync(opensslBin, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-keyout', keyFile, '-out', certFile, '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { encoding: 'utf8' })
if (gen.status !== 0) { console.error('openssl nodig voor de test:', gen.stderr); process.exit(2) }
const ca = fs.readFileSync(certFile)

let pass = 0, fail = 0
function check(name, ok, extra = '') {
  console.log(`${ok ? 'OK    ' : 'FOUT  '} ${name}${extra ? '  -> ' + extra : ''}`)
  ok ? pass++ : fail++
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let child = null
function startChild() {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, ['server.js'], { cwd: here, env: { ...process.env, PORT: String(PORT), HTTP_PORT: String(PORT + 1), CERT: certFile, KEY: keyFile, DATA_DIR: dataDir } })
    let out = ''
    child.stdout.on('data', (d) => { out += d; if (out.includes('Server draait')) resolve(out) })
    child.stderr.on('data', (d) => (out += d))
    child.on('exit', (c) => reject(new Error('server stopte: ' + out + ' code ' + c)))
  })
}
function stopChild() {
  return new Promise((resolve) => {
    child.removeAllListeners('exit')
    child.on('exit', resolve)
    child.kill()
  })
}

class Client {
  constructor(role) {
    this.role = role
    this.msgs = []
    this.ws = new WebSocket(`wss://localhost:${PORT}/ws?role=${role}`, { ca })
    this.ws.on('message', (d) => this.msgs.push(JSON.parse(d.toString())))
    this.opened = new Promise((res, rej) => { this.ws.on('open', res); this.ws.on('error', rej) })
  }
  send(m) { this.ws.send(JSON.stringify(m)) }
  async waitFor(pred, ms = 3000) {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      const m = this.msgs.find(pred)
      if (m) return m
      await sleep(20)
    }
    return null
  }
  close() { return new Promise((r) => { this.ws.on('close', r); this.ws.close() }) }
}

function get(p) {
  return new Promise((resolve, reject) => {
    https.get({ host: 'localhost', port: PORT, path: p, ca }, (res) => {
      let b = ''
      res.on('data', (d) => (b += d))
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body: b }))
    }).on('error', reject)
  })
}

const idA = 'aaaaaaaa-0001', idB = 'bbbbbbbb-0002', idC = 'cccccccc-0003'
const logLines = () => fs.readFileSync(path.join(dataDir, 'goals.jsonl'), 'utf8').split('\n').filter(Boolean)

try {
  console.log('--- 1. Server starten met het echte commando (node server.js) ---')
  const banner = await startChild()
  console.log(banner.trim().split('\n').map((l) => '    ' + l).join('\n'))
  check('server start over https', true)

  console.log('--- 2. Pagina\'s en veiligheid ---')
  for (const p of ['/laptop', '/ipad', '/common.js', '/laptop.js', '/ipad.js', '/style.css']) {
    const r = await get(p)
    check(`GET ${p} = 200`, r.status === 200, `${r.type}`)
  }
  check('GET /../server.js = 404', (await get('/../server.js')).status === 404)
  check('GET /%2e%2e/package.json = 404', (await get('/%2e%2e/package.json')).status === 404)
  const html = (await get('/laptop')).body + (await get('/ipad')).body + (await get('/common.js')).body
  check('geen externe adressen (CDN) in de pagina\'s', !/https?:\/\/(?!localhost)/.test(html.replace(/http:\/\/www\.w3\.org[^"']*/g, '')))

  console.log('--- 2b. Gewone http zonder certificaat (voor iPad/Mac, geen installatie) ---')
  const plainGet = (p) => new Promise((resolve, reject) => http.get({ host: 'localhost', port: PORT + 1, path: p }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)) }).on('error', reject))
  check('GET /ipad over gewone http = 200', (await plainGet('/ipad')) === 200)
  check('GET /../server.js over http = 404', (await plainGet('/../server.js')) === 404)
  const plainWs = new WebSocket(`ws://localhost:${PORT + 1}/ws?role=ipad`)
  const plainHello = await new Promise((res) => { plainWs.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.t === 'hello') res(m) }); plainWs.on('error', () => res(null)) })
  check('websocket (ws://) over gewone http werkt en geeft hello', plainHello !== null)
  plainWs.close()

  console.log('--- 3. Goal versturen en opslaan ---')
  let laptop = new Client('laptop'); await laptop.opened
  let ipad = new Client('ipad'); await ipad.opened
  check('laptop krijgt hello met lege lijst', (await laptop.waitFor((m) => m.t === 'hello'))?.goals.length === 0)
  check('laptop ziet dat het tweede scherm verbonden is', !!(await laptop.waitFor((m) => m.t === 'presence' && m.ipad === 1)))
  laptop.send({ t: 'goal', id: idA, number: 7, ts: Date.now() })
  check('laptop krijgt ack voor goal A', !!(await laptop.waitFor((m) => m.t === 'ack' && m.id === idA)))
  const got = await ipad.waitFor((m) => m.t === 'goal' && m.goal.id === idA)
  check('tweede scherm ontvangt Goal #7 met id en tijdstip', got?.goal.number === 7 && got.goal.createdAt > 0, JSON.stringify(got?.goal))
  check('goal staat meteen op schijf', logLines().some((l) => l.includes(idA)), `${logLines().length} regel(s)`)
  ipad.send({ t: 'submit', id: idA, status: 'saved', data: { position: 'RO', corner: 2, attackType: 'positie', assist: 10 } })
  check('tweede scherm krijgt ack voor opslaan', !!(await ipad.waitFor((m) => m.t === 'ack' && m.id === idA)))
  const upd = await laptop.waitFor((m) => m.t === 'update' && m.goal.id === idA)
  check('laptop ziet update met gegevens bij hetzelfde id', upd?.goal.status === 'saved' && upd.goal.details.position === 'RO' && upd.goal.id === idA, JSON.stringify(upd?.goal.details))

  console.log('--- 4. Tweede scherm valt weg, laptop blijft werken ---')
  ipad.ws.terminate() // net alsof de kabel eruit gaat
  await sleep(200)
  check('laptop ziet dat het tweede scherm weg is', !!(await laptop.waitFor((m) => m.t === 'presence' && m.ipad === 0 && laptop.msgs.indexOf(m) > 3)))
  laptop.send({ t: 'goal', id: idB, number: 11, ts: Date.now() })
  laptop.send({ t: 'goal', id: idC, number: 4, ts: Date.now() + 1 })
  check('laptop krijgt ack voor goal B en C terwijl het tweede scherm weg is', !!(await laptop.waitFor((m) => m.t === 'ack' && m.id === idB)) && !!(await laptop.waitFor((m) => m.t === 'ack' && m.id === idC)))

  console.log('--- 5. Herverbinden: alle goals, geen dubbels ---')
  ipad = new Client('ipad'); await ipad.opened
  const hello = await ipad.waitFor((m) => m.t === 'hello')
  const ids = hello.goals.map((g) => g.id)
  check('na herverbinden alle 3 goals aanwezig', ids.length === 3, ids.join(','))
  check('geen dubbels', new Set(ids).size === ids.length)
  check('goal A staat nog als opgeslagen, B en C als openstaand', hello.goals.find((g) => g.id === idA).status === 'saved' && hello.goals.filter((g) => g.status === 'pending').length === 2)
  // dubbel versturen (laptop stuurt na een haperende verbinding alles nog eens)
  const before = logLines().length
  laptop.send({ t: 'goal', id: idB, number: 11, ts: Date.now() })
  laptop.send({ t: 'goal', id: idA, number: 7, ts: Date.now() })
  ipad.send({ t: 'submit', id: idA, status: 'saved', data: { position: 'RO', corner: 2, attackType: 'positie', assist: 10 } })
  await sleep(400)
  check('dubbel verstuurde goals en opslaan veranderen niets', logLines().length === before, `${before} -> ${logLines().length} regels`)
  check('geen tweede melding van goal B naar het tweede scherm', ipad.msgs.filter((m) => m.t === 'goal' && m.goal.id === idB).length === 0)
  ipad.send({ t: 'submit', id: idA, status: 'later', data: {} })
  await sleep(300)
  check('opgeslagen goal wordt niet teruggezet door "later"', logLines().length === before)

  console.log('--- 6. Later invullen ---')
  ipad.send({ t: 'submit', id: idB, status: 'later', data: { position: 'LH' } })
  const lat = await laptop.waitFor((m) => m.t === 'update' && m.goal.id === idB)
  check('goal B staat op "later" met gedeeltelijke gegevens', lat?.goal.status === 'later' && lat.goal.details.position === 'LH')
  ipad.send({ t: 'submit', id: idB, status: 'saved', data: { position: 'LH', corner: 0, attackType: 'tegenaanval', assist: 'none' } })
  await sleep(300)

  console.log('--- 7. Ongeldige invoer ---')
  laptop.send({ t: 'goal', id: 'dddddddd-0004', number: 0 })
  check('rugnummer 0 wordt geweigerd (nack)', !!(await laptop.waitFor((m) => m.t === 'nack' && m.id === 'dddddddd-0004')))
  ipad.send({ t: 'goal', id: 'eeeeeeee-0005', number: 5 })
  await sleep(200)
  check('tweede scherm mag geen goals aanmaken', !logLines().some((l) => l.includes('eeeeeeee')))

  console.log('--- 7b. Schotkaart vanuit de app (kind=doel): schietpositie, stuit, baltraject, doelvak, notitie ---')
  const idD = 'dddddddd-0007'
  laptop.send({ t: 'goal', kind: 'doel', id: idD, number: 9, ts: Date.now(), init: { shooter: { x: 0.77, y: 0.25 } } })
  const gd = await ipad.waitFor((m) => m.t === 'goal' && m.goal.id === idD)
  check('doelpunt met kind=doel en beginpositie komt bij het tweede scherm', gd?.goal.kind === 'doel' && gd.goal.init?.shooter.x === 0.77, JSON.stringify(gd?.goal))
  const longPath = Array.from({ length: 700 }, (_, i) => ({ x: 0.6 + i / 2000, y: 0.5 }))
  ipad.send({ t: 'submit', id: idD, status: 'later', data: { bounce: { x: 0.9, y: 0.4 } } })
  const ld = await laptop.waitFor((m) => m.t === 'update' && m.goal.id === idD && m.goal.status === 'later')
  check('Later invullen bewaart het halve resultaat (stuit)', ld?.goal.details.bounce.y === 0.4)
  ipad.send({ t: 'submit', id: idD, status: 'saved', data: { corner: 6, shooter: { x: 0.8, y: 0.31234 }, bounce: { x: 0.95, y: 0.4 }, path: longPath, note: '  mooi  ', hack: '<script>', position: 'ZZ' } })
  const sd = await laptop.waitFor((m) => m.t === 'update' && m.goal.id === idD && m.goal.status === 'saved')
  const dd = sd?.goal.details
  check('opgeslagen: doelvak, schietpositie (afgerond), stuit en notitie (getrimd)', dd?.corner === 6 && dd.shooter.y === 0.312 && dd.bounce.x === 0.95 && dd.note === 'mooi', JSON.stringify({ ...dd, path: '...' }))
  check('baltraject wordt begrensd tot 600 punten en onbekende velden worden weggegooid', dd?.path.length === 600 && dd.hack === undefined && dd.position === undefined)
  ipad.send({ t: 'submit', id: idD, status: 'saved', data: { corner: 1, bounce: null, path: null, shooter: null } })
  await sleep(300)
  check('een opgeslagen schotkaart wordt niet meer overschreven', logLines().filter((l) => l.includes(idD)).length === 3)

  const idL = 'dddddddd-0008'
  laptop.send({ t: 'goal', kind: 'doel', id: idL, number: 7, ts: Date.now(), label: 'Gestopt (tegen)' })
  const gl = await ipad.waitFor((m) => m.t === 'goal' && m.goal.id === idL)
  check('kopje (label) komt mee bij het tweede scherm', gl?.goal.label === 'Gestopt (tegen)', JSON.stringify(gl?.goal))
  const idL2 = 'dddddddd-0009'
  laptop.send({ t: 'goal', kind: 'doel', id: idL2, number: 8, ts: Date.now(), label: '<b>x</b>' })
  const gl2 = await ipad.waitFor((m) => m.t === 'goal' && m.goal.id === idL2)
  check('een onveilig kopje wordt weggegooid', gl2?.goal.label === undefined, JSON.stringify(gl2?.goal))

  const idN = 'dddddddd-0010'
  laptop.send({ t: 'goal', kind: 'doel', id: idN, number: 4, ts: Date.now(), name: 'Sem Bakker' })
  const gn = await ipad.waitFor((m) => m.t === 'goal' && m.goal.id === idN)
  check('naam van de speler komt mee bij het tweede scherm', gn?.goal.name === 'Sem Bakker', JSON.stringify(gn?.goal))
  const idN2 = 'dddddddd-0011'
  laptop.send({ t: 'goal', kind: 'doel', id: idN2, number: 5, ts: Date.now(), name: '<img src=x>' })
  const gn2 = await ipad.waitFor((m) => m.t === 'goal' && m.goal.id === idN2)
  check('een onveilige naam wordt weggegooid', gn2?.goal.name === undefined, JSON.stringify(gn2?.goal))

  console.log('--- 8. Server herstarten zonder dataverlies ---')
  const snapshotBefore = JSON.stringify((await (async () => { const c = new Client('ipad'); await c.opened; const h = await c.waitFor((m) => m.t === 'hello'); await c.close(); return h.goals })()))
  laptop.ws.terminate(); ipad.ws.terminate()
  await stopChild()
  check('server gestopt', true)
  // simuleer een afgebroken schrijfactie (stroomuitval): half regeltje achteraan
  fs.appendFileSync(path.join(dataDir, 'goals.jsonl'), '{"type":"goal","id":"ffff')
  await startChild()
  laptop = new Client('laptop'); await laptop.opened
  const h2 = await laptop.waitFor((m) => m.t === 'hello')
  check('na herstart zijn alle 8 goals er nog', h2.goals.length === 8)
  check('na herstart zijn alle gegevens identiek (ook status en details)', JSON.stringify(h2.goals) === snapshotBefore)
  laptop.send({ t: 'goal', id: 'gggggggg-0006', number: 21, ts: Date.now() })
  check('na herstart (met afgebroken regel) kan een nieuwe goal worden opgeslagen', !!(await laptop.waitFor((m) => m.t === 'ack' && m.id === 'gggggggg-0006')))
  await stopChild()
  await startChild()
  const l3 = new Client('laptop'); await l3.opened
  const h3 = await l3.waitFor((m) => m.t === 'hello')
  check('nieuwe goal overleeft ook de tweede herstart', h3.goals.length === 9 && h3.goals.some((g) => g.id === 'gggggggg-0006'))
  await l3.close()
  console.log('    Bestand goals.jsonl:')
  logLines().forEach((l) => console.log('      ' + l))
} catch (e) {
  check('onverwachte fout', false, e.stack || String(e))
} finally {
  try { child && child.kill() } catch {}
  await sleep(200)
  fs.rmSync(tmp, { recursive: true, force: true })
}
console.log(`\n${pass} geslaagd, ${fail} mislukt`)
process.exit(fail ? 1 : 0)
