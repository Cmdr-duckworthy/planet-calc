// Shapes and colours of planets seen from space, and the ground height that the surface code shares.
import * as THREE from '../vendor/three.module.min.js'
import { TYPES, comfort } from './physics.js'

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
export const mix = (a, b, t) => a + (b - a) * t
export { smooth }

// Seeded random numbers (mulberry32)
export function rng(seed) {
  let a = seed | 0
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}

function hash(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ s
  h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296
}
function noise(x, y, z, s) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = t => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k)
  const row = (b, c) => mix(hash(i, b, c, s), hash(i + 1, b, c, s), u)
  return mix(mix(row(j, k), row(j + 1, k), v), mix(row(j, k + 1), row(j + 1, k + 1), v), w)
}
function fbm(d, scale, s) { let sum = 0, a = 0.5; for (let o = 0; o < 4; o++) { sum += a * noise(d.x * scale + 50, d.y * scale + 50, d.z * scale + 50, s + o); a /= 2; scale *= 2.1 } return sum / 0.9375 }

// Three light steps instead of a smooth falloff
// Paints burnt patches. A scar is [x, y, z, radius], the first three a direction
export function scorch(g, scars, R) {
  if (!scars.length) return
  const p = g.attributes.position, c = g.attributes.color, mid = new THREE.Vector3(), q = new THREE.Vector3(), cos = scars.map(s => Math.cos(Math.min(3, s[3] / R)))
  for (let i = 0; i < p.count; i += 3) {
    mid.set(0, 0, 0); for (let k = 0; k < 3; k++) mid.add(q.fromBufferAttribute(p, i + k)); mid.normalize()
    if (scars.some((s, j) => mid.x * s[0] + mid.y * s[1] + mid.z * s[2] > cos[j])) for (let k = 0; k < 3; k++) c.setXYZ(i + k, 0.065 + mid.x * 0.01, 0.05, 0.05)
  }
  c.needsUpdate = true
}

const steps = new THREE.DataTexture(new Uint8Array([70, 150, 215, 255]), 4, 1, THREE.RedFormat); steps.needsUpdate = true
export const toon = o => new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: steps, ...o })

const SEA = { terra: '#2b7f93', desert: '#c98a4b', ice: '#7fb7cc', lava: '#ff7a3d' }
const LEVEL = { terra: 0.5, desert: 0.3, ice: 0.42, lava: 0.42 } // how much of the noise lies under the sea
export const CITY = 1.05 // radius of a city, in world units

// The lasting facts about one planet's ground. Everything follows from the seed.
export class Ground {
  constructor(body) {
    const { type, seed } = body, random = rng(seed), R = this.R = body.r0 ??= body.radius // the size it was made at, so its cities stay put when it grows, shrinks or is saved
    this.type = type; this.seed = seed & 0xffff; this.solid = TYPES[type].solid; this.cities = []
    this.amp = Math.min(0.09 * R, 0.4)
    if (!this.solid) return
    const want = R < 0.9 ? 0 : R < 1.8 ? 1 : Math.min(9, Math.round(1 + R * 0.9))
    for (let i = 0; i < 400 && this.cities.length < want; i++) {
      const y = random() * 1.6 - 0.8, a = random() * Math.PI * 2, r = Math.sqrt(1 - y * y), c = new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a))
      const size = Math.min(CITY, R * 0.42), h = this.raw(c)
      if (h <= this.amp * 0.04 && i < 300 || h > this.amp * 0.6 || this.cities.some(o => o.c.angleTo(c) * R < size * 2.6)) continue
      const x = new THREE.Vector3(0, 1, 0).cross(c).normalize()
      this.cities.push({ c, x, z: x.clone().cross(c), size, h: Math.max(h, this.amp * 0.08), seed: (random() * 1e9) | 0 })
    }
  }
  raw(d) { return Math.max(0, fbm(d, 2.3, this.seed) - LEVEL[this.type] + 0.04) * 2.2 * this.amp }
  // Height above the planet's radius in direction d (a unit vector). City ground is flat.
  height(d) {
    if (!this.solid) return 0
    let h = this.raw(d)
    for (const c of this.cities) { const a = d.dot(c.c); if (a > 0.5) { const away = Math.acos(Math.min(1, a)) * this.R / c.size; if (away < 1.7) h = mix(c.h, h, smooth(1.12, 1.7, away)) } }
    return h
  }
}

