(function () {
  var SUBMIT_KEY = 'poc.ipad.submits'
  var POSITIONS = [
    ['LH', 'Links hoek'], ['LO', 'Links opbouw'], ['M', 'Midden'], ['RO', 'Rechts opbouw'], ['RH', 'Rechts hoek'],
    ['C', 'Cirkel'], ['CC', '2e cirkel'], ['BR', 'Break'], ['P', '7 meter'],
  ]
  var CORNERS = ['Links boven', 'Midden boven', 'Rechts boven', 'Links midden', 'Midden', 'Rechts midden', 'Links onder', 'Midden onder', 'Rechts onder']
  var ATTACKS = [['positie', 'Positieaanval'], ['tegenaanval', 'Tegenaanval'], ['snelle', 'Snelle aanval'], ['overtal', 'Overtal'], ['ondertal', 'Ondertal']]

  var goals = {} // id -> goal van de server
  var submits = Poc.loadJson(SUBMIT_KEY, {}) // id -> {status, data}: nog niet bevestigd
  var conn = 'connecting'
  var presence = { laptop: 0 }
  var openId = null // formulier dat nu open staat
  var form = null // waarden van het open formulier
  var drafts = {} // id -> half ingevuld formulier, als je even een andere goal opent

  var statusEl = document.getElementById('status')
  var formArea = document.getElementById('formArea')
  var queueEl = document.getElementById('queue')
  var laterEl = document.getElementById('later')
  var savedEl = document.getElementById('savedCount')

  function effStatus(g) { return submits[g.id] ? submits[g.id].status : g.status }
  function effData(g) { return submits[g.id] ? submits[g.id].data : g.details }
  function unsentCount() { return Object.keys(submits).length }

  function renderStatus() {
    var cls, t
    if (conn === 'open') { cls = presence.laptop > 0 ? 'ok' : 'wait'; t = '\u25CF Server: verbonden' + (presence.laptop > 0 ? '' : ' (laptop-pagina niet open)') }
    else if (conn === 'connecting') { cls = 'wait'; t = '\u25CB Server: verbinden\u2026' }
    else { cls = 'bad'; t = '\u2716 Geen verbinding met de laptop, opnieuw proberen\u2026' }
    statusEl.className = 'status ' + cls
    statusEl.textContent = ''
    statusEl.appendChild(Poc.el('span', null, t))
    if (unsentCount() > 0) statusEl.appendChild(Poc.el('span', null, unsentCount() + ' nog te versturen'))
  }

  function sorted(status) {
    return Object.keys(goals).map(function (k) { return goals[k] })
      .filter(function (g) { return effStatus(g) === status })
      .sort(function (a, b) { return a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1) })
  }

  // Alleen de zijlijsten worden opnieuw getekend; het open formulier blijft staan.
  function renderLists() {
    var q = sorted('pending'), l = sorted('later')
    queueEl.textContent = ''
    q.forEach(function (g) {
      var li = Poc.el('li')
      li.appendChild(Poc.el('span', null, (g.label || 'Goal') + ' #' + g.number + (g.name ? ' ' + g.name : '') + ' (' + Poc.time(g.createdAt) + ')'))
      li.appendChild(Poc.el('span', { class: 'tag pending' }, g.id === openId ? 'Open' : 'Wacht'))
      queueEl.appendChild(li)
    })
    if (!q.length) queueEl.appendChild(Poc.el('li', { class: 'muted' }, 'Leeg'))
    laterEl.textContent = ''
    l.forEach(function (g) {
      var li = Poc.el('li')
      li.appendChild(Poc.el('span', null, (g.label || 'Goal') + ' #' + g.number + (g.name ? ' ' + g.name : '')))
      var b = Poc.el('button', { class: 'btn', type: 'button' }, g.id === openId ? 'Open' : 'Openen')
      b.disabled = g.id === openId
      b.addEventListener('click', function () { openGoal(g.id) })
      li.appendChild(b)
      laterEl.appendChild(li)
    })
    if (!l.length) laterEl.appendChild(Poc.el('li', { class: 'muted' }, 'Leeg'))
    var saved = Object.keys(goals).filter(function (k) { return effStatus(goals[k]) === 'saved' }).length
    savedEl.textContent = saved + ' opgeslagen'
  }

  function optionGroup(items, key, cls) {
    var wrap = Poc.el('div', { class: 'grid ' + cls })
    items.forEach(function (it) {
      var value = it[0], label = it[1]
      var b = Poc.el('button', { class: 'btn', type: 'button', 'aria-pressed': String(form[key] === value) }, label)
      b.addEventListener('click', function () {
        form[key] = value
        Array.prototype.forEach.call(wrap.children, function (c) { c.setAttribute('aria-pressed', 'false') })
        b.setAttribute('aria-pressed', 'true')
      })
      wrap.appendChild(b)
    })
    return wrap
  }

  // Het doel als 3x3-vlak, gezien vanuit de schutter (links = links van de schutter). Zelfde volgorde als in de Backhand-app.
  function goalDiagram() {
    var wrap = Poc.el('div', { class: 'goalwrap' })
    var frame = Poc.el('div', { class: 'goal', role: 'group', 'aria-label': 'Hoek in het doel, gezien vanuit de schutter' })
    CORNERS.forEach(function (name, i) {
      var b = Poc.el('button', { class: 'cell', type: 'button', 'aria-label': name, 'aria-pressed': String(form.corner === i) })
      b.appendChild(Poc.el('span', { class: 'dot', 'aria-hidden': 'true' }, '●'))
      b.addEventListener('click', function () {
        form.corner = i
        if (form.redraw) form.redraw()
        Array.prototype.forEach.call(frame.children, function (c) { c.setAttribute('aria-pressed', 'false') })
        b.setAttribute('aria-pressed', 'true')
        var hint = wrap.querySelector('.goalhint')
        if (hint) hint.textContent = 'Gekozen: ' + name.toLowerCase()
      })
      frame.appendChild(b)
    })
    wrap.appendChild(frame)
    wrap.appendChild(Poc.el('p', { class: 'goalhint muted' }, form.corner !== undefined ? 'Gekozen: ' + CORNERS[form.corner].toLowerCase() : 'Tik waar de bal het doel in ging (gezien vanuit de schutter)'))
    return wrap
  }

  // ---- Schotkaart zoals in het rapport (Bewerk): halve veld met Schietpositie, Stuit, Baltraject + doelschema + notitie ----
  var NS = 'http://www.w3.org/2000/svg'
  var W = 40, H = 20 // halve veld in meters; doel bovenaan (zelfde frame als de app: x=1 is de doellijn)
  var GOAL_Y0 = 0.425, GOAL_W = 0.15
  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag)
    for (var k in attrs || {}) e.setAttribute(k, attrs[k])
    return e
  }
  function area(r) {
    return 'M' + W + ' ' + (8.5 - r) + 'A' + r + ' ' + r + ' 0 0 0 ' + (W - r) + ' 8.5L' + (W - r) + ' 11.5A' + r + ' ' + r + ' 0 0 0 ' + W + ' ' + (11.5 + r)
  }
  function cellEnd(cell) { return { x: 1, y: GOAL_Y0 + (((cell % 3) + 0.5) / 3) * GOAL_W } }
  function pts(list) { return list.map(function (p) { return p.x * W + ',' + p.y * H }).join(' ') }

  function courtSvg() {
    var svg = svgEl('svg', { viewBox: '-1 -41 22 22', role: 'img', 'aria-label': 'Halve veld: tik de schietpositie, de stuit of teken het baltraject', class: 'court' })
    var g = svgEl('g', { transform: 'rotate(-90)' })
    var lines = svgEl('g', { fill: 'none', stroke: '#4b5563', 'stroke-width': '0.15', 'pointer-events': 'none' })
    lines.appendChild(svgEl('rect', { x: 20, y: 0, width: 20, height: 20 }))
    lines.appendChild(svgEl('rect', { x: W, y: 8.5, width: 0.9, height: 3, 'stroke-width': '0.25' }))
    lines.appendChild(svgEl('path', { d: area(6) }))
    lines.appendChild(svgEl('path', { d: area(9), 'stroke-dasharray': '0.6 0.5' }))
    lines.appendChild(svgEl('line', { x1: W - 7, y1: 9.5, x2: W - 7, y2: 10.5 }))
    g.appendChild(lines)
    var dyn = svgEl('g', { 'pointer-events': 'none' })
    g.appendChild(dyn)
    svg.appendChild(g)
    return { svg: svg, dyn: dyn }
  }

  function toNorm(svg, ev) {
    var r = svg.getBoundingClientRect()
    var sx = ((ev.clientX - r.left) / r.width) * 22 - 1 // = y in meters
    var sy = ((ev.clientY - r.top) / r.height) * 22 - 41 // = -x in meters
    return { x: Math.min(1, Math.max(0.5, -sy / W)), y: Math.min(1, Math.max(0, sx / H)) }
  }

  function buildShotCard(g) {
    var init = g.init || {}
    if (!effData(g) && !drafts[g.id]) form.shooter = init.shooter || null
    formArea.classList.add('shotcard')
    var cols = Poc.el('div', { class: 'doelcols' })
    var left = Poc.el('div')
    var right = Poc.el('div')

    // Drie standen, net als in het rapport.
    var mode = 'shooter'
    var seg = Poc.el('div', { class: 'grid g3 seg', role: 'group', 'aria-label': 'Wat teken je' })
    var MODES = [['shooter', 'Schietpositie'], ['bounce', 'Stuit'], ['draw', 'Baltraject']]
    MODES.forEach(function (m) {
      var b = Poc.el('button', { class: 'btn', type: 'button', 'aria-pressed': String(mode === m[0]) }, m[1])
      b.addEventListener('click', function () {
        mode = m[0]
        Array.prototype.forEach.call(seg.children, function (c) { c.setAttribute('aria-pressed', 'false') })
        b.setAttribute('aria-pressed', 'true')
      })
      seg.appendChild(b)
    })
    left.appendChild(seg)

    var court = courtSvg()
    var svg = court.svg, dyn = court.dyn
    left.appendChild(svg)

    function redraw() {
      while (dyn.firstChild) dyn.removeChild(dyn.firstChild)
      var end = form.corner !== undefined ? cellEnd(form.corner) : null
      var route = [form.shooter, form.bounce, end].filter(Boolean)
      if (route.length > 1) dyn.appendChild(svgEl('polyline', { points: pts(route), fill: 'none', stroke: '#111827', 'stroke-width': '0.25', 'stroke-linejoin': 'round' }))
      if (form.path && form.path.length > 1) dyn.appendChild(svgEl('polyline', { points: pts(form.path), fill: 'none', stroke: '#6b7280', 'stroke-width': '0.3', 'stroke-dasharray': '0.5 0.4', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }))
      if (end) dyn.appendChild(svgEl('circle', { cx: end.x * W, cy: end.y * H, r: '0.4', fill: '#111827' }))
      if (form.bounce) dyn.appendChild(svgEl('circle', { cx: form.bounce.x * W, cy: form.bounce.y * H, r: '0.55', fill: '#fff', stroke: '#111827', 'stroke-width': '0.2' }))
      if (form.shooter) dyn.appendChild(svgEl('circle', { cx: form.shooter.x * W, cy: form.shooter.y * H, r: '0.6', fill: '#111827', stroke: '#fff', 'stroke-width': '0.15' }))
      wis.shooter.disabled = !form.shooter
      wis.bounce.disabled = !form.bounce
      wis.path.disabled = !(form.path && form.path.length > 0)
    }
    form.redraw = redraw

    var drawing = null
    svg.addEventListener('pointerdown', function (ev) {
      var p = toNorm(svg, ev)
      if (mode === 'shooter') form.shooter = p
      else if (mode === 'bounce') form.bounce = p
      else {
        try { svg.setPointerCapture(ev.pointerId) } catch (e) {}
        drawing = [p]
        form.path = drawing
      }
      redraw()
    })
    svg.addEventListener('pointermove', function (ev) {
      if (mode !== 'draw' || !drawing) return
      drawing.push(toNorm(svg, ev))
      redraw()
    })
    function stop() { drawing = null }
    svg.addEventListener('pointerup', stop)
    svg.addEventListener('pointercancel', stop)

    var wisRow = Poc.el('div', { class: 'row wis' })
    var wis = {}
    ;[['shooter', 'Wis schietpositie'], ['bounce', 'Wis stuit'], ['path', 'Wis baltraject']].forEach(function (w) {
      var b = Poc.el('button', { class: 'btn', type: 'button' }, w[1])
      b.addEventListener('click', function () { form[w[0]] = w[0] === 'path' ? [] : null; redraw() })
      wis[w[0]] = b
      wisRow.appendChild(b)
    })
    left.appendChild(wisRow)

    right.appendChild(Poc.el('h2', null, 'Doel (vanuit de schutter)'))
    right.appendChild(goalDiagram())
    right.appendChild(Poc.el('h2', null, 'Notitie bij deze actie'))
    var note = Poc.el('textarea', { rows: '2', class: 'note', 'aria-label': 'Notitie bij deze actie', maxlength: '500' })
    note.value = form.note || ''
    note.addEventListener('input', function () { form.note = note.value })
    right.appendChild(note)

    var err = Poc.el('p', { class: 'err', role: 'alert' })
    right.appendChild(err)
    var act = Poc.el('div', { class: 'row' })
    var save = Poc.el('button', { class: 'btn primary big', type: 'button' }, 'Opslaan')
    var later = Poc.el('button', { class: 'btn secondary big', type: 'button' }, 'Later invullen')
    save.addEventListener('click', function () {
      var anything = form.corner !== undefined || form.shooter || form.bounce || (form.path && form.path.length > 1) || (form.note || '').trim()
      if (!anything) { err.textContent = 'Vul minstens \u00e9\u00e9n onderdeel in, of kies Later invullen.'; return }
      finish(g.id, 'saved')
    })
    later.addEventListener('click', function () { finish(g.id, 'later') })
    act.appendChild(save)
    act.appendChild(later)
    right.appendChild(act)

    cols.appendChild(left)
    cols.appendChild(right)
    formArea.appendChild(cols)
    redraw()
  }

  var shownAt = 0 // wanneer het huidige formulier verscheen

  function buildForm(g) {
    shownAt = Date.now()
    var d = drafts[g.id] || effData(g) || {}
    form = { position: d.position, corner: d.corner, attackType: d.attackType, assist: d.assist,
             shooter: d.shooter, bounce: d.bounce, path: d.path || [], note: d.note || '' }
    formArea.classList.remove('shotcard')
    formArea.textContent = ''
    formArea.appendChild(Poc.el('h1', null, (g.label || 'Goal') + ' #' + g.number + (g.name ? ' ' + g.name : '')))

    if (g.kind === 'doel') return buildShotCard(g)

    formArea.appendChild(Poc.el('h2', null, 'Schotpositie'))
    formArea.appendChild(optionGroup(POSITIONS, 'position', 'g5'))

    formArea.appendChild(Poc.el('h2', null, 'Hoek in het doel'))
    formArea.appendChild(goalDiagram())

    formArea.appendChild(Poc.el('h2', null, 'Type aanval'))
    formArea.appendChild(optionGroup(ATTACKS, 'attackType', 'g5'))

    formArea.appendChild(Poc.el('h2', null, 'Assist (rugnummer)'))
    var row = Poc.el('div', { class: 'row' })
    var input = Poc.el('input', { type: 'number', inputmode: 'numeric', min: '1', max: '99', step: '1', 'aria-label': 'Rugnummer assist' })
    var none = Poc.el('button', { class: 'btn', type: 'button', 'aria-pressed': String(form.assist === 'none') }, 'Geen assist')
    if (typeof form.assist === 'number') input.value = String(form.assist)
    none.addEventListener('click', function () {
      form.assist = 'none'
      input.value = ''
      none.setAttribute('aria-pressed', 'true')
    })
    input.readOnly = true // invoer via de grote cijfertoetsen hieronder (werkt met muis en touch, geen toetsenbord nodig)
    input.setAttribute('inputmode', 'none')
    function setAssist(text) {
      input.value = text
      var n = Number(text)
      form.assist = text !== '' && n >= 1 && n <= 99 ? n : undefined
      none.setAttribute('aria-pressed', 'false')
    }
    row.appendChild(input)
    row.appendChild(none)
    formArea.appendChild(row)
    var pad = Poc.el('div', { class: 'grid pad' })
    ;['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Wis', '0', '⌫'].forEach(function (k) {
      var kb = Poc.el('button', { class: 'btn', type: 'button', 'aria-label': k === 'Wis' ? 'Wis alles' : k === '⌫' ? 'Een cijfer terug' : 'Cijfer ' + k }, k)
      kb.addEventListener('click', function () {
        if (k === 'Wis') setAssist('')
        else if (k === '⌫') setAssist(input.value.slice(0, -1))
        else if (input.value.length < 2) setAssist(input.value + k)
      })
      pad.appendChild(kb)
    })
    formArea.appendChild(pad)

    var err = Poc.el('p', { class: 'err', role: 'alert' })
    formArea.appendChild(err)
    var actions = Poc.el('div', { class: 'row' })
    var save = Poc.el('button', { class: 'btn primary', type: 'button' }, 'Opslaan')
    var later = Poc.el('button', { class: 'btn secondary', type: 'button' }, 'Later invullen')
    save.addEventListener('click', function () {
      var missing = []
      if (!form.position) missing.push('schotpositie')
      if (form.corner === undefined) missing.push('hoek in het doel')
      if (!form.attackType) missing.push('type aanval')
      if (form.assist === undefined) missing.push('assist (of Geen assist)')
      if (missing.length) { err.textContent = 'Nog invullen: ' + missing.join(', ') + '. Of kies Later invullen.'; return }
      finish(g.id, 'saved')
    })
    later.addEventListener('click', function () { finish(g.id, 'later') })
    actions.appendChild(save)
    actions.appendChild(later)
    formArea.appendChild(actions)
  }

  // Houdt hoogstens max punten over (gelijkmatig), zodat het bericht klein blijft.
  function thin(list, max) {
    if (list.length <= max) return list
    var out = []
    for (var i = 0; i < max; i++) out.push(list[Math.round((i * (list.length - 1)) / (max - 1))])
    return out
  }

  function finish(id, status) {
    // De tweede tik van een dubbele tik mag de volgende goal niet meteen opslaan.
    if (Date.now() - shownAt < 600) return
    var data = {}
    ;['position', 'corner', 'attackType', 'assist'].forEach(function (k) { if (form[k] !== undefined) data[k] = form[k] })
    if (goals[id] && goals[id].kind === 'doel') {
      data.shooter = form.shooter || null
      data.bounce = form.bounce || null
      data.path = form.path && form.path.length > 1 ? thin(form.path, 300) : null
      data.note = (form.note || '').trim()
    }
    delete drafts[id]
    submits[id] = { status: status, data: data }
    Poc.saveJson(SUBMIT_KEY, submits)
    link.send({ t: 'submit', id: id, status: status, data: data })
    openId = null
    form = null
    nextGoal(id)
    renderStatus()
  }

  function renderEmpty() {
    formArea.textContent = ''
    formArea.appendChild(Poc.el('h1', null, 'Wachten op een goal\u2026'))
    formArea.appendChild(Poc.el('p', { class: 'muted' }, 'Zodra de laptop een goal verstuurt, verschijnt hier het formulier.'))
  }

  function openGoal(id) {
    if (openId && form) drafts[openId] = form
    openId = id
    buildForm(goals[id])
    renderLists()
  }

  // Kiest de oudste openstaande goal. Doet niets zolang er een formulier open staat.
  function nextGoal(except) {
    if (openId && goals[openId]) return
    var q = sorted('pending').filter(function (g) { return g.id !== except })
    if (q.length) return openGoal(q[0].id)
    openId = null
    renderEmpty()
    renderLists()
  }

  function flush() {
    Object.keys(submits).forEach(function (id) {
      link.send({ t: 'submit', id: id, status: submits[id].status, data: submits[id].data })
    })
  }
  function dropSubmit(id) {
    if (submits[id]) { delete submits[id]; Poc.saveJson(SUBMIT_KEY, submits) }
  }

  var link = Poc.connect('ipad', {
    status: function (s) {
      conn = s
      renderStatus()
    },
    open: function () { flush() },
    message: function (m) {
      if (m.t === 'hello') {
        goals = {}
        m.goals.forEach(function (g) { goals[g.id] = g })
        flush()
        nextGoal()
      } else if (m.t === 'goal' || m.t === 'update') {
        goals[m.goal.id] = m.goal
        if (m.goal.status === 'saved' && submits[m.goal.id]) dropSubmit(m.goal.id)
        nextGoal() // opent alleen iets als er niets open staat
      } else if (m.t === 'ack' || m.t === 'nack') {
        dropSubmit(m.id)
      } else if (m.t === 'presence') {
        presence = m
      }
      renderStatus()
      renderLists()
    },
  })

  renderStatus()
  renderEmpty()
  renderLists()
})()
