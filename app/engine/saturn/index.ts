import { t } from '../../i18n.ts'
import cosmosSource from './cosmos.glsl?raw'
import iceVertex from './ice.vs?raw'
import iceFragment from './ice.fs?raw'
import { ease } from '../motion.ts'
import type { Scene } from '../world.ts'

type Geometry = {
  rings: Uint8Array<ArrayBuffer>
  rock: Float32Array<ArrayBuffer>
  particles: Float32Array<ArrayBuffer>
}
let geometry: Promise<Geometry> | undefined
function buildGeometry() {
  return new Promise<Geometry>((resolve, reject) => {
    const worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => {
      worker.terminate()
      if (data.error) reject(new Error(data.error))
      else resolve(data)
    }
    worker.onerror = (event) => {
      worker.terminate()
      reject(new Error(event.message))
    }
  })
}
const clamp = (x: number) => Math.min(Math.max(x, 0), 1)

export async function saturn(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Scene> {
  signal?.throwIfAborted()
  const data = await (geometry ??= buildGeometry().catch((e) => {
    geometry = undefined
    throw e
  }))
  signal?.throwIfAborted()
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, preserveDrawingBuffer: true })
  if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 8192) throw new Error(t.noWebgl)
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, source.trim())
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s) || 'Shader error')
    return s
  }
  const program = (vertex: string, fragment: string) => {
    const p = gl.createProgram()!
    const vs = shader(gl.VERTEX_SHADER, vertex),
      fs = shader(gl.FRAGMENT_SHADER, fragment)
    gl.attachShader(p, vs)
    gl.attachShader(p, fs)
    gl.linkProgram(p)
    gl.deleteShader(vs)
    gl.deleteShader(fs)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(p) || 'Program error')
    return p
  }
  const cosmos = program(
    '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(p*2.-1.,0.,1.);}',
    cosmosSource,
  )
  const ice = program(iceVertex, iceFragment)
  const tex = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, 8192, 1, 0, gl.RG, gl.UNSIGNED_BYTE, data.rings)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
  gl.generateMipmap(gl.TEXTURE_2D)
  const vao = gl.createVertexArray()
  gl.bindVertexArray(vao)
  const buffers: WebGLBuffer[] = []
  const buffer = (data: Float32Array<ArrayBuffer>) => {
    const buf = gl.createBuffer()!
    buffers.push(buf)
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  }
  const attrib = (i: number, size: number, stride: number, offset: number, divisor: number) => {
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, offset * 4)
    gl.vertexAttribDivisor(i, divisor)
  }
  buffer(data.rock)
  attrib(0, 3, 7, 0, 0)
  attrib(1, 3, 7, 3, 0)
  attrib(2, 1, 7, 6, 0)
  buffer(data.particles)
  attrib(3, 4, 5, 0, 1)
  attrib(4, 1, 5, 4, 1)
  gl.bindVertexArray(null)
  const locations = new Map<WebGLProgram, Map<string, WebGLUniformLocation>>()
  const uniforms = (p: WebGLProgram, props: Record<string, number | number[]>) => {
    if (!locations.has(p)) locations.set(p, new Map())
    const u = locations.get(p)!
    for (const [name, val] of Object.entries(props)) {
      if (!u.has(name)) u.set(name, gl.getUniformLocation(p, name)!)
      const loc = u.get(name)!
      if (Array.isArray(val)) gl.uniform2f(loc, val[0], val[1])
      else gl.uniform1f(loc, val)
    }
  }
  return {
    draw(world, time, w) {
      if (world.kind !== 'saturn') return
      if (gl.isContextLost()) throw new Error('WebGL context lost')
      const position = world.position
      if (canvas.width !== w) {
        canvas.width = w
        canvas.height = (w * 9) / 16
      }
      gl.viewport(0, 0, w, (w * 9) / 16)
      const k = clamp(position),
        deep = clamp(position - 1)
      const radius = 0.289 * Math.pow(1.52 / 0.289, k) * Math.pow(6, deep)
      const angle = 0.36 + 0.14 * k - 0.19 * deep + 0.006 * Math.sin(time * 0.16) * (1 - k)
      const pitch = 0.331 + 0.46 * k - 0.646 * deep
      const offset = radius * k * (1.989 - deep * 0.23)
      const center = [0.36 + offset * Math.cos(angle), -0.023 * (1 - k) + offset * Math.sin(angle)]
      const closeup = ease(clamp((deep - 0.07) / 0.85))
      gl.disable(gl.DEPTH_TEST)
      gl.useProgram(cosmos)
      uniforms(cosmos, {
        center,
        radius,
        angle,
        pitch,
        time,
        closeup,
        approach: position,
        res: [w, (w * 9) / 16],
      })
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (closeup > 0.002) {
        gl.enable(gl.DEPTH_TEST)
        gl.clear(gl.DEPTH_BUFFER_BIT)
        gl.useProgram(ice)
        uniforms(ice, { closeup, time })
        gl.bindVertexArray(vao)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 1536, 600)
        gl.bindVertexArray(null)
      }
    },
    dispose() {
      gl.deleteVertexArray(vao)
      for (const buf of buffers) gl.deleteBuffer(buf)
      gl.deleteTexture(tex)
      gl.deleteProgram(cosmos)
      gl.deleteProgram(ice)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}
