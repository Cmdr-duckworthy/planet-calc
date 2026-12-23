// N-body gravity, collisions and tidal breakup. No rendering in here, so it can be tested in Node.
// Units are made up: G = 1, distances are about a planet radius, time is in seconds.

export const TYPES = {
  terra: { label: 'Living', density: 0.94, color: '#7fb069', solid: true },
  desert: { label: 'Desert', density: 0.8, color: '#e0a458', solid: true },
  ice: { label: 'Ice', density: 0.6, color: '#bfe3e0', solid: true },
  lava: { label: 'Lava', density: 1.1, color: '#6b4a4f', solid: true },
  gas: { label: 'Gas giant', density: 0.34, color: '#e8b796', solid: false },
  star: { label: 'Star', density: 1.46, color: '#ffd166', solid: false },
  hole: { label: 'Black hole', density: 320, color: '#000000', solid: false },
}
export const DT = 1 / 60
const MAX_BODIES = 60, LOST = 3000, DEBRIS_LIFE = 90

const NAMES = ['Aru', 'Belo', 'Cinder', 'Dova', 'Esk', 'Fenn', 'Gully', 'Hob', 'Iva', 'Juno', 'Kest', 'Lumo', 'Mirth', 'Nib', 'Oriel', 'Pock', 'Quill', 'Rusk', 'Sable', 'Tarn', 'Umber', 'Vesper', 'Wick', 'Yarrow', 'Zeph']
let nextId = 1

export const radiusFor = (mass, density) => Math.cbrt(mass / density)
const rand = (a, b) => a + Math.random() * (b - a)
function randomDir() {
  const y = rand(-1, 1), a = rand(0, Math.PI * 2), r = Math.sqrt(1 - y * y)
  return { x: r * Math.cos(a), y, z: r * Math.sin(a) }
}

export function makeBody(o) {
  const type = o.type ?? 'terra', id = nextId++
  const radius = o.radius ?? radiusFor(o.mass, TYPES[type].density)
  const mass = o.mass ?? TYPES[type].density * radius ** 3
  return {
    id, type, mass, radius, density: mass / radius ** 3, peak: mass,
    x: o.x ?? 0, y: o.y ?? 0, z: o.z ?? 0, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0, ax: 0, ay: 0, az: 0,
    color: o.color ?? TYPES[type].color, name: o.name ?? NAMES[(id - 1) % NAMES.length] + (id > NAMES.length ? ' ' + Math.ceil(id / NAMES.length) : ''),
    seed: o.seed ?? (Math.random() * 1e9) | 0,
    heat: o.heat ?? 0, age: 0, clan: o.clan ?? 0, tide: 0, tx: 0, ty: 0, tz: 1, shed: 0,
    temp: o.temp, life: o.life ?? 0.6, scars: o.scars ?? [], mine: !!o.mine, rock: !!o.rock,
  }
}

export const makeWorld = (maxDebris = 500) => ({ bodies: [], debris: [], maxDebris, events: [], time: 0 })

function accelerate(bodies) {
  for (const b of bodies) b.ax = b.ay = b.az = 0
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i]
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
      const d2 = dx * dx + dy * dy + dz * dz + 1e-4, k = 1 / (d2 * Math.sqrt(d2))
      a.ax += dx * k * b.mass; a.ay += dy * k * b.mass; a.az += dz * k * b.mass
      b.ax -= dx * k * a.mass; b.ay -= dy * k * a.mass; b.az -= dz * k * a.mass
    }
  }
}

function kick(bodies, h) { for (const b of bodies) { b.vx += b.ax * h; b.vy += b.ay * h; b.vz += b.az * h } }
function drift(bodies, h) { for (const b of bodies) { b.x += b.vx * h; b.y += b.vy * h; b.z += b.vz * h } }

// Leapfrog, which keeps orbits from slowly gaining or losing energy
function leapfrog(bodies, h) {
  kick(bodies, h / 2); drift(bodies, h); accelerate(bodies); kick(bodies, h / 2)
}

function setMass(b, mass) { b.mass = mass; b.radius = radiusFor(mass, b.density) }

