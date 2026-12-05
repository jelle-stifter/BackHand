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
      li.appendChild(Poc.el('span', null, 'Goal #' + g.number + ' (' + Poc.time(g.createdAt) + ')'))
      li.appendChild(Poc.el('span', { class: 'tag pending' }, g.id === openId ? 'Open' : 'Wacht'))
      queueEl.appendChild(li)
    })
    if (!q.length) queueEl.appendChild(Poc.el('li', { class: 'muted' }, 'Leeg'))
    laterEl.textContent = ''
    l.forEach(function (g) {
      var li = Poc.el('li')
      li.appendChild(Poc.el('span', null, 'Goal #' + g.number))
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

  function buildForm(g) {
    var d = effData(g) || {}
    form = { position: d.position, corner: d.corner, attackType: d.attackType, assist: d.assist }
    formArea.textContent = ''
    formArea.appendChild(Poc.el('h1', null, 'Goal #' + g.number))

    if (g.kind === 'doel') {
      // Vanuit de Backhand-app: alleen het doelschema.
      formArea.appendChild(goalDiagram())
      var derr = Poc.el('p', { class: 'err', role: 'alert' })
      formArea.appendChild(derr)
      var dact = Poc.el('div', { class: 'row' })
      var dsave = Poc.el('button', { class: 'btn primary big', type: 'button' }, 'Opslaan')
      var dlater = Poc.el('button', { class: 'btn secondary big', type: 'button' }, 'Later invullen')
      dsave.addEventListener('click', function () {
        if (form.corner === undefined) { derr.textContent = 'Tik eerst op een vak van het doel. Of kies Later invullen.'; return }
        finish(g.id, 'saved')
      })
      dlater.addEventListener('click', function () { finish(g.id, 'later') })
      dact.appendChild(dsave)
      dact.appendChild(dlater)
      formArea.appendChild(dact)
      return
    }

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

  function finish(id, status) {
    var data = {}
    ;['position', 'corner', 'attackType', 'assist'].forEach(function (k) { if (form[k] !== undefined) data[k] = form[k] })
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
