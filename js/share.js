// Packs a whole system into a link. It sits after the #, which browsers do not send to any server.
const LIMIT = 200000 // characters a link may unpack to, far more than sixty planets need
const pipe = async (bytes, through, limit = Infinity) => {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader(), parts = []; let size = 0
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > limit) { reader.cancel(); throw new Error('too big') } parts.push(value) }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}
export async function pack(text) {
  const short = text.replace(/-?\d+\.\d{4,}(e-?\d+)?/g, n => String(+(+n).toPrecision(6))), bytes = await pipe(new TextEncoder().encode(short), new CompressionStream('deflate-raw'))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
export async function unpack(code) { return new TextDecoder().decode(await pipe(Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)), new DecompressionStream('deflate-raw'), LIMIT)) }