// Debris feels gravity but does not pull. Its mass comes back when it lands on something.
function addDebris(w, src, mass, n, place) {
  n = Math.min(n, w.maxDebris - w.debris.length)
  if (n <= 0) { // full: load the mass onto pieces already flying
    if (w.debris.length) w.debris[(Math.random() * w.debris.length) | 0].mass += mass
    return
  }
  for (let i = 0; i < n; i++) {
    const p = place(i)
    w.debris.push({ ...p, mass: mass / n, color: src.color, heat: p.heat ?? 1, age: 0, src: src.id, size: rand(0.5, 1.4) * Math.min(0.5, 0.09 * src.radius + 0.06) })
  }
}

function merge(w, big, small, v) {
  const m = big.mass + small.mass, a = small.mass / m, escape = Math.sqrt(2 * m / (big.radius + small.radius))
  const ejecta = big.type === 'star' || big.type === 'hole' ? 0 : small.mass * Math.min(0.5, 0.06 + 0.12 * v / escape)
  const nx = (small.x - big.x), ny = (small.y - big.y), nz = (small.z - big.z), d = Math.hypot(nx, ny, nz) || 1
  const hit = { x: big.x + nx / d * big.radius, y: big.y + ny / d * big.radius, z: big.z + nz / d * big.radius }
  for (const k of ['x', 'y', 'z']) {
    big[k] += (small[k] - big[k]) * a
    big['v' + k] += (small['v' + k] - big['v' + k]) * a
  }
  const kept = m - ejecta, oldR = big.radius
  if (big.type !== 'hole') big.density = m / (big.radius ** 3 + small.radius ** 3)
  setMass(big, kept); big.peak = Math.max(big.peak, kept)
  big.heat = Math.min(1, big.heat + 3 * small.mass / m)
  if (ejecta) addDebris(w, small, ejecta, Math.ceil(8 + 30 * Math.min(1, small.radius / 4)), () => {
    const r = randomDir(), s = escape * rand(0.6, 1.15), ux = nx / d + r.x * 0.8, uy = ny / d + r.y * 0.8, uz = nz / d + r.z * 0.8, l = Math.hypot(ux, uy, uz) || 1
    return { x: hit.x + ux / l * oldR * 0.15, y: hit.y + uy / l * oldR * 0.15, z: hit.z + uz / l * oldR * 0.15, vx: big.vx + ux / l * s, vy: big.vy + uy / l * s, vz: big.vz + uz / l * s }
  })
  remove(w, small)
  w.events.push({ kind: 'merge', big, small, ...hit, size: small.radius })
}

function shatter(w, b, speed) {
  remove(w, b)
  const chunks = b.radius > 1.2 && !b.clan && w.bodies.length < MAX_BODIES - 4 ? 3 : 0, spin = Math.random() * 6.3, made = []
  for (let i = 0; i < chunks; i++) {
    const a = spin + i * Math.PI * 2 / chunks, ux = Math.cos(a), uz = Math.sin(a), s = speed * rand(0.35, 0.6)
    made.push(makeBody({
      type: 'lava', color: b.color, density: b.density, mass: b.mass * 0.1, radius: radiusFor(b.mass * 0.1, b.density), clan: b.id, heat: 1,
      name: b.name + ' ' + 'ABC'[i], x: b.x + ux * b.radius * 0.7, y: b.y, z: b.z + uz * b.radius * 0.7, vx: b.vx + ux * s, vy: b.vy + rand(-0.2, 0.2) * s, vz: b.vz + uz * s,
    }))
  }
  // keep the momentum of the planet that broke
  for (const k of ['vx', 'vy', 'vz']) { const off = made.reduce((t, c) => t + c[k] - b[k], 0) / (chunks || 1); for (const c of made) c[k] -= off }
  w.bodies.push(...made)
  addDebris(w, b, b.mass * (1 - 0.1 * chunks), Math.ceil(30 + b.radius * 12), () => {
    const u = randomDir(), r = b.radius * Math.cbrt(Math.random()), s = speed * rand(0.3, 1.1)
    return { x: b.x + u.x * r, y: b.y + u.y * r, z: b.z + u.z * r, vx: b.vx + u.x * s, vy: b.vy + u.y * s, vz: b.vz + u.z * s }
  })
}

