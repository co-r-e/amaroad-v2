import binary from './saturn.wasm?url'

type Geometry = { memory: WebAssembly.Memory; rings(): number; rock(): number; particles(): number }

// Copy the exported ranges before leaving this worker. The Wasm memory itself
// is not transferable and its layout is private to native/saturn.cpp.
async function build() {
  const bytes = await (await fetch(binary)).arrayBuffer()
  const module = (await WebAssembly.instantiate(bytes)).instance.exports as unknown as Geometry
  const memory = module.memory.buffer
  const rings = new Uint8Array(memory, module.rings(), 8192 * 2).slice()
  const rock = new Float32Array(memory, module.rock(), 1536 * 7).slice()
  const particles = new Float32Array(memory, module.particles(), 600 * 5).slice()
  self.postMessage({ rings, rock, particles }, { transfer: [rings.buffer, rock.buffer, particles.buffer] })
}
void build().catch((e) => self.postMessage({ error: String(e) }))
