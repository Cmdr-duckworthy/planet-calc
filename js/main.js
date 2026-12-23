// The game itself: picture, camera, input and menus.
import * as THREE from '../vendor/three.module.min.js'
import { TYPES, DT, makeWorld, makeBody, step, starterSystem, circularVelocity, dominant, predict, save, load } from './physics.js'
import { PlanetView, airColor, smooth, mix, rng } from './planet.js'
import { Surface, sizeOf } from './surface.js'
import { sfx, store, isMuted, setMuted } from './sound.js'

const $ = id => document.getElementById(id), canvas = $('view')
const phone = matchMedia('(pointer: coarse)').matches
const world = makeWorld(phone ? 220 : 500)

// ---------- picture ----------
const SPACE = new THREE.Color('#0d2730'), FOV = 50, CLOSEST = 0.3, FARTHEST = 1600
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 9000)
scene.background = SPACE.clone()
const ambient = new THREE.HemisphereLight('#bfe6e6', '#54707a', 1.1), sunlight = new THREE.PointLight('#fff0d2', 2.7, 0, 0); scene.add(ambient, sunlight)
const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
const post = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ // fewer colours, with the gaps filled by a dot pattern
  uniforms: { t: { value: target.texture } }, depthTest: false, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader: `uniform sampler2D t;
  float bayer(ivec2 p){int x=p.x&3,y=p.y&3,q=x^y;return float(((q&1)<<3)|((y&1)<<2)|(q&2)|((y&2)>>1))/16.+.03;}
  void main(){ivec2 p=ivec2(gl_FragCoord.xy);vec3 c=pow(clamp(texelFetch(t,p,0).rgb,0.,1.),vec3(1./2.2));gl_FragColor=vec4(floor(c*18.+bayer(p))/18.,1.);}`,
}))
post.frustumCulled = false; const postScene = new THREE.Scene().add(post)
let W = 1, H = 1, sharp = 1 // sharp drops when the device can not keep up
function resize() {
  W = innerWidth; H = innerHeight
  const s = Math.min(W, H) / (400 * sharp), w = Math.round(W / s), h = Math.round(H / s)
  renderer.setSize(w, h, false); target.setSize(w, h); camera.aspect = W / H; camera.updateProjectionMatrix()
}
addEventListener('resize', resize); resize()

{ // stars in the sky
  const r = rng(4), p = [], c = [], tones = ['#f6efe0', '#9fe0e0', '#f7c548', '#ee9a7a'].map(t => new THREE.Color(t))
  for (let i = 0; i < 1400; i++) { const y = r() * 2 - 1, a = r() * 6.283, q = Math.sqrt(1 - y * y), t = tones[r() ** 2 * 4 | 0], k = 0.25 + r() * 0.75; p.push(q * Math.cos(a) * 7000, y * 7000, q * Math.sin(a) * 7000); c.push(t.r * k, t.g * k, t.b * k) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3))
  var stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false })); stars.renderOrder = -1; stars.frustumCulled = false; scene.add(stars)
}
const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true }), world.maxDebris); rocks.frustumCulled = false; rocks.setColorAt(0, new THREE.Color()); scene.add(rocks)

