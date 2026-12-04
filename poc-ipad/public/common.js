// Gedeeld door /laptop en /ipad. Alleen functies die ook in Safari (iPad) werken.
var Poc = (function () {
  function uid() {
    var b = new Uint8Array(16)
    crypto.getRandomValues(b)
    var s = ''
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16)
    return s
  }

  function loadJson(key, fallback) {
    try {
      var v = localStorage.getItem(key)
      return v ? JSON.parse(v) : fallback
    } catch (e) {
      return fallback
    }
  }
  function saveJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch (e) {}
  }

  // Verbinding met automatisch herverbinden en een waakhond voor stille (dode) verbindingen.
  function connect(role, on) {
    var ws = null
    var state = 'closed'
    var lastRx = 0
    var timer = null

    function setState(s) {
      if (state !== s) {
        state = s
        on.status(s)
      }
    }
    function schedule() {
      clearTimeout(timer)
      timer = setTimeout(open, 1000)
    }
    function drop() {
      if (ws) {
        ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
        try { ws.close() } catch (e) {}
        ws = null
      }
      setState('closed')
      schedule()
    }
    function open() {
      clearTimeout(timer)
      if (ws) return
      setState('connecting')
      var proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
      try {
        ws = new WebSocket(proto + '//' + location.host + '/ws?role=' + role)
      } catch (e) {
        ws = null
        setState('closed')
        return schedule()
      }
      var mine = ws
      ws.onopen = function () {
        lastRx = Date.now()
        setState('open')
        on.open()
      }
      ws.onmessage = function (ev) {
        lastRx = Date.now()
        var m
        try { m = JSON.parse(ev.data) } catch (e) { return }
        if (m.t !== 'pong') on.message(m)
      }
      ws.onclose = function () { if (ws === mine) drop() }
      ws.onerror = function () {}
    }

    setInterval(function () {
      if (!ws || state !== 'open') return
      if (Date.now() - lastRx > 8000) return drop() // niets gehoord: verbinding is dood
      try { ws.send('{"t":"ping"}') } catch (e) {}
    }, 3000)

    function wake() {
      if (state !== 'open') { if (ws && state === 'connecting') return; open() }
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('pageshow', wake)

    open()
    return {
      send: function (msg) {
        if (ws && state === 'open') { ws.send(JSON.stringify(msg)); return true }
        return false
      },
      isOpen: function () { return state === 'open' },
    }
  }

  function el(tag, attrs, text) {
    var e = document.createElement(tag)
    for (var k in attrs || {}) e.setAttribute(k, attrs[k])
    if (text != null) e.textContent = text
    return e
  }

  function time(ts) {
    var d = new Date(ts)
    function p(n) { return (n < 10 ? '0' : '') + n }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
  }

  return { uid: uid, loadJson: loadJson, saveJson: saveJson, connect: connect, el: el, time: time }
})()
