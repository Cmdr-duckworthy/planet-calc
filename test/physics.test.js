import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorld, makeBody, step, starterSystem, rocheLimit, circularVelocity, save, load } from '../js/physics.js'

const run = (w, s) => { for (let i = 0; i < s * 60; i++) step(w) }
const mass = w => [...w.bodies, ...w.debris].reduce((t, b) => t + b.mass, 0)
const kinds = w => w.events.map(e => e.kind)
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`)

test('the starter system stays together for ten minutes', () => {
  const w = makeWorld(); starterSystem(w); run(w, 600)
  assert.equal(w.bodies.length, 8); assert.deepEqual(kinds(w), [])
})

test('a circular orbit keeps its distance', () => {
  const w = makeWorld(); w.bodies.push(makeBody({ type: 'star', mass: 4000 }))
  const p = { x: 100, y: 0, z: 0 }, b = makeBody({ radius: 2, ...p, ...circularVelocity(w, p) }); w.bodies.push(b)
  run(w, 120); near(Math.hypot(b.x - w.bodies[0].x, b.z - w.bodies[0].z), 100, 2)
})

test('a slow meeting merges and keeps mass and momentum', () => {
  const w = makeWorld(); w.bodies.push(makeBody({ radius: 4, x: -8, vx: 1 }), makeBody({ radius: 3, x: 8 }))
  const m = mass(w), px = () => [...w.bodies, ...w.debris].reduce((t, b) => t + b.vx * b.mass, 0), p = px()
  run(w, 8); assert.ok(kinds(w).includes('merge')); assert.equal(w.bodies.length, 1)
  near(mass(w), m, 1e-6 * m); near(px(), p, 0.15 * m)
})

test('a fast hit shatters both', () => {
  const w = makeWorld(); w.bodies.push(makeBody({ radius: 4, x: -20, vx: 20 }), makeBody({ radius: 4, x: 20, vx: -20 }))
  const m = mass(w); run(w, 1.5); assert.ok(kinds(w).includes('shatter')); assert.ok(w.debris.length > 50); near(mass(w), m, 1e-6 * m)
})

test('a planet inside the Roche limit is torn apart', () => {
  const w = makeWorld(), star = makeBody({ type: 'star', mass: 4000 }), p = makeBody({ radius: 3 }); w.bodies.push(star)
  p.x = rocheLimit(star, p) * 0.9; Object.assign(p, circularVelocity(w, p)); w.bodies.push(p); run(w, 10)
  assert.ok(kinds(w).includes('tide')); assert.ok(p.dead); assert.ok(kinds(w).includes('torn'))
})

test('debris never passes its cap', () => {
  const w = makeWorld(40); w.bodies.push(makeBody({ radius: 6, x: -20, vx: 20 }), makeBody({ radius: 6, x: 20, vx: -20 })); run(w, 3)
  assert.ok(w.debris.length <= 40)
})

test('a saved system comes back the same, and broken saves are refused', () => {
  const w = makeWorld(), again = makeWorld(); starterSystem(w); run(w, 5); const text = save(w)
  assert.ok(load(again, text)); assert.equal(save(again), text); run(again, 60); assert.equal(again.bodies.length, 8)
  assert.equal(new Set([...w.bodies, ...again.bodies].map(b => b.id)).size, 16)
  for (const bad of [null, '', '{}', '{"v":1,"bodies":[{}]}', text.replace(/"mass":[^,]+/, '"mass":null'), text.replace('"star"', '"toString"')]) assert.equal(load(again, bad), false)
  assert.equal(again.bodies.length, 8)
})