const line = (n, color, colors) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); if (colors) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); return [g, new THREE.LineBasicMaterial({ color, vertexColors: !!colors, transparent: true, depthWrite: false, blending: colors ? THREE.AdditiveBlending : THREE.NormalBlending })] }
const TRAIL = 110, trails = new THREE.LineSegments(...line(60 * TRAIL * 2, '#ffffff', true)), path = new THREE.Line(...line(400, '#f7c548')), arrow = new THREE.Line(...line(2, '#ee6352')), ghost = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), new THREE.MeshLambertMaterial())
for (const o of [trails, path, arrow, ghost]) { o.frustumCulled = false; scene.add(o) }
const flashes = [], flashShape = new THREE.IcosahedronGeometry(1, 2)
function flash(e) { const m = new THREE.Mesh(flashShape, new THREE.MeshBasicMaterial({ color: '#ff9d4d', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); m.position.set(e.x, e.y, e.z); m.userData = { t: 0, size: e.size, on: e.big && !e.big.dead ? e.big : null }; scene.add(m); flashes.push(m) }

// ---------- planets on screen ----------
const views = new Map()
let surface = null // cities of the planet you are visiting
function syncViews() {
  for (const b of world.bodies) if (!views.has(b)) { const v = new PlanetView(b, scene); v.trail = []; views.set(b, v); const o = dominant({ bodies: world.bodies.filter(o => o.mass > b.mass) }, b); v.every = o ? Math.round(Math.min(240, Math.max(6, 4 * Math.sqrt(Math.hypot(o.x - b.x, o.z - b.z) ** 3 / o.mass)))) : 60 } // a trail covers most of one orbit
  for (const [b, v] of views) if (b.dead || !world.bodies.includes(b)) { if (surface?.planet === v) { surface.dispose(); surface = null } v.dispose(); views.delete(b) }
}

// ---------- camera ----------
// q points from the middle of the planet to the spot you look at (its z axis), with y as the top of the screen. h is how far the camera is from that spot.
const cam = { focus: null, q: new THREE.Quaternion(), h: 900, want: 900, carry: new THREE.Vector3(), base: 1, goal: null, tilt: 0 }
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1), tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion(), u = new THREE.Vector3(), look = new THREE.Vector3(), a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), m4 = new THREE.Matrix4(), col = new THREE.Color()
const turn = (axis, angle) => tq.setFromAxisAngle(axis, angle)
const solid = b => b && TYPES[b.type].solid
const down = () => cam.focus && solid(cam.focus) && cam.h < cam.focus.radius * 1.2 // close enough to be "on" the planet
const minH = b => solid(b) ? CLOSEST : b.radius * 0.6
function focusOn(b, want) {
  if (!b) return
  if (cam.focus && cam.focus !== b) { cam.carry.add(a1.set(cam.focus.x - b.x, cam.focus.y - b.y, cam.focus.z - b.z)); if (down() && !want) want = b.radius * 5 }
  cam.focus = b; cam.goal = null; if (want) cam.want = want
  cam.want = Math.max(cam.want, minH(b)); showInfo()
}
const biggest = () => world.bodies.reduce((m, b) => !m || b.mass > m.mass ? b : m, null)
const sunBody = () => world.bodies.reduce((m, b) => b.type === 'star' && (!m || b.mass > m.mass) ? b : m, null)
const overview = () => (H > W ? 1500 : 860)
function home() { focusOn(sunBody() ?? biggest(), overview()); }
function land() { // fly down to a city, one in daylight if there is one
  const b = cam.focus, v = views.get(b); if (!solid(b)) return
  const sun = sunlight.position.clone().sub(a1.set(b.x, b.y, b.z)).normalize().applyAxisAngle(Y, -v.spin)
  const c = [...v.ground.cities].sort((p, q) => q.c.dot(sun) - p.c.dot(sun))[0]
  cam.goal = c ? c.c : sun.clone(); cam.want = c ? 0.85 : 1.2
}
function moveCamera(dt) {
  const b = cam.focus; if (!b) return
  const v = views.get(b), R = b.radius, scale = R / v.r0
  cam.carry.multiplyScalar(Math.exp(-dt * 5)); if (cam.carry.length() < 1e-4) cam.carry.set(0, 0, 0)
  cam.want = Math.min(FARTHEST, Math.max(minH(b), cam.want))
  cam.h = Math.exp(mix(Math.log(cam.h), Math.log(cam.want), 1 - Math.exp(-dt * (cam.goal ? 2.6 : 9))))
  if (cam.goal) {
    u.copy(cam.goal).applyAxisAngle(Y, v.spin); a1.copy(Z).applyQuaternion(cam.q)
    cam.q.premultiply(tq.identity().slerp(tq2.setFromUnitVectors(a1, u), 1 - Math.exp(-dt * 4)))
    if (cam.h < cam.want * 1.05 && a1.angleTo(u) < 0.01) cam.goal = null
  }
  if (cam.h > R * 1.2) { // away from the ground, keep north up
    u.copy(Z).applyQuaternion(cam.q); if (Math.abs(u.y) > 0.96) { u.y = 0.96 * Math.sign(u.y); const s = Math.sqrt((1 - 0.96 ** 2) / (u.x * u.x + u.z * u.z || 1)); u.x *= s; u.z *= s; u.normalize() }
    a1.crossVectors(Y, u).normalize(); a2.crossVectors(u, a1); cam.q.slerp(tq.setFromRotationMatrix(m4.makeBasis(a1, a2, u)), 1 - Math.exp(-dt * 5))
  }
  u.copy(Z).applyQuaternion(cam.q)
  const ground = solid(b) ? v.ground.height(a1.copy(u).applyAxisAngle(Y, -v.spin)) * scale : 0
  cam.base = mix(cam.base, R + ground, 1 - Math.exp(-dt * 8))
  const t = cam.tilt = solid(b) ? 1.2 * (1 - smooth(0.35, Math.max(1.2, R * 0.9), cam.h)) : 0
  look.set(b.x, b.y, b.z).add(cam.carry).addScaledVector(u, cam.base)
  camera.quaternion.copy(cam.q).multiply(turn(X, t))
  camera.position.copy(Z).applyQuaternion(camera.quaternion).multiplyScalar(cam.h).add(look)
  if (t > 0.05 && cam.carry.length() < 1) { // stay above hills
    a1.copy(camera.position).sub(a2.set(b.x, b.y, b.z)); const r = a1.length(), low = R + v.ground.height(a1.divideScalar(r).applyAxisAngle(Y, -v.spin)) * scale + 0.05
    if (r < low) camera.position.sub(a2).setLength(low).add(a2)
  }
  camera.near = Math.min(4, Math.max(0.01, cam.h * 0.06)); camera.updateProjectionMatrix(); camera.updateMatrixWorld()
}
// Turn the view by a drag in pixels
function pan(dx, dy) {
  const b = cam.focus; if (!b) return
  cam.goal = null
  const perPixel = 2 * cam.h * Math.tan(FOV * Math.PI / 360) / H / b.radius, k = Math.min(0.006, perPixel)
  if (cam.h > b.radius * 1.2) cam.q.premultiply(turn(Y, -dx * k)).multiply(turn(X, -dy * k))
  else cam.q.multiply(turn(Y, -dx * k)).multiply(turn(X, -dy * k / Math.max(0.45, Math.cos(cam.tilt))))
  cam.q.normalize()
}
const twist = angle => { if (cam.focus && cam.h <= cam.focus.radius * 1.2) cam.q.multiply(turn(Z, angle)) }

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2()
const aimRay = (x, y) => { ndc.set(x / W * 2 - 1, 1 - y / H * 2); ray.setFromCamera(ndc, camera); return ray.ray }
const ball = new THREE.Sphere()
function hitPlanet(x, y, r = cam.base) { ball.center.set(cam.focus.x, cam.focus.y, cam.focus.z).add(cam.carry); ball.radius = r; return aimRay(x, y).intersectSphere(ball, new THREE.Vector3()) }
function bodyAt(x, y) {
  let best = null, close = 1e9
  for (const b of world.bodies) {
    a1.set(b.x, b.y, b.z); const d = a1.distanceTo(camera.position); a1.project(camera); if (a1.z > 1) continue
    const px = Math.hypot((a1.x + 1) / 2 * W - x, (1 - a1.y) / 2 * H - y), r = Math.max(phone ? 26 : 16, b.radius / d * H / (2 * Math.tan(FOV * Math.PI / 360)))
    if (px < r && px / r + d * 1e-5 < close) { close = px / r + d * 1e-5; best = b }
  }
  return best
}
function zoom(f, x, y) { // f below 1 goes in, towards the pointer
  const b = cam.focus; if (!b) return
  if (f < 1 && !down()) { const o = bodyAt(x, y); if (o && o !== b) return focusOn(o, Math.max(minH(o), Math.min(cam.want * f, a1.set(o.x, o.y, o.z).distanceTo(camera.position)))) }
  if (f < 1 && cam.h < b.radius * 6 && cam.want > minH(b) * 1.01) {
    const p = hitPlanet(x, y); if (p) { p.sub(ball.center).normalize(); u.copy(Z).applyQuaternion(cam.q); cam.q.premultiply(tq.identity().slerp(tq2.setFromUnitVectors(u, p), Math.min(0.5, 1 - f))) }
  }
  cam.goal = null; cam.want = Math.min(FARTHEST, Math.max(minH(b), cam.want * f))
}

