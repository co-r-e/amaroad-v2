import { t } from '../i18n.ts'
import * as THREE from 'three/webgpu'
import type { World } from '../../shared/schema.ts'
import type { AssetURL } from './surface.ts'
import type { Scene } from './world.ts'
import { defaultMetal } from './color.ts'
import { cameraTrack } from './camera.ts'

type Model = Extract<World, { kind: 'object' }>

// A small analytic studio environment keeps the metallic highlights independent of external HDRIs.
function studio() {
  const w = 512,
    h = 256,
    buffer = new Uint16Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w,
        v = y / h
      const strip = (a: number, b: number, c: number, d: number) =>
        Math.exp(-(((u - a) / c) ** 8 + ((v - b) / d) ** 8))
      const a = strip(0.33, 0.755, 0.21, 0.074) * 5 + strip(0.808, 0.62, 0.033, 0.27) * 9
      const b = strip(0.12, 0.41, 0.038, 0.27) * 3 + strip(0.56, 0.245, 0.195, 0.022) * 7
      const base = 0.018 + 0.25 * Math.pow(v, 3) + 1.5 * strip(0.72, 0.8, 0.12, 0.027)
      const offset = 4 * (x + y * w)
      ;[base + a + b * 0.88, base + a + b * 0.94, base + a + b * 1.08, 1].forEach((f, i) => {
        buffer[offset + i] = THREE.DataUtils.toHalfFloat(f)
      })
    }
  }
  const env = new THREE.DataTexture(buffer, w, h, THREE.RGBAFormat, THREE.HalfFloatType)
  env.mapping = THREE.EquirectangularReflectionMapping
  env.needsUpdate = true
  return env
}
function shape(model: Model['model']) {
  switch (model) {
    case 'sphere':
      return new THREE.SphereGeometry(1, 96, 64)
    case 'torus':
      return new THREE.TorusGeometry(1, 0.38, 72, 160)
    case 'icosahedron':
      return new THREE.IcosahedronGeometry(1, 0)
    default: {
      const g = new THREE.TorusKnotGeometry(1, 0.33, 768, 64, 2, 3)
      const p = g.getAttribute('position'),
        n = g.getAttribute('normal')
      for (let i = 0; i < p.count; i++) {
        const u = Math.floor(i / 65) / 768
        const d = 0.014 * Math.cos(2 * Math.PI * 128 * u)
        p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d)
      }
      g.computeVertexNormals()
      return g
    }
  }
}
async function loadModel(path: string, signal?: AbortSignal) {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (!/^(blob:|data:)/.test(url)) throw new Error(t.embeddedTextures)
    return url
  })
  const res = await fetch(path, { signal })
  if (!res.ok) throw new Error(t.modelFailed)
  return new GLTFLoader(manager).parseAsync(await res.arrayBuffer(), '')
}
function dispose(root: THREE.Object3D) {
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    for (const m of [mesh.material].flat()) materials.add(m)
  })
  for (const m of materials) {
    for (const value of Object.values(m)) if (value?.isTexture) textures.add(value)
    m.dispose()
  }
  for (const t of textures) {
    t.dispose()
    if (t.image instanceof ImageBitmap) t.image.close()
  }
}

export async function objectScene(
  canvas: HTMLCanvasElement,
  world: Model | Extract<World, { kind: 'camera' }>,
  url: AssetURL,
  signal?: AbortSignal,
): Promise<Scene> {
  signal?.throwIfAborted()
  const renderer = new THREE.WebGPURenderer({
    canvas,
    antialias: true,
    alpha: true,
    logarithmicDepthBuffer: world.kind === 'camera',
  })
  await renderer.init()
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-800, 800, 450, -450, 0.1, 10000)
  camera.position.set(0, 0, 5000)
  const pivot = new THREE.Group()
  const env = studio()
  scene.environment = env
  scene.environmentIntensity = 0.56
  const light = new THREE.DirectionalLight(0xfff4e3, 2)
  light.position.set(-3, 6, 4)
  scene.add(pivot, light, new THREE.HemisphereLight(0xffffff, 0x575668, 0.37))
  const metal = new THREE.MeshStandardMaterial()
  let track: ReturnType<typeof cameraTrack> | undefined
  const destroy = () => {
    track?.dispose()
    dispose(pivot)
    if (world.src) metal.dispose()
    env.dispose()
    renderer.dispose()
  }
  try {
    signal?.throwIfAborted()
    let lastWidth = 0
    const sizeCanvas = (width: number) => {
      if (width === lastWidth) return
      lastWidth = width
      renderer.setSize(width, (width * 9) / 16, false)
    }
    if (world.kind === 'camera') {
      const model = await loadModel(url(world.src), signal)
      pivot.add(model.scene)
      signal?.throwIfAborted()
      const path = (track = cameraTrack(model))
      // Match the object viewer's studio lighting as the camera turns.
      const orientation = new THREE.Quaternion()
      const rig = new THREE.Group()
      rig.add(...scene.children.filter((node) => node instanceof THREE.Light))
      scene.add(rig)
      return {
        draw(state, _seconds, width, scales) {
          if (state.kind !== 'camera') return
          sizeCanvas(width)
          const eye = path.at(state.time, state.idleTo, scales)
          eye.getWorldQuaternion(orientation)
          rig.quaternion.copy(orientation)
          scene.environmentRotation.setFromQuaternion(orientation)
          renderer.render(scene, eye)
        },
        dispose: destroy,
      }
    }
    const item = world.src
      ? (await loadModel(url(world.src), signal)).scene
      : new THREE.Mesh(shape(world.model), metal)
    pivot.add(item)
    signal?.throwIfAborted()
    const bounds = new THREE.Box3().setFromObject(item)
    const size = bounds.getSize(new THREE.Vector3())
    const extent = Math.max(size.x, size.y, size.z)
    if (!extent) throw new Error(t.emptyModel)
    item.position.sub(bounds.getCenter(new THREE.Vector3()))
    let lastTime = 0
    let phase = 0
    return {
      draw(state, seconds, width) {
        if (state.kind !== 'object') return
        sizeCanvas(width)
        pivot.position.set(state.x - 800, 450 - state.y, 0)
        pivot.scale.setScalar(state.scale / extent)
        const rad = Math.PI / 180
        // Keep the accumulated rotation when a slide changes the spin speed.
        phase = seconds === 0 ? 0 : phase + Math.max(0, seconds - lastTime) * (state.spin ?? 0)
        lastTime = seconds
        pivot.rotation.set((state.rx ?? 0) * rad, ((state.ry ?? 0) + phase) * rad, (state.rz ?? 0) * rad)
        const color = state.color ?? defaultMetal
        metal.color.set(color.slice(0, 7))
        metal.opacity = color.length === 9 ? parseInt(color.slice(7), 16) / 255 : 1
        const translucent = metal.opacity < 1
        if (metal.transparent !== translucent) {
          metal.transparent = translucent
          metal.depthWrite = !translucent
          metal.needsUpdate = true
        }
        metal.metalness = state.metalness ?? 0.98
        metal.roughness = state.roughness ?? 0.24
        renderer.render(scene, camera)
      },
      dispose: destroy,
    }
  } catch (e) {
    destroy()
    throw e
  }
}