function remove(w, b) { b.dead = true; const i = w.bodies.indexOf(b); if (i >= 0) w.bodies.splice(i, 1) }

function collide(w) {
  for (let i = 0; i < w.bodies.length; i++) for (let j = i + 1; j < w.bodies.length; j++) {
    const a = w.bodies[i], b = w.bodies[j], reach = a.radius + b.radius
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z
    if (dx * dx + dy * dy + dz * dz > reach * reach) continue
    if (a.clan && a.clan === b.clan && a.age < 2) continue // pieces of one planet need a moment to get clear
    const [big, small] = (a.type === 'hole') !== (b.type === 'hole') ? (a.type === 'hole' ? [a, b] : [b, a]) : a.mass >= b.mass ? [a, b] : [b, a] // nothing swallows a black hole
    const v = Math.hypot(a.vx - b.vx, a.vy - b.vy, a.vz - b.vz), escape = Math.sqrt(2 * (a.mass + b.mass) / reach)
    if (big.type === 'star' || big.type === 'hole' || v < 1.25 * escape || small.mass < 0.12 * big.mass) merge(w, big, small, v)
    else {
      w.events.push({ kind: 'shatter', big, small, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, size: big.radius })
      // both leave with the shared velocity plus a share of the impact
      const m = a.mass + b.mass, keep = 0.4
      for (const k of ['vx', 'vy', 'vz']) { const c = (a[k] * a.mass + b[k] * b.mass) / m; a[k] = c + (a[k] - c) * keep; b[k] = c + (b[k] - c) * keep }
      shatter(w, big, v * 0.5); shatter(w, small, v * 0.7)
    }
    i = -1; break // the list changed, start over
  }
}

// How close a body may come before the difference in pull across it beats its own gravity
export const rocheLimit = (big, small) => 1.9 * small.radius * Math.cbrt(big.mass / small.mass)

function tides(w, h) {
  for (const s of [...w.bodies]) {
    if (s.dead || s.rock || s.type === 'hole') continue
    let worst = 0, by = null
    for (const b of w.bodies) {
      if (b === s || b.type !== 'hole' && b.mass < 1.5 * s.mass) continue
      const t = rocheLimit(b, s) / Math.hypot(b.x - s.x, b.y - s.y, b.z - s.z)
      if (t > worst) { worst = t; by = b }
    }
    s.tide += (worst ** 3 - s.tide) * Math.min(1, h * 4)
    if (!by) continue
    const d = Math.hypot(by.x - s.x, by.y - s.y, by.z - s.z)
    s.tx = (by.x - s.x) / d; s.ty = (by.y - s.y) / d; s.tz = (by.z - s.z) / d
    if (worst < 1 || s.type === 'star' && by.type !== 'hole' || (s.clan && s.age < 2)) { s.torn = false; continue }
    if (!s.torn) { s.torn = true; w.events.push({ kind: 'tide', big: by, small: s, x: s.x, y: s.y, z: s.z, size: s.radius }) }
    s.heat = Math.min(0.7, s.heat + h * 0.5)
    s.shed += s.mass * Math.min(0.9, 0.3 * worst ** 3) * h
    const gone = s.mass - s.shed < 0.3 * s.peak
    if (gone) { shatter(w, s, Math.sqrt(2 * s.mass / s.radius) * 0.5); w.events.push({ kind: 'torn', big: by, small: s, x: s.x, y: s.y, z: s.z, size: s.radius }); continue }
    if (s.shed < s.peak / 70) continue
    let side = 1 // material leaves from the near and the far side
    const v = Math.sqrt(2 * s.mass / s.radius) * 0.55
    addDebris(w, s, s.shed, 4, () => {
      side = -side; const r = randomDir(), q = s.radius * 1.05 * side
      return { x: s.x + s.tx * q + r.x * s.radius * 0.3, y: s.y + s.ty * q + r.y * s.radius * 0.3, z: s.z + s.tz * q + r.z * s.radius * 0.3, vx: s.vx + s.tx * v * side + r.x * v * 0.25, vy: s.vy + s.ty * v * side + r.y * v * 0.25, vz: s.vz + s.tz * v * side + r.z * v * 0.25, heat: 0.6 }
    })
    setMass(s, s.mass - s.shed); s.shed = 0
  }
}