// ---------- picking up people, cars and planes ----------
const hold = { id: null, x: 0, y: 0, v: new THREE.Vector3(), at: new THREE.Vector3() }
const toLocal = p => p.applyMatrix4(m4.copy(surface.planet.group.matrix).invert())
function actorAt(x, y) {
  if (!surface) return null
  const f = H / (2 * Math.tan(FOV * Math.PI / 360)), ground = hitPlanet(x, y), edge = ground ? ground.distanceTo(camera.position) * 1.4 + 0.1 : 1e9
  let best = null, close = phone ? 34 : 20
  for (const a of surface.actors()) {
    a1.copy(a.p).applyMatrix4(surface.planet.group.matrix); const d = a1.distanceTo(camera.position), size = sizeOf(a) / d * f
    if (size < 3 || d > edge) continue
    a1.project(camera); if (a1.z > 1) continue
    const px = Math.hypot((a1.x + 1) / 2 * W - x, (1 - a1.y) / 2 * H - size / 2 - y) - size * 0.5
    if (px < close) { close = px; best = a }
  }
  return best
}
function carry(dt) {
  const a = surface?.held; if (!a) return
  const edge = 70, k = 420 * dt // near the side of the screen, the view follows
  const ex = hold.x < edge ? edge - hold.x : hold.x > W - edge ? W - edge - hold.x : 0, ey = hold.y < edge ? edge - hold.y : hold.y > H - edge ? H - edge - hold.y : 0
  if (ex || ey) pan(ex / edge * k, ey / edge * k)
  const lift = a.kind === 'planes' ? 0.12 : 0.07, far = hitPlanet(hold.x, hold.y, cam.base + lift), p = far && far.distanceTo(camera.position) < cam.h ? far : aimRay(hold.x, hold.y).at(cam.h, new THREE.Vector3()) // near enough that no building hides it
  toLocal(p); const old = a1.copy(a.p); a.p.lerp(p, 1 - Math.exp(-dt * 16)); hold.v.lerp(old.subVectors(a.p, old).divideScalar(Math.max(dt, 0.004)), 1 - Math.exp(-dt * 14))
}
function letGo() {
  if (!surface?.held) { hold.id = null; canvas.classList.remove('hold'); return }
  hold.v.addScaledVector(a1.copy(surface.held.p).normalize(), hold.v.length() * 0.35) // throws arc upwards
  if (hold.v.length() > 0.3) sfx.toss(Math.min(1, hold.v.length() / 2))
  surface.drop(hold.v); hold.id = null; canvas.classList.remove('hold')
}

