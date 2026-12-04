(function () {
  var OUTBOX_KEY = 'poc.laptop.outbox'
  var goals = {} // id -> goal van de server
  var outbox = Poc.loadJson(OUTBOX_KEY, []) // nog niet bevestigd door de server
  var conn = 'connecting'
  var presence = { ipad: 0 }

  var statusEl = document.getElementById('status')
  var listEl = document.getElementById('list')
  var numEl = document.getElementById('num')
  var errEl = document.getElementById('err')

  var LABEL = { pending: 'Wacht op invullen', later: 'Later invullen', saved: 'Opgeslagen', unsent: 'Nog niet bij server' }

  function renderStatus() {
    var server, cls
    if (conn === 'open') { server = '\u25CF Server: verbonden'; cls = 'ok' }
    else if (conn === 'connecting') { server = '\u25CB Server: verbinden\u2026'; cls = 'wait' }
    else { server = '\u2716 Server: geen verbinding (goals worden bewaard en straks verstuurd)'; cls = 'bad' }
    var ipad = conn !== 'open' ? '' : presence.ipad > 0 ? '\u25CF Tweede scherm: verbonden' : '\u2716 Tweede scherm: niet verbonden'
    statusEl.className = 'status ' + (conn === 'open' && presence.ipad === 0 ? 'wait' : cls)
    statusEl.textContent = ''
    statusEl.appendChild(Poc.el('span', null, server))
    if (ipad) statusEl.appendChild(Poc.el('span', null, ipad))
  }

  function render() {
    var rows = []
    Object.keys(goals).forEach(function (id) { rows.push({ g: goals[id], status: goals[id].status }) })
    outbox.forEach(function (o) {
      if (!goals[o.id]) rows.push({ g: { id: o.id, number: o.number, createdAt: o.ts }, status: 'unsent' })
    })
    rows.sort(function (a, b) { return b.g.createdAt - a.g.createdAt })
    listEl.textContent = ''
    rows.slice(0, 30).forEach(function (r) {
      var li = Poc.el('li')
      li.appendChild(Poc.el('span', null, Poc.time(r.g.createdAt) + '  Goal #' + r.g.number))
      li.appendChild(Poc.el('span', { class: 'tag ' + r.status }, LABEL[r.status]))
      listEl.appendChild(li)
    })
  }

  function flush() {
    outbox.forEach(function (o) { conn === 'open' && link.send({ t: 'goal', id: o.id, number: o.number, ts: o.ts }) })
  }
  function dropFromOutbox(id) {
    var n = outbox.filter(function (o) { return o.id !== id })
    if (n.length !== outbox.length) { outbox = n; Poc.saveJson(OUTBOX_KEY, outbox) }
  }

  var link = Poc.connect('laptop', {
    status: function (s) {
      conn = s
      if (s !== 'open') presence.ipad = 0
      renderStatus()
    },
    open: function () { flush() },
    message: function (m) {
      if (m.t === 'hello') {
        goals = {}
        m.goals.forEach(function (g) { goals[g.id] = g; dropFromOutbox(g.id) })
        flush()
      } else if (m.t === 'goal' || m.t === 'update') {
        goals[m.goal.id] = m.goal
        dropFromOutbox(m.goal.id)
      } else if (m.t === 'ack' || m.t === 'nack') {
        dropFromOutbox(m.id)
      } else if (m.t === 'presence') {
        presence = m
      }
      renderStatus()
      render()
    },
  })

  document.getElementById('goalForm').addEventListener('submit', function (ev) {
    ev.preventDefault()
    var n = Number(numEl.value)
    if (numEl.value === '' || !isFinite(n) || n < 1 || n > 99 || Math.floor(n) !== n) {
      errEl.textContent = 'Vul een rugnummer in van 1 tot 99.'
      numEl.focus()
      return
    }
    errEl.textContent = ''
    var item = { id: Poc.uid(), number: n, ts: Date.now() }
    outbox.push(item)
    Poc.saveJson(OUTBOX_KEY, outbox)
    numEl.value = ''
    numEl.focus()
    flush()
    render()
  })

  renderStatus()
  render()
})()