function moveDebris(w, h) {
  const out = []
  for (const p of w.debris) {
    p.age += h; p.heat = Math.max(0, p.heat - h * 0.35)
    let ax = 0, ay = 0, az = 0, landed = null
    for (const b of w.bodies) {
      const dx = b.x - p.x, dy = b.y - p.y, dz = b.z - p.z, d2 = dx * dx + dy * dy + dz * dz + 1e-4
      if (d2 < b.radius * b.radius && (b.id !== p.src || p.age > 1.5)) { landed = b; break }
      const k = b.mass / (d2 * Math.sqrt(d2)); ax += dx * k; ay += dy * k; az += dz * k
    }
    if (landed) {
      const m = landed.mass + p.mass, a = p.mass / m
      landed.vx += (p.vx - landed.vx) * a; landed.vy += (p.vy - landed.vy) * a; landed.vz += (p.vz - landed.vz) * a
      setMass(landed, m); landed.heat = Math.min(1, landed.heat + a * 2)
      continue
    }
    p.vx += ax * h; p.vy += ay * h; p.vz += az * h
    p.x += p.vx * h; p.y += p.vy * h; p.z += p.vz * h
    if (p.age < DEBRIS_LIFE) out.push(p)
  }
  w.debris = out
}

// How hard the stars shine on a body. 1 is what the starter system's living planet gets.
export const sunshine = (w, b) => w.bodies.reduce((t, s) => s.type === 'star' && s !== b ? t + s.mass / 12000 * (265 / Math.max(s.radius, Math.hypot(s.x - b.x, s.y - b.y, s.z - b.z))) ** 2 : t, 0)
const COMFORT = { terra: 1, desert: 2.7, ice: 0.4, lava: 8 } // what the people of each kind of world are used to
// Below -1 a world is too cold for its people and above 1 too hot
export const comfort = b => TYPES[b.type].solid ? Math.log(Math.max(1e-4, b.temp ?? 1) / COMFORT[b.type]) / Math.log(3) : 0
function climate(w, h) {
  for (const b of w.bodies) {
    if (!TYPES[b.type].solid) continue
    const now = sunshine(w, b); b.temp = b.temp === undefined ? now : Math.exp(Math.log(b.temp + 1e-3) + Math.log((now + 1e-3) / (b.temp + 1e-3)) * Math.min(1, h / 8)) - 1e-3
    const was = b.life; b.life = Math.min(1, Math.max(0, b.life + (Math.abs(comfort(b)) < 1 ? 0.012 : -0.05) * h))
    if (was > 0 && b.life === 0) { b.died = true; w.events.push({ kind: 'died', small: b }) }
    if (b.died && b.life > 0.4) { b.died = false; w.events.push({ kind: 'revived', small: b }) }
  }
}

// The laser got through
export function cut(w, b) { w.events.push({ kind: 'cut', small: b, x: b.x, y: b.y, z: b.z, size: b.radius }); shatter(w, b, Math.sqrt(2 * b.mass / b.radius) * 0.8) }

export function step(w, h = DT) {
  if (w.count !== w.bodies.length) { accelerate(w.bodies); w.count = w.bodies.length }
  leapfrog(w.bodies, h)
  for (const b of [...w.bodies]) {
    b.age += h; b.heat = Math.max(0, b.heat - h * 0.05)
    if (Math.hypot(b.x, b.y, b.z) > LOST) { remove(w, b); w.events.push({ kind: 'lost', small: b }) }
  }
  collide(w); tides(w, h); moveDebris(w, h); climate(w, h)
  w.count = -1 // masses may have changed, so work out the pull again next step
  w.time += h
}