// ---------- making planets ----------
const draft = { on: false, type: 'terra', size: 4, mass: 0, color: '' }
let aim = null // { start, end, moved }
const plane = new THREE.Plane(Y, 0)
const onPlane = (x, y) => aimRay(x, y).intersectPlane(plane, new THREE.Vector3())
function draftBody() {
  const o = { type: draft.type, radius: draft.size, mass: draft.mass, x: aim.start.x, z: aim.start.z }
  const v = aim.moved ? { vx: (aim.end.x - aim.start.x) * 0.12, vz: (aim.end.z - aim.start.z) * 0.12 } : circularVelocity(world, o, draft.mass)
  return { ...o, ...v, color: draft.color }
}
function setLine(l, pts) { const p = l.geometry.attributes.position; p.array.set(pts.slice(0, p.array.length)); p.needsUpdate = true; l.geometry.setDrawRange(0, Math.min(p.count, pts.length / 3)) }
function drawAim() {
  ghost.visible = arrow.visible = path.visible = !!aim; if (!aim) return
  const o = { vy: 0, y: 0, ...draftBody() }; ghost.position.copy(aim.start); ghost.scale.setScalar(draft.size); ghost.material.color.set(draft.color)
  setLine(arrow, [...aim.start.toArray(), ...(aim.moved ? aim.end : aim.start).toArray()])
  if (aim.dirty) { aim.dirty = false; setLine(path, predict(world, { ...o, ax: 0, ay: 0, az: 0, vx: o.vx ?? 0, vz: o.vz ?? 0 }, phone ? 260 : 390, 0.15)) }
}
function launch() {
  if (world.bodies.length >= 60) toast('That is as many planets as fit. Delete one first.')
  else { const b = makeBody(draftBody()); world.bodies.push(b); syncViews(); sfx.launch(); toast(b.name + ' is on its way') }
  aim = null
}

