import { drawWolf } from '../mirror/wolf.js'

const $ = id => document.getElementById(id)
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
const lerp = (a, b, t) => a + (b - a) * t
const ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2

// What opens inside the hall, behind the glass
const ROOMS = {
  ssh: { name: 'Servers', html: '<iframe sandbox="allow-scripts" src="hall/ssh.html" title="Server mirror, simulation"></iframe>' },
}
const OPEN = ['db', 'ssh']
let inside = null, hall = null
function enter(key) {
  if (key === 'db') { location.href = 'mirror/'; return }   // this one has a page of its own
  const r = ROOMS[key]
  $('name').textContent = r.name
  $('glass').innerHTML = r.html
  $('room').classList.add('on')
  document.body.classList.add('away')
  inside = key
  if (location.hash.slice(1) !== key) history.replaceState(null, '', '#' + key)
  $('back').focus({ preventScroll: true })
}
function leave() {
  if (!inside) return
  const key = inside
  inside = null
  $('room').classList.remove('on')
  document.body.classList.remove('away')
  history.replaceState(null, '', location.pathname + location.search)
  setTimeout(() => { if (!inside) $('glass').replaceChildren() }, 500)
  hall?.home()
  $('go-' + key).focus({ preventScroll: true })
}
const open = key => { $('cover').classList.remove('on'); hall ? hall.walk(key, () => enter(key)) : enter(key) }
function uncover() { hall ? hall.pull() : 0; setTimeout(() => $('cover').classList.add('on'), hall && !calm ? 900 : 0) }
$('go-db').onclick = () => open('db')
$('go-ssh').onclick = () => open('ssh')
$('go-next').onclick = uncover
$('back').onclick = leave
$('shut').onclick = () => { $('cover').classList.remove('on'); hall?.recover() }
$('idea').oninput = e => { $('send').href = 'https://github.com/scalingwolf/db-aimirror-mcp/issues/new?title=' + encodeURIComponent('Mirror for ' + e.target.value.trim()); hall?.idea(e.target.value.trim()) }
$('ask').onsubmit = e => { e.preventDefault(); $('send').click() }
addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('cover').classList.contains('on')) $('shut').click(); else leave() } })
// Coming back from the database mirror with the Back button
addEventListener('pageshow', e => { if (e.persisted) { document.body.classList.remove('away'); hall?.home() } })
addEventListener('hashchange', () => { const k = location.hash.slice(1); if (ROOMS[k] && inside !== k) enter(k); else if (!k) leave() })

try { hall = build() } catch (err) { console.warn('No 3D here, the buttons still work.', err) }
if (ROOMS[location.hash.slice(1)]) enter(location.hash.slice(1))

