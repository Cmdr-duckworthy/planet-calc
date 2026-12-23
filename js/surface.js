// Cities: buildings, people, cars and planes. Built when you come close, thrown away when you leave.
// A city works in its own flat x, z coordinates, which `spot` wraps onto the round planet.
import * as THREE from '../vendor/three.module.min.js'
import { rng, toon, mix } from './planet.js'
import { sfx } from './sound.js'
import { goals } from './goals.js'

const PITCH = 0.25, SLAB = 0.088, WALK = 0.078, LANE = 0.017 // block spacing, half a block, footpath, how far a car keeps to its side
const GRAVITY = 0.7, TAU = Math.PI * 2
const COLORS = {
  people: ['#ee6352', '#f7c548', '#2fa6a0', '#f6efe0', '#3d5a80', '#e58fb0', '#8ac926'],
  cars: ['#f6efe0', '#ee6352', '#2fa6a0', '#f7c548', '#4a6fa5', '#33475b'],
  planes: ['#ee6352', '#2fa6a0', '#f7c548'],
  buildings: ['#f3e3c3', '#e9b89a', '#a9cfc4', '#d6d9c8', '#8fb3bd', '#f0cf8a'],
  roofs: ['#d9594c', '#33707a', '#a8553f'],
}
// how tall each thing is, how high its middle hangs when held, and its speed on the ground
const KIND = { people: { size: 0.026, speed: 0.022 }, cars: { size: 0.03, speed: 0.13 }, planes: { size: 0.06, speed: 0.32 } }

// Joins boxes [width, height, depth, x, y, z, colour] into one flat-coloured shape
function boxes(list, unit) {
  const pos = [], nor = [], col = [], c = new THREE.Color()
  for (const [w, h, d, x, y, z, color] of list) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(x, y, z); g.scale(unit, unit, unit); c.set(color)
    pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array)
    for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b)
  }
  const g = new THREE.BufferGeometry()
  for (const [k, v] of [['position', pos], ['normal', nor], ['color', col]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, 3))
  return g
}
const W = '#ffffff', INK = '#22313f', GLASS = '#9fe0e0', SKIN = '#c98d63'
// Each thing is two shapes, one that takes its own colour and one that does not. All face +z with the feet at y = 0.
const SHAPES = {
  people: [
    boxes([[7, 8, 4, 0, 11, 0, W], [2, 7, 3, -4.6, 11, 0, W], [2, 7, 3, 4.6, 11, 0, W]], 0.0012),
    boxes([[2.6, 7, 3, -1.9, 3.5, 0, INK], [2.6, 7, 3, 1.9, 3.5, 0, INK], [5, 5, 5, 0, 17.6, 0, SKIN], [5.6, 2, 5.6, 0, 20.6, -0.4, INK]], 0.0012),
  ],
  cars: [
    boxes([[11, 4.5, 24, 0, 4.6, 0, W], [9.6, 1.2, 10, 0, 11.2, -1.5, W]], 0.0023),
    boxes([[9.4, 4, 12, 0, 8.7, -1.5, INK], [12, 4, 4, 0, 2, 7, INK], [12, 4, 4, 0, 2, -7, INK], [9, 1.6, 0.6, 0, 5.4, 12.1, '#fff2b8'], [9, 1.4, 0.6, 0, 5.4, -12.1, '#ee6352']], 0.0023),
  ],
  planes: [
    boxes([[44, 1.4, 8, 0, 5, 2, W], [16, 1.2, 5, 0, 7.4, -17, W], [1.4, 9, 6, 0, 11, -17, W]], 0.0036),
    boxes([[6, 6, 38, 0, 6, 0, '#f6efe0'], [4, 4, 5, 0, 5.6, 21, '#f6efe0'], [5, 2.4, 4, 0, 8.4, 14, INK], [3.4, 3.4, 8, -11, 3.2, 4, INK], [3.4, 3.4, 8, 11, 3.2, 4, INK]], 0.0036),
  ],
}
const TREE = boxes([[2, 6, 2, 0, 3, 0, '#7a5a48'], [9, 6, 9, 0, 9, 0, W], [6, 5, 6, 0, 14, 0, W]], 0.0028)
const BLOCK = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
{ const uv = BLOCK.attributes.uv, n = BLOCK.attributes.normal; for (let i = 0; i < uv.count; i++) if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, 0.01, 0.01) } // roofs have no windows
const ROOF = new THREE.ConeGeometry(0.76, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0).toNonIndexed(); ROOF.computeVertexNormals()
const [windows, lights] = [0, 1].map(lit => {
  const w = 16, h = 32, d = new Uint8Array(w * h * 4), r = rng(7)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const pane = x % 4 > 1 && y % 4 > 1 && x > 1 && y > 1, on = pane && hashPane(x >> 2, y >> 2)
    d.set(lit ? (on ? [255, 205, 120, 255] : [0, 0, 0, 255]) : pane ? [70, 104, 118, 255] : [255, 255, 255, 255], (y * w + x) * 4)
  }
  function hashPane(a, b) { return Math.sin(a * 127.1 + b * 311.7) > 0.25 }
  const t = new THREE.DataTexture(d, w, h); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t
})
const plain = toon(), slabMat = toon({ vertexColors: false }), wallMat = toon({ vertexColors: false, map: windows, emissiveMap: lights, emissive: '#ffffff', emissiveIntensity: 0.45 })
const roadMat = toon({ vertexColors: false, color: '#51616b', polygonOffset: true, polygonOffsetFactor: -1 })