// ---------- pointers ----------
const pointers = new Map()
let tap = null
const two = () => { const [a, b] = [...pointers.values()].filter(p => p.id !== hold.id); return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), t: Math.atan2(b.y - a.y, b.x - a.x) } : null }
canvas.addEventListener('contextmenu', e => e.preventDefault())
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId); canvas.focus({ preventScroll: true })
  const p = { id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button }; pointers.set(p.id, p); tap = pointers.size === 1 ? { x: p.x, y: p.y, t: performance.now() } : null
  if (pointers.size > 1) { if (aim) { aim = null; document.body.classList.remove('aiming') } return }
  if (e.button !== 0) return
  if (draft.on) { const s = onPlane(p.x, p.y); if (s) { aim = { start: s, end: s, moved: false, dirty: true }; document.body.classList.add('aiming') } return }
  const a = actorAt(p.x, p.y)
  if (a) { cam.goal = null; surface.grab(a); sfx[a.kind](); hold.id = p.id; hold.x = p.x; hold.y = p.y; hold.v.set(0, 0, 0); tap = null; canvas.classList.add('hold') }
})
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId); if (!p) return
  const dx = e.clientX - p.x, dy = e.clientY - p.y, before = two()
  p.x = e.clientX; p.y = e.clientY; if (tap && Math.hypot(p.x - tap.x, p.y - tap.y) > 9) tap = null
  if (p.id === hold.id) { hold.x = p.x; hold.y = p.y; return }
  if (aim) { const s = onPlane(p.x, p.y); if (s) { aim.end = s; aim.moved ||= !tap; aim.dirty = true } return }
  if (before) { const now = two(); zoom(before.d / Math.max(20, now.d), now.x, now.y); twist(now.t - before.t); pan(now.x - before.x, now.y - before.y) }
  else if (!draft.on || p.button) { if (p.button === 2 && down()) { twist(dx * 0.006); pan(0, dy) } else pan(dx, dy) }
})
const lift = e => {
  if (!pointers.delete(e.pointerId)) return
  if (e.pointerId === hold.id) return letGo()
  if (aim) { document.body.classList.remove('aiming'); if (e.type === 'pointerup') launch(); else aim = null; return }
  if (tap && e.type === 'pointerup' && performance.now() - tap.t < 400 && !draft.on) { const b = bodyAt(tap.x, tap.y); if (b && !(down() && b === cam.focus)) focusOn(b, b === cam.focus ? Math.min(cam.want, b.radius * 4) : undefined) }
}
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift)
canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(Math.max(-80, Math.min(80, e.deltaMode ? e.deltaY * 30 : e.deltaY)) * 0.0022), e.clientX, e.clientY) }, { passive: false })

const keys = new Set()
addEventListener('keydown', e => {
  if (e.target.matches('input') || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.code === 'Space') { if (e.target.matches('button:focus-visible')) return; e.preventDefault(); setSpeed(speed ? 0 : lastSpeed) }
  else if (e.code === 'KeyN') openMaker(!draft.on)
  else if (e.code === 'KeyM') mute(!isMuted())
  else if (e.code === 'Escape') { if (aim) { aim = null; document.body.classList.remove('aiming') } else if (draft.on) openMaker(false); else if (down()) home() }
  else if (e.code === 'Delete' || e.code === 'Backspace') erase()
  else keys.add(e.code)
})
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear())
function readKeys(dt) {
  const k = (...c) => c.some(x => keys.has(x)) ? 1 : 0, s = 620 * dt, x = k('KeyA', 'ArrowLeft') - k('KeyD', 'ArrowRight'), y = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), r = k('KeyQ') - k('KeyE'), z = k('Minus', 'NumpadSubtract') - k('Equal', 'NumpadAdd')
  if (x || y) pan(x * s, y * s); if (r) twist(r * dt * 1.6); if (z) zoom(Math.exp(z * dt * 1.8), W / 2, H / 2)
}