export function planetGeometry(body, ground, detail) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, color = new Float32Array(p.count * 3)
  const base = new THREE.Color(body.color), sea = new THREE.Color(SEA[body.type]), c = new THREE.Color(), hsl = {}, v = [0, 1, 2].map(() => new THREE.Vector3()), mid = new THREE.Vector3()
  const pave = new THREE.Color('#8f9a94').lerp(base, 0.35), white = new THREE.Color('#fbf3df')
  for (let i = 0; i < p.count; i += 3) {
    let h = 0
    mid.set(0, 0, 0)
    v.forEach((q, k) => { q.fromBufferAttribute(p, i + k).normalize(); mid.add(q); const e = ground.height(q); h = Math.max(h, e); q.multiplyScalar(ground.R + e); p.setXYZ(i + k, q.x, q.y, q.z) })
    mid.normalize()
    const n = noise(mid.x * 9 + 9, mid.y * 9 + 9, mid.z * 9 + 9, ground.seed), high = h / ground.amp
    if (body.type === 'hole') c.set('#000000')
    else if (body.type === 'gas') { const band = Math.sin(mid.y * 11 + fbm(mid, 2.5, ground.seed) * 3.4); c.copy(base).getHSL(hsl); c.setHSL(hsl.h + band * 0.025, hsl.s, Math.min(0.92, hsl.l + (band > 0.45 ? 0.1 : band > -0.3 ? 0 : -0.13))) }
    else if (body.type === 'star') c.copy(base).lerp(fbm(mid, 5, ground.seed) > 0.5 ? white : new THREE.Color('#ff8a3d'), 0.3)
    else if (ground.cities.some(o => mid.angleTo(o.c) * ground.R < o.size * 1.02)) c.copy(pave)
    else if (h <= ground.amp * 0.015) { c.copy(sea); c.offsetHSL(0, 0, (n - 0.5) * 0.05) }
    else {
      c.copy(base).getHSL(hsl)
      if (body.type === 'terra' && high < 0.09) c.set('#efd9a0')
      else if (high > 0.68 && body.type !== 'lava') c.copy(white)
      else c.setHSL(hsl.h + (n - 0.5) * 0.05 - high * 0.03, hsl.s * (1 - high * 0.35), Math.max(0.08, hsl.l + (n - 0.5) * 0.09 - (high > 0.3 ? 0.08 : 0)))
    }
    for (let k = 0; k < 3; k++) c.toArray(color, (i + k) * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3)); g.deleteAttribute('uv'); g.computeVertexNormals(); scorch(g, body.scars, ground.R)
  return g
}

const glowMap = (() => {
  const s = 64, d = new Uint8Array(s * s * 4)
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const r = Math.hypot(x - 31.5, y - 31.5) / 32; d.set([255, 255, 255, 255 * Math.max(0, 1 - r) ** 2.2], (y * s + x) * 4) }
  const t = new THREE.DataTexture(d, s, s); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t
})()
const AIR = { terra: '#8fd3c8', desert: '#f2b97f', ice: '#cfe9ee', lava: '#d9684f', gas: '#f3d3b0' }
export const airColor = b => AIR[b.type]
const airMaterial = color => new THREE.ShaderMaterial({ // a thin rim of air, brightest where the sun is
  uniforms: { color: { value: new THREE.Color(color) }, fade: { value: 1 }, sun: { value: new THREE.Vector3() } }, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
  vertexShader: '#include <common>\nvarying vec3 n,w;varying vec4 c;void main(){n=normalize(mat3(modelMatrix)*normal);c=modelViewMatrix*vec4(position,1.);w=normalize((vec4(c.xyz,0.)*viewMatrix).xyz);gl_Position=projectionMatrix*c;}',
  fragmentShader: 'uniform vec3 color,sun;uniform float fade;varying vec3 n,w;void main(){float e=clamp(dot(normalize(n),normalize(w))*2.6,0.,1.);gl_FragColor=vec4(color,e*e*fade*(.25+.75*smoothstep(-.3,.5,dot(normalize(n),sun))));}',
})

