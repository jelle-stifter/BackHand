import WebSocket from 'ws'
const url = process.argv[2]
const list = await (await fetch('http://127.0.0.1:9222/json')).json()
const p = list.find(x => x.type === 'page' && !x.url.startsWith('chrome'))
const ws = new WebSocket(p.webSocketDebuggerUrl)
let id=0; const s=(m,pa={})=>ws.send(JSON.stringify({id:++id,method:m,params:pa}))
ws.on("error",e=>console.log("wserr",e.message)); ws.on("close",()=>console.log("closed")); ws.on("message", d => { if(process.env.ALL) console.log(d.toString().slice(0,200)); const t=d.toString(); if(/loadingFailed|loadEventFired|"id":[34]/.test(t)) console.log(t.slice(0,300)) })
ws.on('open', async () => { s('Network.enable'); s('Page.enable'); s('Page.navigate',{url}); await new Promise(r=>setTimeout(r,7000)); s('Runtime.evaluate',{expression:'location.href+" | "+document.title'}); setTimeout(()=>process.exit(0), 2000) })