// ---------- menus ----------
let speed = 1, lastSpeed = 1, toastTimer
function setSpeed(s) { speed = s; if (s) lastSpeed = s; for (const b of document.querySelectorAll('[data-speed]')) { const on = +b.dataset.speed === s; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on) } }
for (const b of document.querySelectorAll('[data-speed]')) b.onclick = () => setSpeed(+b.dataset.speed)
function toast(text) { $('toast').textContent = text; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 2600) }
const round = n => n >= 100 ? Math.round(n).toLocaleString('en') : n.toPrecision(2)
function showInfo() {
  const b = cam.focus; $('info').hidden = !b || draft.on || down(); if (!b) return
  const by = world.bodies.length > 1 ? dominant({ bodies: world.bodies.filter(o => o !== b && o.mass > b.mass) }, b) : null
  const text = { name: b.name, kind: TYPES[b.type].label, mass: round(b.mass), size: round(b.radius), speed: round(Math.hypot(b.vx - (by?.vx ?? 0), b.vy - (by?.vy ?? 0), b.vz - (by?.vz ?? 0))) }
  for (const k in text) if ($(k).textContent !== text[k]) $(k).textContent = text[k]
  $('visit').hidden = !views.get(b)?.ground.cities.length
}
function pickType(t) {
  draft.type = t; draft.color = TYPES[t].color; draft.size = t === 'star' ? 12 : t === 'gas' ? 8 : 3.6; draft.mass = TYPES[t].density * draft.size ** 3
  for (const b of $('types').children) { const on = b.dataset.type === t; b.classList.toggle('on', on); b.setAttribute('aria-checked', on) }
  showDraft()
}
function showDraft() { $('sizeIn').value = draft.size; $('massIn').value = Math.log10(draft.mass); $('colorIn').value = draft.color; $('sizeOut').textContent = round(draft.size); $('massOut').textContent = round(draft.mass) }
for (const [t, o] of Object.entries(TYPES)) { const b = document.createElement('button'); b.type = 'button'; b.textContent = o.label; b.dataset.type = t; b.setAttribute('role', 'radio'); b.onclick = () => pickType(t); $('types').append(b) }
$('sizeIn').oninput = e => { draft.size = +e.target.value; draft.mass = TYPES[draft.type].density * draft.size ** 3; showDraft() }
$('massIn').oninput = e => { draft.mass = 10 ** e.target.value; showDraft() }
$('colorIn').oninput = e => { draft.color = e.target.value }
$('maker').onsubmit = e => e.preventDefault()
function openMaker(on) {
  draft.on = on; $('maker').hidden = !on; canvas.classList.toggle('aim', on); $('new').classList.toggle('on', on)
  if (on && cam.focus) { // look down on the orbits
    if (cam.want < 150) home()
    u.copy(Z).applyQuaternion(cam.q); if (Math.abs(u.y) < 0.6) { const f = Math.hypot(u.x, u.z) || 1; tilted.set(u.x / f, 1, u.z / f).normalize(); cam.goal = tilted.clone().applyAxisAngle(Y, -views.get(cam.focus).spin) }
  }
  showInfo()
}
const tilted = new THREE.Vector3()
function erase() { const b = cam.focus; if (!b || draft.on) return; b.dead = true; world.bodies.splice(world.bodies.indexOf(b), 1); toast(b.name + ' deleted'); refocus(b); syncViews() }
function refocus(old, next) { if (world.bodies.length) focusOn(next ?? dominant(world, old) ?? biggest(), Math.max(cam.want, 60)); else { cam.focus = null; showInfo() } }
$('new').onclick = () => openMaker(!draft.on); $('done').onclick = () => openMaker(false); $('visit').onclick = land; $('space').onclick = home; $('delete').onclick = erase
function reset(saved) {
  letGo(); openMaker(false); world.events.length = 0; for (const b of world.bodies) b.dead = true
  if (!(typeof saved === 'string' && load(world, saved))) { starterSystem(world); syncViews(); for (let i = 0; i < 5400; i++) { step(world); mark() } } // so the orbits are already drawn
  syncViews(); cam.focus = null; cam.carry.set(0, 0, 0); cam.h = overview() * 1.5; cam.q.setFromRotationMatrix(m4.lookAt(a1.set(0.35, 0.62, 0.7), a2.set(0, 0, 0), Y)); cam.base = 20; home(); setSpeed(1) }
let sure // Reset throws the saved system away, so it takes two presses
const unsure = () => { clearTimeout(sure); sure = 0; $('reset').textContent = 'Reset'; $('reset').classList.remove('main') }
$('reset').onclick = () => { if (sure) { unsure(); reset(); keep() } else { $('reset').textContent = 'Sure?'; $('reset').classList.add('main'); sure = setTimeout(unsure, 3000) } }
function mute(on) { setMuted(on); $('sound').textContent = on ? 'Sound off' : 'Sound on'; $('sound').setAttribute('aria-pressed', !on) }
$('sound').onclick = () => mute(!isMuted()); mute(isMuted())
document.addEventListener('click', e => { if (e.target.closest('button')) sfx.click() })

