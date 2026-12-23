// Every sound is made on the spot from noise and simple tones, so there are no audio files.
const store = (() => { try { return localStorage } catch { return null } })() // some browsers block storage altogether
export { store }
let ctx = null, out = null, hiss = null, lastThud = 0
let muted = store?.getItem('planet-calc-muted') === '1'
export const isMuted = () => muted

// Browsers only allow sound after a tap, click or key press
function wake() {
  if (muted || document.hidden) return
  if (!ctx) {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext; if (!Audio) return
    ctx = new Audio(); out = ctx.createDynamicsCompressor(); const gain = ctx.createGain(); gain.gain.value = 0.5; out.connect(gain).connect(ctx.destination)
    hiss = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {})
}
for (const e of ['pointerdown', 'pointerup', 'keydown']) addEventListener(e, wake, true)
document.addEventListener('visibilitychange', () => { if (document.hidden) ctx?.suspend(); else wake() })
export function setMuted(on) { muted = on; try { store?.setItem('planet-calc-muted', on ? '1' : '0') } catch {} if (on) ctx?.suspend(); else wake() }

function envelope(vol, long, wait) { const g = ctx.createGain(), t = ctx.currentTime + wait; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.015, long / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + long); g.connect(out); return [g, t] }
const ready = () => ctx && !muted && ctx.state === 'running'
function tone(type, from, to, long, vol, wait = 0) {
  if (!ready()) return
  const [g, t] = envelope(vol, long, wait), o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long); o.connect(g); o.start(t); o.stop(t + long)
}
function noise(filter, from, to, long, vol, wait = 0) {
  if (!ready()) return
  const [g, t] = envelope(vol, long, wait), s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = hiss; s.loop = true; f.type = filter; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + long); s.connect(f).connect(g); s.start(t, Math.random()); s.stop(t + long)
}

// v is loudness from 0 to 1, big is the size of the planet
export const sfx = {
  click: () => tone('square', 520, 390, 0.05, 0.07),
  launch: () => { noise('bandpass', 300, 1800, 0.45, 0.35); tone('triangle', 180, 560, 0.4, 0.2) },
  merge: (v, big) => { const long = 0.6 + Math.min(1.2, big * 0.15); noise('lowpass', 900, 60, long, v); tone('sine', 110 - Math.min(60, big * 6), 28, long, v) },
  shatter: v => { noise('lowpass', 3500, 90, 1.6, v); tone('sine', 90, 24, 1.4, v); for (let i = 0; i < 6; i++) noise('bandpass', 1500 + Math.random() * 2500, 700, 0.12, v * 0.4, 0.15 + Math.random() * 0.7) },
  tide: v => { noise('lowpass', 90, 420, 2, v * 0.9); tone('sawtooth', 38, 62, 1.8, v * 0.15) },
  torn: v => { noise('bandpass', 2200, 160, 1.3, v); tone('sine', 80, 26, 1.2, v * 0.8) },
  cut: v => { sfx.shatter(v); tone('sawtooth', 900, 60, 0.7, v * 0.2) },
  laser: () => { tone('sawtooth', 210, 190, 0.16, 0.05); noise('bandpass', 2600, 2200, 0.16, 0.06) },
  hole: () => { tone('sine', 140, 26, 2.2, 0.6); noise('lowpass', 500, 40, 2, 0.4) },
  fall: () => noise('bandpass', 2400, 260, 1.5, 0.25),
  goal: () => { for (const [i, f] of [523, 659, 784, 1047].entries()) tone('square', f, f, 0.16, 0.08, i * 0.1) },
  people: () => { tone('square', 480, 860, 0.09, 0.09); tone('square', 700, 980, 0.1, 0.08, 0.1) },
  cars: () => { for (const w of [0, 0.16]) for (const f of [392, 494]) tone('square', f, f, 0.11, 0.06, w) },
  planes: () => { tone('sawtooth', 95, 190, 0.5, 0.12); noise('bandpass', 500, 1400, 0.5, 0.12) },
  toss: v => noise('bandpass', 500, 2200, 0.25, 0.1 + 0.25 * v),
  thud: v => { const now = performance.now(); if (now - lastThud < 60) return; lastThud = now; tone('sine', 170, 55, 0.12, 0.1 + 0.4 * v); noise('lowpass', 800, 200, 0.08, 0.2 * v) },
}
