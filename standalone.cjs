const crypto = require('node:crypto')
module.exports = (app, db, auth, admin, csrf) => {
  const path = '/admin/standalone'
  const hash = key => crypto.createHash('sha256').update(key).digest('hex')
  db.exec(`CREATE TABLE IF NOT EXISTS standalone_hosts(
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, digest TEXT UNIQUE,
    seen INTEGER DEFAULT 0, cpu INTEGER, ram INTEGER, disk INTEGER, uptime INTEGER)`)
  db.exec(`CREATE TABLE IF NOT EXISTS standalone_jobs(
    id INTEGER PRIMARY KEY AUTOINCREMENT, host INTEGER, label TEXT, state TEXT,
    updated INTEGER, UNIQUE(host,label));
    CREATE TABLE IF NOT EXISTS standalone_lxd(host INTEGER PRIMARY KEY)`)
  const jobs = db.prepare('SELECT * FROM standalone_jobs WHERE host=? ORDER BY id DESC')
  const capable = db.prepare('SELECT host FROM standalone_lxd WHERE host=?')
  app.post('/standalone/report', (req,res) => {
    const key = /^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization') || '')
    if (!key) return res.sendStatus(401)
    const digest = hash(key[1])
    const host = db.prepare('SELECT id,seen FROM standalone_hosts WHERE digest=?').get(digest)
    if (!host) return res.sendStatus(401)
    const now = Date.now()
    if (now-host.seen < 10000) return res.sendStatus(429)
    const data = ['cpu','ram','disk','uptime'].map(k=>req.body?.[k])
    if (!data.every((v,i)=>Number.isSafeInteger(v) && v>=0 && (i===3 || v<=100))) return res.sendStatus(400)
    db.prepare('UPDATE standalone_hosts SET seen=?,cpu=?,ram=?,disk=?,uptime=? WHERE id=?')
      .run(now,...data,host.id)
    if(req.body.lxd !== true){
      db.prepare('DELETE FROM standalone_lxd WHERE host=?').run(host.id)
      return res.sendStatus(204)
    }
    db.prepare('INSERT OR IGNORE INTO standalone_lxd VALUES(?)').run(host.id)
    const result=req.body.result
    if(Number.isSafeInteger(result?.id) && ['created','failed','timeout','capacity'].includes(result.state)){
      db.prepare("UPDATE standalone_jobs SET state=?,updated=? WHERE host=? AND id=? AND state='sent'")
        .run(result.state,now,host.id,result.id)
    }
    const pending=db.prepare("SELECT * FROM standalone_jobs WHERE host=? AND state='queued' ORDER BY id LIMIT 1").get(host.id)
    if(!pending)return res.sendStatus(204)
    // Never reissue an ambiguous launch after a dropped connection.
    db.prepare("UPDATE standalone_jobs SET state='sent',updated=? WHERE id=?").run(now,pending.id)
    res.set('Cache-Control','no-store').json({id:pending.id,label:pending.label})

  })
  function page(req,res,key='') {
    const rows = db.prepare('SELECT id,name,seen,cpu,ram,disk,uptime FROM standalone_hosts ORDER BY id DESC').all()
    res.set('Cache-Control','no-store').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Standalone VPS | ALPM</title><style>
    body{background:#101216;color:#eee;font:16px/1.55 system-ui;margin:6vh auto;max-width:840px;padding:16px}
    article,aside{background:#1d2027;border:1px solid #363940;padding:20px;border-radius:14px;margin:18px 0}
    a,b{color:#ffab62}input,button{padding:10px;border-radius:7px;border:none;margin:4px}
    button{background:#ffab62;cursor:pointer}code{overflow-wrap:anywhere;color:#95ead1}
    </style><a href="/admin/nodes">← Proxmox nodes</a><h1>Standalone VPS</h1>
    <p>Linux hosts · Refresh for latest readings · Offline after 2 minutes without a report</p>
    <form><input name="name" required placeholder="Server name" pattern="[a-zA-Z0-9_.\\x2d]{1,48}">
    <button>Add VPS</button></form>
    ${key?'<aside>Copy this private agent key now. It will only appear once.<br><code>'+key+'</code></aside>':''}
    ${rows.map(h=>`<article><b>${h.name}</b> · ${!h.seen?'Waiting for agent':Date.now()-h.seen<120000?'Online':'Offline'}
    ${h.seen?`<p>CPU ${h.cpu}% · RAM ${h.ram}% · Root disk ${h.disk}% · Uptime ${Math.floor(h.uptime/60)} min</p>Last report ${new Date(h.seen).toUTCString()}`:''}
    ${capable.get(h.id) && Date.now()-h.seen<120000 ? `<p>Ubuntu 24.04 · 1 CPU · 512 MiB RAM · 5 GiB disk</p>
    <button data-launch="${h.id}">Create LXD container</button>`:''}
    ${jobs.all(h.id).map(j=>`<p>alpm-${j.label} · ${j.state==='sent' && Date.now()-j.updated>720000?'Unknown — check host':j.state}</p>`).join('')}
    <button data-id="${h.id}">Disconnect</button></article>`).join('')}
    <script>
    async function update(data){
      const r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json','x-csrf-token':'${req.session.csrf}'},body:JSON.stringify(data)})
      if(!r.ok)return alert('Request failed ('+r.status+'). Check the name and login.')
      const html=await r.text();document.open();document.write(html);document.close()
    }
    document.querySelector('form').onsubmit=e=>{e.preventDefault();update({name:e.target.elements.name.value})}
    document.querySelectorAll('[data-launch]').forEach(b=>b.onclick=()=>{
      const label=prompt('Container name after alpm- (1–30 lowercase letters or digits)')
      if(label && /^[a-z0-9]{1,30}$/.test(label))update({host:Number(b.dataset.launch),label})
      else if(label)alert('Use 1–30 lowercase letters or digits.')
    })
    document.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{if(confirm('Remove this host and revoke its key?'))update({remove:Number(b.dataset.id)})})
    </script>`)
  }
  app.get(path,auth,admin,(req,res)=>page(req,res))
  app.post(path,auth,admin,csrf,(req,res)=>{
    const {name,remove}=req.body || {}
    const {host,label}=req.body || {}
    if(Number.isSafeInteger(host)){
      if(typeof label!=='string'||!/^[a-z0-9]{1,30}$/.test(label))return res.sendStatus(400)
      if(!capable.get(host)||!db.prepare('SELECT id FROM standalone_hosts WHERE id=? AND seen>?').get(host,Date.now()-120000))return res.sendStatus(409)
      if(jobs.all(host).some(j=>j.state==='queued'||(j.state==='sent' && Date.now()-j.updated<720000)))return res.sendStatus(409)
      if(!db.prepare("INSERT OR IGNORE INTO standalone_jobs(host,label,state,updated) VALUES(?,?,'queued',?)").run(host,label,Date.now()))return res.sendStatus(409)
      return page(req,res)
    }
    if(Number.isSafeInteger(remove)){
      db.prepare('DELETE FROM standalone_jobs WHERE host=?').run(remove)
      db.prepare('DELETE FROM standalone_lxd WHERE host=?').run(remove)
      db.prepare('DELETE FROM standalone_hosts WHERE id=?').run(remove)
      return page(req,res)
    }
    if(typeof name!=='string'||!/^[-a-zA-Z0-9_.]{1,48}$/.test(name))return res.sendStatus(400)
    const key=crypto.randomBytes(32).toString('hex')
    if(!db.prepare('INSERT OR IGNORE INTO standalone_hosts(name,digest) VALUES(?,?)').run(name,hash(key)).changes)return res.sendStatus(409)
    page(req,res,key)
  })
}