const burnMat = new THREE.MeshBasicMaterial({ color: '#2a2424', polygonOffset: true, polygonOffsetFactor: -2 }), puffMat = new THREE.MeshBasicMaterial()
const up = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3(), v1 = new THREE.Vector3(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), q1 = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1), NONE = new THREE.Vector3(), tint = new THREE.Color()

class City {
  constructor(planet, info, few) {
    this.planet = planet; this.info = info; this.R = planet.ground.R
    this.origin = info.c.clone().multiplyScalar(this.R + info.h)
    this.group = new THREE.Group(); this.group.position.copy(this.origin); planet.group.add(this.group)
    const random = rng(info.seed), pick = a => a[random() * a.length | 0], n = this.n = Math.floor((info.size - SLAB) / PITCH), shade = new THREE.Color(planet.body.type === 'terra' ? '#5f9e6e' : planet.body.color).offsetHSL(0.03, 0, -0.08)
    this.blocks = []; this.walls = []; const trees = [], slabs = []
    for (let i = -n; i <= n; i++) for (let k = -n; k <= n; k++) {
      const x = i * PITCH, z = k * PITCH, far = Math.hypot(x, z) / info.size
      if (far > 0.94) continue
      this.blocks.push([x, z]); const park = random() < 0.13; slabs.push([x, z, park])
      if (park) { for (let t = 0; t < 6; t++) trees.push([x + (random() - 0.5) * 0.12, z + (random() - 0.5) * 0.12]); continue }
      const small = far > 0.55 || random() < 0.2, cells = small ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : random() < 0.5 ? [[0, 0]] : random() < 0.5 ? [[-1, 0], [1, 0]] : [[0, -1], [0, 1]]
      for (const [a, b] of cells) {
        const w = a || small ? 0.05 : 0.115, d = b || small ? 0.05 : 0.115, tall = small ? 0.045 + random() * 0.06 : 0.12 + random() ** 2 * 0.5 * (1.15 - far)
        this.walls.push({ x: x + a * 0.032, z: z + b * 0.032, w, d, h: tall, now: 1, rank: far * 0.8 + random() * 0.2, small, wall: pick(COLORS.buildings), roof: small ? pick(COLORS.roofs) : '#8a9a9a' })
      }
    }
    for (let t = 0; t < 70; t++) { const a = random() * TAU, r = info.size * (1.06 + random() * 0.5); trees.push([Math.cos(a) * r, Math.sin(a) * r]) }

    // the road surface, bent to the planet
    const disc = new THREE.RingGeometry(0.001, info.size * 1.02, 40, 14), p = disc.attributes.position
    for (let i = 0; i < p.count; i++) { this.spot(p.getX(i), -p.getY(i), 0.0008, v1); p.setXYZ(i, v1.x, v1.y, v1.z) }
    disc.computeVertexNormals(); this.group.add(this.road = new THREE.Mesh(disc, roadMat)); this.road.frustumCulled = false

    const pave = new THREE.Color('#cfd3c3'), grass = shade
    const slab = this.many(BLOCK, slabMat, slabs.length); slabs.forEach(([x, z, park], i) => { this.matrix(x, z, 0, 0, m1).scale(v1.set(SLAB * 2, 0.005, SLAB * 2)); slab.setMatrixAt(i, m1); slab.setColorAt(i, park ? grass : pave) })
    const dash = this.many(BLOCK, slabMat, (this.blocks.length) * 4), cream = tint.set('#f7e7b0').clone(); let d = 0
    for (const [x, z] of this.blocks) for (const o of [-0.05, 0.05]) for (const turn of [0, 1]) { turn ? this.matrix(x + o, z + PITCH / 2, 0, Math.PI / 2, m1) : this.matrix(x + PITCH / 2, z + o, 0, 0, m1); m1.scale(v1.set(0.004, 0.0022, 0.035)); dash.setMatrixAt(d, m1); dash.setColorAt(d++, cream) }
    const tree = this.many(TREE, plain, trees.length)
    trees.forEach(([x, z], i) => { const h = Math.hypot(x, z) > info.size ? this.groundAt(x, z) : 0; this.matrix(x, z, h, random() * 6, m1).scale(v1.setScalar(h < -info.h + 0.003 ? 0 : 0.8 + random() * 0.7)); tree.setMatrixAt(i, m1); tree.setColorAt(i, shade) })
    const houses = this.walls.filter(b => b.small), towers = this.walls.filter(b => !b.small)
    this.wallMesh = this.many(BLOCK, wallMat, this.walls.length); this.gables = this.many(ROOF, slabMat, houses.length); this.caps = this.many(BLOCK, slabMat, towers.length)
    houses.forEach((b, i) => { b.i = i; b.top = this.gables }); towers.forEach((b, i) => { b.i = i; b.top = this.caps })
    this.walls.forEach((b, i) => { b.k = i; this.wallMesh.setColorAt(i, tint.set(b.wall)); b.top.setColorAt(b.i, tint.set(b.roof)) })
    this.burns = []; for (const s of planet.body.scars) this.hit(s)
    for (const b of this.walls) { b.now = this.wanted(b); this.raise(b) }

    this.actors = []; this.crowds = {}
    const scale = info.size, count = { people: (few ? 70 : 150) * scale, cars: (few ? 26 : 48) * scale, planes: few ? 5 : 8 }
    for (const kind of Object.keys(count)) {
      const total = Math.round(count[kind]), pair = SHAPES[kind].map(g => this.many(g, plain, total)); pair[1].instanceMatrix = pair[0].instanceMatrix
      this.crowds[kind] = pair[0]; for (const m of pair) m.frustumCulled = false
      for (let i = 0; i < total; i++) {
        const a = { kind, i, city: this, mode: 'path', p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(), turn: new THREE.Vector3(), t: random() * 100, pace: 0.75 + random() * 0.5, dir: random() < 0.5 ? -1 : 1, rest: 0 }
        if (kind === 'people') a.block = pick(this.blocks)
        else if (kind === 'cars') { const line = (Math.floor(random() * 2 * n) - n + 0.5) * PITCH; a.line = line; a.along = random() < 0.5; a.half = Math.sqrt(Math.max(0.01, (info.size * 0.97) ** 2 - line * line)) }
        else { a.r = info.size * (0.7 + random() * 0.4); a.alt = 0.3 + i * 0.035 }
        pair[0].setColorAt(i, tint.set(pick(COLORS[kind]))); this.actors.push(a)
      }
    }
  }
  many(geometry, material, count) { const m = new THREE.InstancedMesh(geometry, material, Math.max(1, count)); if (!count) m.visible = false; this.group.add(m); return m }

