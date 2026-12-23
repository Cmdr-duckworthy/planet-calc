// Small challenges. Each is reached once and remembered in this browser.
import { store, sfx } from './sound.js'

const LIST = {
  orbit: 'Keep three planets you made in orbit for two minutes',
  moon: 'Give a planet a moon you made, for one minute',
  torn: 'Get a planet torn apart by gravity',
  stars: 'Crash two stars together',
  revive: 'Bring a dead world back to life',
  roof: 'Land a person on a roof',
  escape: 'Throw something right off a planet',
  lap: 'Fly a plane all the way round a planet',
}
const KEY = 'planet-calc-goals', done = new Set((store?.getItem(KEY) ?? '').split(',').filter(k => LIST[k]))
let list = null, tell = () => {}
const draw = () => { for (const li of list.children) { const on = done.has(li.dataset.goal); li.classList.toggle('done', on); li.querySelector('b').textContent = on ? 'Done' : 'To do' } }

export const goals = {
  show(ol, toast) { list = ol; tell = toast; for (const [k, text] of Object.entries(LIST)) { const li = document.createElement('li'), b = document.createElement('b'); li.dataset.goal = k; li.append(text, ' ', b); ol.append(li) } draw() },
  reach(k) { if (done.has(k)) return; done.add(k); try { store?.setItem(KEY, [...done].join()) } catch {} draw(); sfx.goal(); tell('Challenge done: ' + LIST[k]) },
  // Checks the ones that take time. `around(b)` gives the heavier body whose pull holds b.
  watch(bodies, around, dt) {
    let circling = 0
    for (const b of bodies) {
      if (!b.mine || b.type === 'star' || b.type === 'hole') continue
      const o = around(b), v2 = o ? (b.vx - o.vx) ** 2 + (b.vy - o.vy) ** 2 + (b.vz - o.vz) ** 2 : 1, bound = o && v2 / 2 < o.mass / Math.hypot(b.x - o.x, b.y - o.y, b.z - o.z)
      b.held = bound ? (b.held ?? 0) + dt : 0; b.moon = bound && o.type !== 'star' && o.type !== 'hole' ? (b.moon ?? 0) + dt : 0
      if (b.held >= 120) circling++
      if (b.moon >= 60) goals.reach('moon')
    }
    if (circling >= 3) goals.reach('orbit')
  },
}