// Frost and drought are mixed in by the shader, so the ground need not be rebuilt as the climate shifts
const weathered = (m, w) => { m.onBeforeCompile = s => {
  Object.assign(s.uniforms, w)
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float ice,dry;').replace('#include <color_fragment>', `#include <color_fragment>
  { vec3 c=diffuseColor.rgb;float l=dot(c,vec3(.3,.6,.1)),sea=step(c.r*1.6,c.b),burnt=step(l,.075);
    c=mix(c,mix(vec3(.72,.82,.84)*(.75+l*.5),vec3(.35,.62,.74),sea),ice*(1.-burnt*.6));
    diffuseColor.rgb=mix(c,mix(vec3(.62,.36,.17)*(.5+l*1.3),vec3(.42,.27,.17),sea),dry*(1.-burnt)); }`)
} }

const FAR = 12
export class PlanetView {
  constructor(body, scene) {
    this.body = body; this.scene = scene; this.ground = new Ground(body); this.r0 = body.r0
    this.group = new THREE.Group(); this.group.matrixAutoUpdate = false; scene.add(this.group)
    this.spin = body.seed % 628 / 100
    this.material = body.type === 'star' || body.type === 'hole' ? new THREE.MeshBasicMaterial({ vertexColors: true }) : toon({ emissive: '#ff6a2b', emissiveIntensity: 0 })
    this.weather = { ice: { value: 0 }, dry: { value: 0 } }; if (this.ground.solid) weathered(this.material, this.weather)
    this.far = new THREE.Mesh(planetGeometry(body, this.ground, this.ground.solid || body.type === 'gas' ? FAR : 8), this.material); this.group.add(this.far)
    this.near = null
    if (body.type === 'star') { this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: '#ffb35c', blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(this.glow) }
    else if (body.type === 'hole') {
      this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color: '#5fd6d0', blending: THREE.AdditiveBlending, depthWrite: false })); scene.add(this.glow)
      const g = new THREE.RingGeometry(1.5, 3.6, 48, 5), p = g.attributes.position, c = [], hot = new THREE.Color('#fff0c9'), cool = new THREE.Color('#c23f2c'), k = new THREE.Color()
      for (let i = 0; i < p.count; i++) { k.copy(hot).lerp(cool, (Math.hypot(p.getX(i), p.getY(i)) - 1.5) / 1.6 + Math.sin(i * 7) * 0.12); c.push(k.r, k.g, k.b) }
      g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.scale(this.r0, this.r0, this.r0).rotateX(-1.25)
      this.air = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })); this.group.add(this.air)
    } else if (body.radius > 0.9) { this.air = new THREE.Mesh(new THREE.IcosahedronGeometry(this.r0 * 1.07, 6), airMaterial(AIR[body.type])); this.group.add(this.air) }
  }
  scar(s) { for (const m of [this.far, this.near]) if (m) scorch(m.geometry, [s], this.r0) }
  // Fine ground for the planet you are visiting
  detail(on) {
    if (on === !!this.near || !this.ground.solid) return
    if (on) { this.near = new THREE.Mesh(planetGeometry(this.body, this.ground, Math.round(Math.min(46, 22 + this.r0 * 4))), this.material); this.group.add(this.near) }
    else { this.near.removeFromParent(); this.near.geometry.dispose(); this.near = null }
    this.far.visible = !on
  }
  update(sun, stretch, fade, grow) {
    const b = this.body, s = b.radius / this.r0 * grow, k = 1 + (stretch ? 0.22 * Math.min(1.8, Math.max(0, b.tide - 0.25)) : 0), w = 1 / Math.sqrt(k)
    // spin first, then stretch towards whatever is pulling
    M.makeRotationY(this.spin)
    if (k > 1.001) { Q.setFromUnitVectors(Z, V.set(b.tx, b.ty, b.tz)); A.makeRotationFromQuaternion(Q); B.copy(A).transpose(); M.premultiply(B).premultiply(C.makeScale(s * w, s * w, s * k)).premultiply(A) } else M.premultiply(C.makeScale(s, s, s))
    this.group.matrix.copy(M).setPosition(b.x, b.y, b.z); this.group.matrixWorldNeedsUpdate = true
    if (this.glow) { this.glow.position.set(b.x, b.y, b.z); this.glow.scale.setScalar(b.radius * (b.type === 'hole' ? 9 : 5)) } else this.material.emissiveIntensity = b.heat * 0.9
    if (this.ground.solid) { const x = comfort(b); this.weather.ice.value = smooth(-0.6, -1.3, x); this.weather.dry.value = smooth(0.6, 1.3, x) }
    if (this.air && b.type !== 'hole') { this.air.material.uniforms.fade.value = fade; this.air.visible = fade > 0.01; this.air.material.uniforms.sun.value.copy(sun).sub(V.set(b.x, b.y, b.z)).normalize() }
  }
  dispose() {
    this.group.removeFromParent(); this.glow?.removeFromParent(); this.glow?.material.dispose()
    for (const m of [this.far, this.near, this.air]) m?.geometry.dispose()
    this.material.dispose(); this.air?.material.dispose()
  }
}
const M = new THREE.Matrix4(), A = new THREE.Matrix4(), B = new THREE.Matrix4(), C = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1)