// The system is kept in this browser, every few seconds and when the page goes away
const SAVE = 'planet-calc-system'
function keep() { try { store?.setItem(SAVE, save(world)) } catch {} } // storage full or blocked: play on without saving
setInterval(keep, 5000); addEventListener('pagehide', keep); document.addEventListener('visibilitychange', () => { if (document.hidden) keep() })
function hint() {
  const t = phone
  return !world.bodies.length ? 'Empty space. Make a new planet or press Reset.'
    : draft.on ? (t ? 'Tap for an orbit. Drag to launch. Two fingers move the view.' : 'Click for an orbit. Drag to launch. Right drag turns the view.')
    : surface?.held ? 'Let go to drop. Flick to throw.'
    : down() ? (t ? 'Touch a person, car or plane to pick it up.' : 'Grab a person, car or plane. WASD to move, Q and E to turn.')
    : t ? 'Tap a planet, then pinch to zoom down to its cities.' : 'Click a planet, then scroll to zoom down to its cities.'
}

const WORDS = { merge: e => `${e.small.name} crashed into ${e.big.name}`, shatter: e => `${e.small.name} and ${e.big.name} shattered`, tide: e => `${e.big.name} is tearing ${e.small.name} apart`, torn: e => `${e.small.name} was torn to pieces`, lost: e => `${e.small.name} drifted away` }
function events() {
  for (const e of world.events) {
    if (e.kind !== 'lost' && e.kind !== 'tide') flash(e)
    if (e.kind !== 'lost') sfx[e.kind](Math.max(0.12, Math.min(0.8, 1 - a1.set(e.x, e.y, e.z).distanceTo(camera.position) / (cam.h * 2 + 150))) * (e.small.clan ? 0.4 : 1), e.size)
    if (!(e.small.clan && e.kind === 'merge')) toast(WORDS[e.kind](e))
  }
  world.events.length = 0
  syncViews()
  if (cam.focus?.dead) { const f = cam.focus; let near = null, d = 1e9; for (const b of world.bodies) { const k = Math.hypot(b.x - f.x, b.y - f.y, b.z - f.z) - b.radius; if (k < d) { d = k; near = b } } refocus(f, near) }
}