function build() {
  const T = THREE
  const gl = new T.WebGLRenderer({ antialias: true })
  gl.setPixelRatio(Math.min(devicePixelRatio, 2))
  gl.outputEncoding = T.sRGBEncoding
  gl.toneMapping = T.ACESFilmicToneMapping
  gl.toneMappingExposure = .92
  gl.shadowMap.enabled = true
  gl.shadowMap.type = T.PCFSoftShadowMap
  $('stage').append(gl.domElement)
  $('stage').classList.add('on')
  const el = gl.domElement
  const scene = new T.Scene()
  scene.background = new T.Color('#120306')
  scene.fog = new T.Fog('#120306', 11, 24)
  const cam = new T.PerspectiveCamera(36, 1, .02, 60)
  const world = new T.Group()
  scene.add(world)

  // Light: two warm stage spots and a little fill
  scene.add(new T.HemisphereLight('#ffd9c0', '#2a0508', .38))
  const spot = (x, z, power, shadow) => {
    const s = new T.SpotLight('#ffe0b8', power, 30, .62, .7, 1.2)
    s.position.set(x, 8.5, z); s.target.position.set(x * .15, 1, 0)
    if (shadow) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -.0006; s.shadow.radius = 5 }
    scene.add(s, s.target)
  }
  spot(-5.5, 5, 2.3, true); spot(6, 4, 1, false)

  // The curtain behind everything
  {
    const g = new T.PlaneGeometry(34, 11, 420, 1), p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      p.setZ(i, .26 * Math.sin(x * 4.1 + Math.sin(x * .9) * 1.6) + .1 * Math.sin(x * 9.7))
    }
    g.computeVertexNormals()
    const c = new T.Mesh(g, new T.MeshStandardMaterial({ color: '#6d0b17', roughness: .85 }))
    c.position.set(0, 5.4, -5.2); c.receiveShadow = true
    world.add(c)
  }

  const brass = new T.MeshStandardMaterial({ color: '#c58a35', roughness: .3, metalness: .75, emissive: '#4a2a08', emissiveIntensity: .7 })
  const W = 1.5, H = 2.75, FOOT = .16
  const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw?.(c.getContext('2d')); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; t.ctx = c.getContext('2d'); return t }
  const picks = []
  const stands = []

  // A glass that fades from one real screenshot to the next
  function film(names) {
    const tex = canvas(540, 990)
    const pics = names.map(n => { const i = new Image(); i.src = 'hall/' + n + '.jpg'; return i })
    let shown = -1
    tex.tick = t => {
      const beat = calm ? 1 : t / 2.4, i = Math.floor(beat) % pics.length, f = Math.min(1, (beat % 1) * 5)
      const now = pics[i], before = pics[(i + pics.length - 1) % pics.length]
      if (!now.complete || !now.naturalWidth || (f === 1 && shown === i)) return
      const c = tex.ctx
      c.globalAlpha = 1
      if (before.naturalWidth) c.drawImage(before, 0, 0, 540, 990)
      c.globalAlpha = f
      c.drawImage(now, 0, 0, 540, 990)
      shown = f === 1 ? i : -1
      tex.needsUpdate = true
    }
    return tex
  }
  // An empty glass: only the wolf, and the visitor's idea
  function emptyGlass() {
    const tex = canvas(540, 990)
    let word = null
    tex.write = w => {
      if (w === word) return
      word = w
      const c = tex.ctx, g = c.createLinearGradient(0, 0, 540, 990)
      g.addColorStop(0, '#e9dccb'); g.addColorStop(.5, '#b9a493'); g.addColorStop(1, '#6e4b47')
      c.fillStyle = g; c.fillRect(0, 0, 540, 990)
      c.fillStyle = '#fff5'; c.beginPath(); c.moveTo(60, 0); c.lineTo(210, 0); c.lineTo(0, 420); c.lineTo(0, 160); c.fill()
      c.fillStyle = '#3a0a10'; c.textAlign = 'center'
      c.font = '600 44px Poppins, sans-serif'; c.fillText('Mirror for', 270, 250)
      let size = 76
      do { c.font = `400 ${size -= 4}px Limelight, serif` } while (c.measureText(w || '?').width > 470 && size > 20)
      c.fillText(w || '?', 270, 345)
      drawWolf(c, 270, 700, 170, { mood: 'happy' })
      tex.needsUpdate = true
    }
    return tex
  }

  function stand(key, x, z, turn, tex) {
    const g = new T.Group()
    g.position.set(x, 0, z); g.rotation.y = turn
    const bar = (w, h, d, px, py, pz = 0) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), brass); m.position.set(px, py, pz); m.castShadow = true; g.add(m) }
    bar(.1, H + .1, .1, -W / 2, FOOT + H / 2); bar(.1, H + .1, .1, W / 2, FOOT + H / 2)
    bar(W + .1, .1, .1, 0, FOOT + H); bar(W + .1, .1, .1, 0, FOOT)
    bar(.14, .1, .6, -W / 2, .05); bar(.14, .1, .6, W / 2, .05)
    const ball = new T.Mesh(new T.SphereGeometry(.09, 20, 14), brass); ball.position.set(0, FOOT + H + .13, 0); g.add(ball)
    const glass = new T.Mesh(new T.PlaneGeometry(W - .1, H - .1), new T.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }))
    glass.position.set(0, FOOT + H / 2, .02); glass.userData.key = key
    const back = new T.Mesh(new T.PlaneGeometry(W - .1, H - .1), brass); back.rotation.y = Math.PI; back.position.copy(glass.position); back.position.z = -.02
    g.add(glass, back)
    world.add(g)
    picks.push(glass)
    const s = { key, x, z, turn, g, glass, tex }
    stands.push(s)
    return s
  }
  stand('db', -1.02, 0, .05, film(['db0', 'db1', 'db2', 'db3', 'db4', 'db5']))
  stand('ssh', 1.02, 0, -.05, film(['ssh0', 'ssh1', 'ssh2', 'ssh3']))
  stand('a', 3.05, -.75, -.32, emptyGlass())
  stand('b', -3.05, -.75, .32, emptyGlass())
  stand('c', 5.0, -2.1, -.5, emptyGlass())
  stand('d', -5.0, -2.1, .5, emptyGlass())
  const writeAll = w => stands.forEach(s => s.tex.write?.(w))
  writeAll('')
  document.fonts?.load('40px Limelight').then(() => { stands.forEach(s => { s.tex.write?.(' '); s.tex.write?.('') }) })

  // Velvet: a small cloth simulation that hangs from the top bar until it is pulled
  const velvet = canvas(512, 900, c => {
    c.fillStyle = '#7c0c1a'; c.fillRect(0, 0, 512, 900)
    c.strokeStyle = '#e8b563'; c.lineWidth = 9; c.strokeRect(26, 26, 460, 848)
    c.fillStyle = '#f0c274'; c.textAlign = 'center'; c.font = '600 330px Poppins, sans-serif'; c.fillText('?', 256, 560)
  })
  const NX = 28, NY = 32, CW = W + .3, CH = H + .12
  function cloth(s) {
    const geo = new T.PlaneGeometry(CW, CH, NX, NY), pos = geo.attributes.position
    const n = pos.count, p = new Float32Array(n * 3), q = new Float32Array(n * 3)
    const links = []
    const at = (i, j) => j * (NX + 1) + i
    const dx = CW / NX, dy = CH / NY
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
      if (i < NX) links.push([at(i, j), at(i + 1, j), dx])
      if (j < NY) links.push([at(i, j), at(i, j + 1), dy])
      if (i < NX && j < NY) links.push([at(i, j), at(i + 1, j + 1), Math.hypot(dx, dy)])
      if (j < NY - 1) links.push([at(i, j), at(i, j + 2), dy * 2])
    }
    const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({ map: velvet, roughness: .8, side: T.DoubleSide, transparent: true }))
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.userData.key = s.key
    s.g.add(mesh)
    const c = { s, mesh, held: true, gone: false, since: 0, poke: null }
    c.hang = () => {
      for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
        const k = at(i, j) * 3, d = j / NY, u = i / NX
        p[k] = q[k] = (u - .5) * CW * (1 - .05 * d)
        p[k + 1] = q[k + 1] = FOOT + H + .07 - d * CH
        p[k + 2] = q[k + 2] = .13 + (.25 + .75 * d) * (.055 * Math.sin(u * 25 + s.x) + .03 * Math.sin(u * 41 + d * 2))
      }
      c.held = true; c.gone = false; c.since = 0
      mesh.visible = true; mesh.material.opacity = 1; copy()
    }
    function copy() { pos.array.set(p); pos.needsUpdate = true; geo.computeVertexNormals() }
    c.step = (t, dt) => {
      if (c.gone) return
      const wind = calm ? 0 : .35
      for (let k = 0, i = 0; k < n; k++, i += 3) {
        if (c.held && k <= NX) continue
        const drag = p[i + 1] < .06 ? .8 : .985
        const vx = (p[i] - q[i]) * drag, vy = (p[i + 1] - q[i + 1]) * drag, vz = (p[i + 2] - q[i + 2]) * drag
        q[i] = p[i]; q[i + 1] = p[i + 1]; q[i + 2] = p[i + 2]
        p[i] += vx
        p[i + 1] += vy - 9.8 * dt * dt
        p[i + 2] += vz + (c.held ? wind * Math.sin(t * 1.3 + p[i] * 3 + s.x) : .5) * dt * dt
        if (c.poke) {
          const ax = p[i] - c.poke.x, ay = p[i + 1] - c.poke.y, r = ax * ax + ay * ay
          if (r < .12) p[i + 2] += (.12 - r) * .09 * c.poke.f
        }
      }
      for (let r = 0; r < 5; r++) {
        for (const [a, b, rest] of links) {
          const A = a * 3, B = b * 3
          const x = p[B] - p[A], y = p[B + 1] - p[A + 1], z = p[B + 2] - p[A + 2]
          const f = (1 - rest / (Math.sqrt(x * x + y * y + z * z) || 1)) * .5
          const pa = c.held && a <= NX, pb = c.held && b <= NX
          if (!pa) { const m = pb ? 2 : 1; p[A] += x * f * m; p[A + 1] += y * f * m; p[A + 2] += z * f * m }
          if (!pb) { const m = pa ? 2 : 1; p[B] -= x * f * m; p[B + 1] -= y * f * m; p[B + 2] -= z * f * m }
        }
        for (let i = 0; i < p.length; i += 3) {
          if (p[i + 2] < .085 && p[i + 1] > .1) p[i + 2] = .085
          if (p[i + 1] < .025) p[i + 1] = .025
        }
      }
      if (c.poke) c.poke.f *= .9
      if (!c.held) {
        c.since += dt
        if (c.since > 2.6) { mesh.material.opacity = Math.max(0, 1 - (c.since - 2.6) / .7); if (c.since > 3.3) { c.gone = true; mesh.visible = false } }
      }
      copy()
    }
    c.drop = () => {
      if (!c.held) return
      c.held = false
      if (calm) { c.gone = true; mesh.visible = false; return }
      for (let k = 0; k < n; k++) { q[k * 3 + 2] -= .012 + .012 * Math.random() * (k < 87); q[k * 3] -= .004 * Math.sign(s.x) }
    }
    c.hang()
    for (const l of links) { const a = l[0] * 3, b = l[1] * 3; l[2] = Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) }
    s.cloth = c
    picks.push(mesh)
    return c
  }
  const cloths = stands.filter(s => s.key !== 'db').map(cloth)

  // The wolf pup, on a card that always faces the visitor
  const fur = canvas(320, 320)
  const wolf = new T.Mesh(new T.PlaneGeometry(.8, .8), new T.MeshBasicMaterial({ map: fur, transparent: true, toneMapped: false, alphaTest: .02 }))
  wolf.position.set(0, .4, 1.15)
  const shade = new T.Mesh(new T.CircleGeometry(.26, 32), new T.MeshBasicMaterial({ color: '#000', transparent: true, opacity: .4, depthWrite: false }))
  shade.rotation.x = -Math.PI / 2; shade.position.set(0, .012, 1.15)
  world.add(wolf); scene.add(shade)
  const pup = { from: 0, to: 0, t: 1 }
  const send = m => { const x = m + (Math.abs(m) < 2 ? -m : -Math.sign(m) * 1.02); if (Math.abs(x - pup.to) < .05) return; pup.from = wolf.position.x; pup.to = x; pup.t = calm ? 1 : 0; if (calm) wolf.position.x = x }

  // The polished floor shows the whole hall upside down
  const under = world.clone()
  under.scale.y = -1
  scene.add(under)
  const twin = new Map(); { const a = [], b = []; world.traverse(o => a.push(o)); under.traverse(o => b.push(o)); a.forEach((o, i) => { twin.set(o, b[i]); b[i].castShadow = false }) }
  const floor = new T.Mesh(new T.PlaneGeometry(50, 40), new T.MeshStandardMaterial({ color: '#160507', roughness: .55, transparent: true, opacity: .84 }))
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
  scene.add(floor)

  // Camera
  const eye = new T.Vector3(), look = new T.Vector3(), goal = { eye: new T.Vector3(), look: new T.Vector3() }
  let trip = null, away = false, w = 1, h = 1, star = null
  function base() {
    const a = w / h, need = a > 1.3 ? 9.6 : 4.5
    const d = Math.max(7.6, need / (2 * Math.tan(cam.fov * Math.PI / 360) * a))
    goal.eye.set(0, 1.75, d); goal.look.set(0, a > 1.3 ? 1.68 : 1.6, 0)
    if (star && a < 1.1) { goal.eye.set(star.x * .8, 1.5, d * .8); goal.look.set(star.x, .9, star.z) }
  }
  function size() {
    w = $('stage').clientWidth; h = $('stage').clientHeight
    gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); base()
    if (!trip && !away) { eye.copy(goal.eye); look.copy(goal.look) }
  }
  const frame = new ResizeObserver(size); frame.observe($('stage')); size()

  const mouse = { x: 0, y: 0 }, ray = new T.Raycaster()
  let hot = null
  const at = e => { const r = el.getBoundingClientRect(); return new T.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2) }
  const hit = e => {
    ray.setFromCamera(at(e), cam)
    return ray.intersectObjects(picks.filter(o => o.visible))[0]
  }
  const mark = key => {
    if (hot === key) return
    hot = key
    $('go-db').classList.toggle('hot', key === 'db'); $('go-ssh').classList.toggle('hot', key === 'ssh')
    $('go-next').classList.toggle('hot', !!key && !OPEN.includes(key))
    if (key) send(stands.find(s => s.key === key).x)
  }
  el.addEventListener('pointermove', e => {
    const m = at(e); mouse.x = m.x; mouse.y = m.y
    const o = hit(e)
    el.style.cursor = o ? 'pointer' : ''
    mark(o?.object.userData.key || null)
    const s = o && stands.find(v => v.key === o.object.userData.key)
    if (s?.cloth?.held) { const l = s.g.worldToLocal(o.point.clone()); s.cloth.poke = { x: l.x, y: l.y, f: 1 } }
  })
  el.addEventListener('pointerleave', () => { mouse.x = mouse.y = 0; mark(null) })
  el.addEventListener('click', e => {
    const o = hit(e)
    if (!o || trip) return
    const s = stands.find(v => v.key === o.object.userData.key)
    if (OPEN.includes(s.key)) open(s.key)
    else { s.cloth.drop(); send(s.x); star = s; base(); setTimeout(() => $('cover').classList.add('on'), calm ? 0 : 900) }
  })
  for (const [id, key] of [['go-db', 'db'], ['go-ssh', 'ssh'], ['go-next', 'a']]) {
    $(id).addEventListener('pointerenter', () => send(stands.find(s => s.key === key).x))
    $(id).addEventListener('focus', () => send(stands.find(s => s.key === key).x))
  }

  // Loop
  let last = 0, spare = 0, blink = 3
  const STEP = 1 / 60
  function tick(ms) {
    requestAnimationFrame(tick)
    if (inside && !trip) return
    const t = ms / 1000, dt = Math.min(.05, t - last || .016)
    last = t; spare = Math.min(spare + dt, .05)
    while (spare >= STEP) { for (const c of cloths) c.step(t, STEP); spare -= STEP }
    for (const s of stands) {
      s.tex.tick?.(t)
      if (s.cloth) { const o = twin.get(s.cloth.mesh); o.visible = s.cloth.mesh.visible }
    }
    // wolf
    let squash = 1, lift = 0
    if (pup.t < 1) {
      pup.t = Math.min(1, pup.t + dt / (.45 + .1 * Math.abs(pup.to - pup.from)))
      wolf.position.x = lerp(pup.from, pup.to, pup.t)
      lift = Math.sin(pup.t * Math.PI) * .75
      squash = pup.t > .9 ? .88 : 1.06
    } else if (!calm) squash = 1 + .018 * Math.sin(t * 2.6)
    const row = Math.abs(wolf.position.x)
    wolf.position.z = 1.15 - Math.max(0, row - 1.4) * .42
    wolf.position.y = .4 + lift
    shade.position.x = wolf.position.x; shade.position.z = wolf.position.z; shade.scale.setScalar(1 - lift * .45)
    blink -= dt; if (blink < -.14) blink = 2 + Math.random() * 4
    fur.ctx.clearRect(0, 0, 320, 320)
    drawWolf(fur.ctx, 160, 168, 138, { squash, mood: 'happy', blink: blink < 0, look: Math.max(-1, Math.min(1, mouse.x * 1.4 - wolf.position.x * .15)), nod: -mouse.y * .5, wag: calm ? 0 : Math.sin(t * 9) })
    fur.needsUpdate = true
    twin.get(wolf).position.copy(wolf.position)
    // camera
    if (trip) {
      trip.t = Math.min(1, trip.t + dt / trip.time)
      const f = ease(trip.t)
      eye.lerpVectors(trip.eye0, trip.eye1, f); look.lerpVectors(trip.look0, trip.look1, f)
      if (trip.t === 1) { const done = trip.done; trip = null; done?.() }
    } else if (!away) {
      const k = 1 - .001 ** dt
      eye.x = lerp(eye.x, goal.eye.x + mouse.x * .55, k); eye.y = lerp(eye.y, goal.eye.y + mouse.y * .18, k); eye.z = lerp(eye.z, goal.eye.z, k)
      look.lerp(goal.look, k)
    }
    cam.position.copy(eye); cam.lookAt(look)
    gl.render(scene, cam)
  }
  requestAnimationFrame(tick)
  // The newest mirror is uncovered a moment after you arrive
  const ssh = stands.find(s => s.key === 'ssh')
  setTimeout(() => { ssh.cloth.drop(); send(ssh.x) }, calm ? 0 : 1500)

  const go = (e, l, time, done) => { trip = { t: 0, time: calm ? .01 : time, eye0: eye.clone(), look0: look.clone(), eye1: e, look1: l, done } }
  return {
    walk(key, done) {
      const s = stands.find(v => v.key === key)
      if (s.cloth?.held) s.cloth.drop()
      away = true
      document.body.classList.add('away')
      const mid = s.g.localToWorld(new T.Vector3(0, FOOT + H / 2, .02)), front = s.g.localToWorld(new T.Vector3(0, FOOT + H / 2, .5))
      go(front, mid, 1.25, done)
    },
    home() { star = null; base(); go(goal.eye.clone(), goal.look.clone(), .9, () => { away = false }) },
    pull() { const c = cloths.find(c => c.s.key !== 'ssh' && c.held); if (c) { c.drop(); send(c.s.x); star = c.s; base() } },
    recover() { cloths.forEach(c => { if (c.s.key !== 'ssh' && !c.held) c.hang() }); writeAll(''); star = null; base() },
    idea: writeAll,
  }
}