// Saving. Debris is left out: it lasts a minute and a half at most.
const KEPT = ['mass', 'radius', 'density', 'peak', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'seed', 'heat', 'age', 'clan', 'r0', 'temp', 'life']
const NEW = ['r0', 'temp', 'life'] // older saves may lack these
export const save = w => JSON.stringify({ v: 1, bodies: w.bodies.map(b => Object.fromEntries(['type', 'name', 'color', 'mine', 'scars', ...KEPT].map(k => [k, b[k]]))) })
// Puts a saved system into the world. Returns false, and changes nothing, if the text is not one.
export function load(w, text) {
  let list; try { const o = JSON.parse(text); list = o?.v === 1 && o.bodies } catch { return false }
  const good = b => b && Object.hasOwn(TYPES, b.type) && typeof b.name === 'string' && /^#[0-9a-f]{6}$/i.test(b.color) && KEPT.every(k => Number.isFinite(b[k]) || NEW.includes(k) && b[k] === undefined) && (b.scars === undefined || Array.isArray(b.scars) && b.scars.length <= 60 && b.scars.every(s => Array.isArray(s) && s.length === 4 && s.every(Number.isFinite))) && b.name.length <= 40 && b.mass > 0 && b.radius > 0 && b.density > 0 && !(b.r0 <= 0)
  if (!Array.isArray(list) || list.length > MAX_BODIES || !list.every(good)) return false
  w.bodies = list.map(b => Object.assign(makeBody(b), Object.fromEntries(KEPT.filter(k => b[k] !== undefined).map(k => [k, b[k]])))); w.debris = []; w.events.length = 0
  return true
}

// The body whose pull matters most at a point
export function dominant(w, p) {
  let best = null, most = 0
  for (const b of w.bodies) { const f = b.mass / Math.max(1, Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z)) ** 2.5; if (f > most) { most = f; best = b } }
  return best
}

export function circularVelocity(w, p, mass = 0) {
  const b = dominant(w, p); if (!b) return { vx: 0, vy: 0, vz: 0 }
  const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz) || 1, v = Math.sqrt((b.mass + mass) / d)
  return { vx: b.vx - dz / d * v, vy: b.vy, vz: b.vz + dx / d * v }
}

// Where a new body would go, up to its first hit
export function predict(w, body, steps = 240, h = 0.1) {
  const all = w.bodies.map(b => ({ ...b })), me = { ...body }, path = []
  all.push(me); accelerate(all)
  for (let i = 0; i < steps; i++) {
    leapfrog(all, h); path.push(me.x, me.y, me.z)
    if (all.some(b => b !== me && Math.hypot(b.x - me.x, b.y - me.y, b.z - me.z) < b.radius + me.radius)) break
  }
  return path
}

export function starterSystem(w) {
  w.bodies = []; w.debris = []; w.time = 0
  const sun = makeBody({ type: 'star', name: 'Ember', radius: 20, mass: 12000 }); w.bodies.push(sun)
  const add = (o, dist, angle, around = sun) => { // moons circle backwards, which holds up better against the star's pull
    const b = makeBody(o); b.x = around.x + Math.cos(angle) * dist; b.z = around.z + Math.sin(angle) * dist
    const v = Math.sqrt((around.mass + b.mass) / dist) * (around === sun ? 1 : -1); b.vx = around.vx - Math.sin(angle) * v; b.vz = around.vz + Math.cos(angle) * v
    w.bodies.push(b); return b
  }
  const a = Math.random() * 6.28
  add({ type: 'lava', radius: 2.4 }, 90, a)
  add({ type: 'desert', radius: 3 }, 160, a + 2.2)
  const home = add({ type: 'terra', radius: 3.6 }, 265, a + 4)
  add({ type: 'ice', radius: 1.2, mass: 2.4, color: '#d9d4c7' }, 8.8, 1, home)
  const giant = add({ type: 'gas', radius: 7.5 }, 520, a + 5.4)
  add({ type: 'ice', radius: 1.6 }, 18, 2, giant)
  add({ type: 'ice', radius: 1.3, color: '#d98e73' }, 27, 4.5, giant)
  // stop the whole system from drifting
  const m = w.bodies.reduce((t, b) => t + b.mass, 0)
  for (const k of ['vx', 'vy', 'vz']) { const c = w.bodies.reduce((t, b) => t + b[k] * b.mass, 0) / m; for (const b of w.bodies) b[k] -= c }
  return home
}