  // Position of a point on (or above) the city, measured from the city's middle
  spot(x, z, alt, out) { const c = this.info; return this.dir(x, z, out).multiplyScalar(this.R + c.h + alt).sub(this.origin) }
  dir(x, z, out) { const c = this.info; return out.copy(c.c).multiplyScalar(this.R).addScaledVector(c.x, x).addScaledVector(c.z, z).normalize() }
  flat(p) { const c = this.info, d = p.dot(c.c) / this.R; return d > 0 ? [p.dot(c.x) / d, p.dot(c.z) / d] : [1e3, 1e3] } // the other way round
  basis(x, z, heading, out) { // standing upright, facing `heading`
    const c = this.info; this.dir(x, z, up); fwd.copy(c.x).multiplyScalar(Math.sin(heading)).addScaledVector(c.z, Math.cos(heading)); side.crossVectors(up, fwd).normalize(); fwd.crossVectors(side, up)
    return out.makeBasis(side, up, fwd)
  }
  matrix(x, z, alt, heading, out) { this.basis(x, z, heading, out); return out.setPosition(this.spot(x, z, alt, v1)) }
  groundAt(x, z) { return this.planet.ground.height(this.dir(x, z, v1)) - this.info.h }
  // The roof under a point, or 0
  roof(x, z) { for (const b of this.walls) if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) return b.h * b.now; return 0 }
  raise(b) {
    const h = b.h * b.now; this.matrix(b.x, b.z, 0.004, 0, m2)
    this.wallMesh.setMatrixAt(b.k, m1.copy(m2).scale(v1.set(b.w, Math.max(h, 1e-4), b.d))); this.matrix(b.x, b.z, 0.004 + h, 0, m2)
    b.top.setMatrixAt(b.i, m2.scale(b.small ? v1.set(b.w * 1.05, 0.03 * b.now, b.d * 1.05) : v1.set(b.w * 0.6, 0.018 * Math.min(1, b.now * 4), b.d * 0.6)))
    this.wallMesh.instanceMatrix.needsUpdate = b.top.instanceMatrix.needsUpdate = true
  }
  // How much of a building should stand: rubble when hit, nothing where too few people are left to live in it
  wanted(b) { return b.broken ? 0.1 : b.rank > this.planet.body.life ? 0 : 1 }
  // Wreck whatever a scar [x, y, z, radius] covers. Returns the buildings it brought down
  hit(s) {
    const at = v1.set(s[0], s[1], s[2]); if (at.angleTo(this.info.c) * this.R > this.info.size * 1.3 + s[3]) return []
    const [x, z] = this.flat(at.multiplyScalar(this.R)), r = s[3], down = this.walls.filter(b => !b.broken && Math.hypot(b.x - x, b.z - z) < r + 0.02)
    for (const b of down) { b.broken = true; this.wallMesh.setColorAt(b.k, tint.set('#4b4340')) }
    if (down.length) this.wallMesh.instanceColor.needsUpdate = true
    const g = new THREE.CircleGeometry(Math.min(r, this.info.size * 1.2), 18), p = g.attributes.position // a burnt patch over road and pavement
    for (let i = 0; i < p.count; i++) { const k = i ? 0.82 + 0.18 * Math.sin(i * 5.1) : 1; this.spot(x + p.getX(i) * k, z - p.getY(i) * k, 0.0066, v1); p.setXYZ(i, v1.x, v1.y, v1.z) }
    const m = new THREE.Mesh(g, burnMat); this.group.add(m); this.burns.push(m); if (this.burns.length > 50) { const old = this.burns.shift(); old.removeFromParent(); old.geometry.dispose() }
    return down
  }
  // Buildings between the camera and what it looks at sink out of the way
  duck(cam, look, dt, on) {
    const [ax, az] = this.flat(cam), [bx, bz] = this.flat(look), dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1, high = cam.length() - this.R - this.info.h
    for (const b of this.walls) {
      const t = Math.min(1, Math.max(0, ((b.x - ax) * dx + (b.z - az) * dz) / l)), d = Math.hypot(ax + dx * t - b.x, az + dz * t - b.z), full = this.wanted(b), want = on && full === 1 && d < 0.1 && b.h > high * (1 - t) - 0.02 ? 0.12 : full
      if (Math.abs(b.now - want) < 0.005) continue
      b.now += (want - b.now) * Math.min(1, dt * 7); this.raise(b)
    }
  }
  // Where someone following their route is now: x, z, height, heading
  route(a) {
    const speed = KIND[a.kind].speed * a.pace, s = a.t * speed
    if (a.kind === 'people') {
      const long = WALK * 2, w = ((s * a.dir / long) % 4 + 4) % 4, e = w | 0, f = (w - e) * long - WALK, back = a.dir < 0 ? Math.PI : 0, [x, z] = a.block
      const [ox, oz, h] = [[f, -WALK, Math.PI / 2], [WALK, f, 0], [-f, WALK, -Math.PI / 2], [-WALK, -f, Math.PI]][e]
      return [x + ox, z + oz, 0.005 + Math.abs(Math.sin(a.t * 9)) * 0.0022, h + back]
    }
    if (a.kind === 'cars') {
      const w = s % (4 * a.half), go = w < 2 * a.half ? 1 : -1, f = go > 0 ? w - a.half : 3 * a.half - w
      return a.along ? [f, a.line + go * LANE, 0.0025, go * Math.PI / 2] : [a.line - go * LANE, f, 0.0025, go > 0 ? 0 : Math.PI]
    }
    const w = s * a.dir / a.r; return [Math.cos(w) * a.r, Math.sin(w) * a.r, a.alt + Math.sin(a.t * 0.4) * 0.03, a.dir > 0 ? -w : Math.PI - w]
  }
  update(dt, now) {
    const alive = this.planet.body.life * this.walls.filter(b => !b.broken).length / (this.walls.length || 1)
    for (const a of this.actors) {
      a.gone = a.mode === 'path' && a.i >= this.crowds[a.kind].count * alive
      if (a.gone) a.t += dt
      else if (a.mode === 'path') {
        a.t += dt; const [x, z, h, turn] = this.route(a); this.basis(x, z, turn, m1)
        if (a.kind === 'planes') m1.multiply(m2.makeRotationZ(a.dir * 0.35))
        a.q.setFromRotationMatrix(m1); this.spot(x, z, h, a.p).add(this.origin)
      } else if (a.mode === 'thrown') this.fly(a, dt)
      else if (a.mode === 'home') this.goHome(a, dt)
      else if (a.mode === 'held' && a.kind !== 'cars') { a.q.multiply(q1.setFromAxisAngle(fwd.set(0, 0, 1), Math.sin(now * 14 + a.i) * dt * 3)) } // held: a little wriggle
      this.crowds[a.kind].setMatrixAt(a.i, m1.compose(v1.copy(a.p).sub(this.origin), a.q, a.gone ? NONE : ONE))
    }
    for (const m of Object.values(this.crowds)) m.instanceMatrix.needsUpdate = true
  }
  fly(a, dt) {
    const g = this.planet.ground, r = a.p.length(); up.copy(a.p).divideScalar(r)
    a.v.addScaledVector(up, -GRAVITY * dt * Math.min(1, (this.R / r) ** 2)); a.p.addScaledVector(a.v, dt)
    const spin = a.turn.length(); if (spin > 0.01) a.q.premultiply(q1.setFromAxisAngle(v1.copy(a.turn).divideScalar(spin), spin * dt))
    if (r > this.R * 4) { a.mode = 'path'; if (a.byHand) goals.reach('escape'); return } // gone into space, so a new one takes its place
    const [x, z] = this.flat(a.p), inside = Math.hypot(x, z) < this.info.size, floor = this.R + (inside ? this.info.h + 0.005 + this.roof(x, z) : g.height(up))
    if (a.p.length() > floor) return
    a.p.setLength(floor); const down = a.v.dot(up)
    if (down < -0.12) sfx.thud(Math.min(1, -down))
    a.v.addScaledVector(up, -down * 1.4).multiplyScalar(0.6); a.turn.multiplyScalar(0.55)
    if (a.v.length() < 0.09) { a.v.set(0, 0, 0); a.turn.set(0, 0, 0); a.rest += dt; if (a.rest > 0.9) { a.rest = 0; a.mode = 'home'; if (a.byHand && inside && a.kind === 'people' && this.roof(x, z) > 0.04) goals.reach('roof') } }
  }
  // Get up and walk, drive or fly back to where the route goes on
  goHome(a, dt) {
    const [tx, tz, th] = this.route(a), [x, z] = this.flat(a.p); let dx = tx - x, dz = tz - z; const d = Math.hypot(dx, dz), speed = KIND[a.kind].speed * (d > 3 ? 30 : d > 0.4 ? 9 : 3), go = Math.min(d, speed * dt)
    if (d > 500) { a.mode = 'path'; return } // the other side of the planet
    const nx = x + dx / (d || 1) * go, nz = z + dz / (d || 1) * go, alt = a.p.length() - this.R - this.info.h
    const floor = Math.hypot(nx, nz) < this.info.size ? 0.005 : this.groundAt(nx, nz), want = a.kind === 'planes' ? th : floor
    this.basis(nx, nz, Math.atan2(dx, dz), m1); a.q.slerp(q1.setFromRotationMatrix(m1), Math.min(1, dt * 8))
    this.spot(nx, nz, mix(alt, want, Math.min(1, dt * (a.kind === 'planes' ? 1 : 6))), a.p).add(this.origin)
    if (d < 0.01 && Math.abs(alt - want) < 0.03) a.mode = 'path'
  }
  dispose() { this.group.traverse(o => { if (o.isInstancedMesh) o.dispose() }); this.road.geometry.dispose(); for (const m of this.burns) m.geometry.dispose(); this.group.removeFromParent() }
}