// ---------- each frame ----------
let left = 0, last = 0, slow = 0, tick = 0
const dead = new THREE.Vector3(), rockQ = new THREE.Quaternion(), hot = new THREE.Color('#ffb35c')
function mark() { tick++; for (const [b, v] of views) if (tick % v.every === 0) { v.trail.push(b.x, b.y, b.z); if (v.trail.length > TRAIL * 3) v.trail.splice(0, 3) } }
function advance(dt) {
  if (!speed || aim) return
  left = Math.min(left + dt * speed, 0.3)
  while (left >= DT) { step(world); left -= DT; mark() }
  for (const [b, v] of views) { const s = b.type === 'gas' ? 0.12 : 0.035; const turnBy = s * dt * speed; v.spin += turnBy; if (b === cam.focus && cam.h < b.radius * 1.5) cam.q.premultiply(turn(Y, turnBy)) }
}
function drawTrails() {
  const p = trails.geometry.attributes.position, c = trails.geometry.attributes.color, close = cam.focus ? smooth(1.5, 6, cam.h / cam.focus.radius) : 1; let n = 0
  trails.visible = close > 0.01
  if (trails.visible) for (const [b, v] of views) {
    if (b.type === 'star') continue
    const t = v.trail, m = t.length / 3; col.set(b.color)
    for (let i = 0; i < m && n < p.count - 2; i++) { const j = i * 3, end = i === m - 1 ? [b.x, b.y, b.z] : [t[j + 3], t[j + 4], t[j + 5]], k = (i / m) ** 1.5 * 0.9 * close; p.setXYZ(n, t[j], t[j + 1], t[j + 2]); c.setXYZ(n++, col.r * k, col.g * k, col.b * k); p.setXYZ(n, ...end); c.setXYZ(n++, col.r * k, col.g * k, col.b * k) }
  }
  trails.geometry.setDrawRange(0, n); p.needsUpdate = c.needsUpdate = true
}
function drawRocks(now) {
  world.debris.forEach((d, i) => {
    rockQ.setFromAxisAngle(a1.set(1, i % 3 - 1, 0.5).normalize(), now + i); rocks.setMatrixAt(i, m4.compose(a2.set(d.x, d.y, d.z), rockQ, dead.setScalar(d.size * Math.min(1, (90 - d.age) / 5))))
    rocks.setColorAt(i, col.set(d.color).lerp(hot, d.heat).multiplyScalar(1 + d.heat * 2))
  })
  rocks.count = world.debris.length; rocks.visible = rocks.count > 0; rocks.instanceMatrix.needsUpdate = rocks.instanceColor.needsUpdate = true
}
const skyTint = new THREE.Color()
function frame(ms, forced) {
  const now = ms / 1000, real = forced ?? Math.min(0.1, now - last || 0.016), dt = Math.min(0.05, real); last = now
  if (!forced) { slow = slow * 0.97 + (real > 0.036 ? 0.03 : 0); if (slow > 0.6 && sharp > 0.6) { sharp -= 0.2; slow = 0; resize() } }
  readKeys(dt); advance(dt); events()
  const sun = sunBody(); if (sun) sunlight.position.set(sun.x, sun.y, sun.z); else sunlight.position.set(2000, 1500, 800)
  sunlight.color.set(sun ? sun.color : '#dff3f3').lerp(a_white, 0.75)
  moveCamera(real)
  const b = cam.focus, v = views.get(b), near = b ? smooth(b.radius * 0.8, b.radius * 0.15, cam.h) : 0
  const dotSize = down() ? 0 : 9 * Math.tan(FOV * Math.PI / 360) / H // far planets never shrink below a visible dot
  for (const [o, w] of views) { w.update(sunlight.position, o !== b || cam.h > o.radius, o === b ? 1 - near : 1, Math.max(1, dotSize * a1.set(o.x, o.y, o.z).distanceTo(camera.position) / o.radius)); w.detail(o === b && cam.h < o.radius * 3.5) }
  for (const [o, w] of views) if (w.glow) w.glow.material.opacity = mix(0.12, 1, smooth(1.5, 8, a1.set(o.x, o.y, o.z).distanceTo(camera.position) / o.radius)) // do not flood the screen up close
  if (b && solid(b) && cam.h < b.radius * 3.5) { if (surface?.planet !== v) { surface?.dispose(); surface = new Surface(v, phone) } } else if (surface && !surface.held) { surface.dispose(); surface = null }
  if (surface) { m4.copy(surface.planet.group.matrix).invert(); surface.update(camera.position.clone().applyMatrix4(m4), look.clone().applyMatrix4(m4), aim ? 0 : dt * Math.min(speed, 2), down() ? dt : 0, now); carry(dt) }

  // the sky turns to daylight as you go down
  const day = b ? smooth(-0.25, 0.35, a1.copy(sunlight.position).sub(a2.set(b.x, b.y, b.z)).normalize().dot(u.copy(Z).applyQuaternion(cam.q))) : 0, air = near * (b && solid(b) ? 1 : 0)
  if (b) skyTint.set(airColor(b) ?? '#0d2730').multiplyScalar(0.1 + 0.8 * day)
  scene.background.copy(SPACE).lerp(skyTint, air); stars.material.opacity = 1 - air * day; stars.position.copy(camera.position); ambient.intensity = 1.1 + air * 0.5
  drawTrails(); drawRocks(now); drawAim()
  for (let i = flashes.length - 1; i >= 0; i--) { const m = flashes[i], d = m.userData; d.t += dt * Math.max(0.3, Math.min(speed, 2)); m.scale.setScalar(d.size * (0.6 + d.t * 3)); m.material.opacity = 0.8 * Math.max(0, 1 - d.t / 0.8); if (d.t > 0.8) { m.removeFromParent(); m.material.dispose(); flashes.splice(i, 1) } }

  renderer.setRenderTarget(target); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.render(postScene, camera)
  if ((game.frames++ & 7) === 0) { showInfo(); $('space').hidden = !down(); $('reset').hidden = down() && W < 720; $('legal').hidden = down(); const t = hint(); if ($('hint').textContent !== t) $('hint').textContent = t }
}
const a_white = new THREE.Color('#ffffff')
const game = globalThis.game = { world, cam, views, frame, frames: 0, focusOn, land, get surface() { return surface }, get sharp() { return sharp }, actorOnScreen(a) { a1.copy(a.p).applyMatrix4(surface.planet.group.matrix).project(camera); return [(a1.x + 1) / 2 * W, (1 - a1.y) / 2 * H] } } // for tests and the curious
pickType('terra'); reset(store?.getItem(SAVE))
renderer.setAnimationLoop(frame)
game.stop = () => renderer.setAnimationLoop(null)