export class Surface {
  constructor(planet, few) { this.planet = planet; this.few = few; this.cities = new Map(); this.held = this.driving = null
    this.puffs = []; this.fires = []; this.smoke = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), puffMat, 160); this.smoke.frustumCulled = false; this.smoke.setColorAt(0, tint); planet.group.add(this.smoke)
  }
  // Something hit the ground: s is a scar [x, y, z, radius]
  blast(s) {
    const at = new THREE.Vector3(s[0], s[1], s[2]), r = s[3]; at.setLength(this.planet.ground.R + this.planet.ground.height(at)); const n = at.clone().normalize()
    for (const c of this.cities.values()) {
      for (const b of c.hit(s).slice(0, 8)) if (this.fires.length < 24) this.fires.push({ p: c.spot(b.x, b.z, 0.03, new THREE.Vector3()).add(c.origin), n, t: 9 + Math.random() * 6 })
      for (const a of c.actors) {
        const d = a.p.distanceTo(at); if (d > r * 2.2 || a.gone || a.mode === 'held') continue
        if (this.driving === a) this.driving = null
        const k = 1 - d / (r * 2.2); a.mode = 'thrown'; a.byHand = false; a.rest = 0; a.v.copy(a.p).sub(at).normalize().multiplyScalar(0.15 + 0.7 * k).addScaledVector(n, 0.2 + 0.7 * k); a.turn.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(12)
      }
    }
    for (let i = 0; i < Math.min(70, 8 + r * 110); i++) this.puff(at, n, 0.012 + r * 0.09, 0.4 + r * 1.6)
  }
  puff(at, n, size, speed) {
    if (this.puffs.length >= 160) this.puffs.shift()
    const r = () => Math.random() - 0.5; this.puffs.push({ p: at.clone(), v: n.clone().multiplyScalar(speed * (0.2 + Math.random() * 0.5)).add(v1.set(r(), r(), r()).multiplyScalar(speed)), size: size * (0.5 + Math.random()), t: 0, long: 1 + Math.random() * 1.4 })
  }
  burn(dt) {
    for (const f of this.fires) { f.t -= dt; if (Math.random() < dt * 5) this.puff(f.p, f.n, 0.022, 0.09) }
    this.fires = this.fires.filter(f => f.t > 0); this.puffs = this.puffs.filter(p => (p.t += dt) < p.long)
    this.puffs.forEach((p, i) => {
      p.p.addScaledVector(p.v, dt); p.v.multiplyScalar(Math.exp(-dt * 1.6)); const k = p.t / p.long
      this.smoke.setMatrixAt(i, m1.compose(p.p, q1.identity(), v1.setScalar(p.size * (0.5 + k) * Math.min(1, (1 - k) * 3)))); this.smoke.setColorAt(i, tint.set(k < 0.15 ? '#fff0b8' : k < 0.35 ? '#ff9d4d' : k < 0.55 ? '#c2503a' : '#4d5055'))
    })
    this.smoke.count = this.puffs.length; this.smoke.visible = this.smoke.count > 0; this.smoke.instanceMatrix.needsUpdate = this.smoke.instanceColor.needsUpdate = true
  }

  // ---------- walking, driving and flying ----------
  drive(a) {
    this.driving = a; a.mode = 'driven'; a.speed = 0; a.far = 0; a.f = new THREE.Vector3(0, 0, 1).applyQuaternion(a.q)
    up.copy(a.p).normalize(); a.f.addScaledVector(up, -a.f.dot(up)).normalize(); if (a.kind === 'planes') a.speed = 0.45
  }
  stop() { if (this.driving) this.driving.mode = 'home'; this.driving = null }
  // input: turn, go and climb, each from -1 to 1. Returns 'crash' when a plane flies into a building
  steer(input, dt) {
    const a = this.driving, ground = this.planet.ground, plane = a.kind === 'planes'; if (!dt) return
    const top = a.kind === 'people' ? input.go * 0.13 : plane ? 0.5 + input.go * 0.32 : input.go * (input.go > 0 ? 0.6 : 0.25)
    a.speed += (top - a.speed) * Math.min(1, dt * (a.kind === 'people' ? 10 : 2.2))
    const rate = a.kind === 'people' ? 2.8 : plane ? 1.5 : 2.6 * Math.max(-1, Math.min(1, a.speed / 0.15)), r = a.p.length(); up.copy(a.p).divideScalar(r)
    a.f.applyAxisAngle(up, -input.turn * rate * dt)
    const p = a.p.clone().addScaledVector(a.f, a.speed * dt).normalize(); let floor = ground.R + ground.height(p), wall = null, town = false
    for (const c of this.cities.values()) {
      const [x, z] = c.flat(v1.copy(p).multiplyScalar(c.R)); if (Math.hypot(x, z) > c.info.size) continue
      town = true; floor = ground.R + c.info.h + 0.0045; wall = c.walls.find(b => !b.broken && b.rank <= this.planet.body.life && Math.abs(x - b.x) < b.w / 2 + 0.006 && Math.abs(z - b.z) < b.d / 2 + 0.006)
      const [ox, oz] = c.flat(a.p); if (wall && !plane && Math.abs(ox - wall.x) < wall.w / 2 && Math.abs(oz - wall.z) < wall.d / 2) wall = null // started inside, let it out
    }
    if (plane) {
      const high = Math.min(ground.R + 2.2, Math.max(floor + 0.07, r + input.climb * 0.35 * dt)); a.p.copy(p).multiplyScalar(high); a.far += a.speed * dt / high
      if (a.far > TAU) goals.reach('lap')
      if (wall && high - floor < wall.h) { this.driving = null; a.mode = 'thrown'; a.v.copy(a.f).multiplyScalar(-0.2).addScaledVector(up, 0.4); a.turn.set(5, 3, 8); return 'crash' }
    } else if (wall || !town && ground.height(p) <= ground.amp * 0.015) { if (Math.abs(a.speed) > 0.2) sfx.thud(0.8); a.speed *= -0.25; return }
    else { a.t += dt; a.p.copy(p).multiplyScalar(floor + (a.kind === 'people' ? Math.abs(Math.sin(a.t * 12)) * 0.003 * Math.min(1, Math.abs(a.speed) * 12) : 0)) }
    up.copy(p); a.f.addScaledVector(up, -a.f.dot(up)).normalize(); side.crossVectors(up, a.f)
    a.lean = (a.lean ?? 0) + (input.turn * (plane ? 0.6 : 0) - (a.lean ?? 0)) * Math.min(1, dt * 5)
    a.q.setFromRotationMatrix(m1.makeBasis(side, up, a.f)); if (plane) a.q.multiply(q1.setFromAxisAngle(v1.set(0, 0, 1), a.lean)).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), -input.climb * 0.25))
  }
  // cam and look are in the planet's own turning coordinates
  update(cam, look, dt, realDt, now, down) {
    for (const c of this.planet.ground.cities) {
      const d = cam.distanceTo(v1.copy(c.c).multiplyScalar(this.planet.r0)), has = this.cities.get(c), reach = 2.6 + c.size
      if (!has && d < reach) this.cities.set(c, new City(this.planet, c, this.few))
      else if (has && d > reach * 1.35 && this.held?.city !== has && this.driving?.city !== has) { has.dispose(); this.cities.delete(c) }
    }
    for (const c of this.cities.values()) { c.update(dt, now); c.duck(cam, look, realDt, down) }
    this.burn(dt)
  }
  *actors() { for (const c of this.cities.values()) for (const a of c.actors) if (!a.gone) yield a }
  get count() { let n = 0; for (const c of this.cities.values()) n += c.actors.length; return n }
  grab(a) { this.held = a; a.mode = 'held'; a.v.set(0, 0, 0); a.rest = 0 }
  drop(velocity) {
    const a = this.held; this.held = null; if (!a) return
    a.mode = 'thrown'; a.byHand = true; a.v.copy(velocity); const s = a.v.length(); if (s > 2.4) a.v.multiplyScalar(2.4 / s)
    a.turn.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(Math.min(14, a.v.length() * 14))
  }
  dispose() { for (const c of this.cities.values()) c.dispose(); this.cities.clear(); this.held = this.driving = null; this.smoke.removeFromParent(); this.smoke.dispose() }
}
export const sizeOf = a => KIND[a.kind].size
