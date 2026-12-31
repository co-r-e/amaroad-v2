import { t } from '../i18n.ts'
import * as THREE from 'three/webgpu'
import type { Pose } from '../../shared/navigation.ts'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'

// A normal glTF camera uses a constant field of view. An optional list of
// [second, vertical degrees] on its node can also describe a lens change.
function readLens(camera: THREE.PerspectiveCamera) {
  const keys: unknown = camera.userData.amaroadFov
  if (keys === undefined) return () => camera.fov
  if (
    !Array.isArray(keys) ||
    !keys.length ||
    keys.some(
      (key, i) =>
        !Array.isArray(key) ||
        key.length !== 2 ||
        !key.every(Number.isFinite) ||
        key[0] < 0 ||
        key[1] <= 0 ||
        key[1] >= 180 ||
        (i > 0 && key[0] <= keys[i - 1][0]),
    )
  )
    throw new Error(t.invalidLens)
  // Interpolate focal lengths, not angles, to match the linear translation
  // keys during a dolly zoom. This also avoids pulsing at long focal lengths.
  const focal = keys.map(([t, fov]) => [t, 1 / Math.tan((fov * Math.PI) / 360)])
  return (time: number) => {
    let lo = 0,
      hi = focal.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (focal[mid][0] < time) lo = mid + 1
      else hi = mid
    }
    if (!lo || time >= focal[lo][0]) return keys[lo][1] as number
    const [a, f] = focal[lo - 1],
      [b, g] = focal[lo]
    return (Math.atan(1 / (f + ((g - f) * (time - a)) / (b - a))) * 360) / Math.PI
  }
}

export function cameraTrack(model: Pick<GLTF, 'scene' | 'animations'>) {
  // Select the camera attached to the default scene, including parent rigs.
  let camera: THREE.PerspectiveCamera | undefined
  model.scene.traverse((node) => {
    if (!camera && (node as THREE.PerspectiveCamera).isPerspectiveCamera)
      camera = node as THREE.PerspectiveCamera
  })
  const view = camera
  const clip = model.animations[0]
  if (!view || !clip) throw new Error(t.invalidCamera)
  const lens = readLens(view)
  view.aspect = 16 / 9
  const mixer = new THREE.AnimationMixer(model.scene)
  const action = mixer.clipAction(clip)
  action.setLoop(THREE.LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  action.paused = true
  // A build:<node> clip can move props (switches, gauges, etc.) while
  // the main timeline stays at the current camera and keeps idling.
  const clips = new Map(
    model.animations
      .slice(1)
      .filter((c) => c.name.startsWith('build:'))
      .map((c) => [c.name.slice(6), c]),
  )
  const active = new Map<string, THREE.AnimationAction>()
  function sampleBuilds(poses?: ReadonlyMap<string, Pose>) {
    if (!clips.size) return
    for (const [name, track] of active) {
      const t = poses?.get(name)?.progress
      if (t === undefined || t <= 0 || t >= 1) {
        track.stop()
        active.delete(name)
      }
    }
    if (!poses) return
    for (const [name, { progress }] of poses) {
      if (!progress || progress >= 1) continue
      const extra = clips.get(name)
      if (!extra) continue
      let track = active.get(name)
      if (!track) {
        track = mixer.clipAction(extra)
        track.setLoop(THREE.LoopOnce, 1)
        track.clampWhenFinished = true
        track.paused = true
        track.play()
        active.set(name, track)
      }
      track.time = progress * extra.duration
    }
  }
  const objects = new Map<string, THREE.Object3D>()
  model.scene.traverse((node) => {
    if (node.name) objects.set(node.name, node)
  })
  const changed = new Map<THREE.Object3D, { visible: boolean; matrix: THREE.Matrix4; auto: boolean }>()
  const mat = new THREE.Matrix4(),
    inv = new THREE.Matrix4()
  const project = new THREE.Matrix4(),
    unproject = new THREE.Matrix4()
  function restore() {
    for (const [node, base] of changed) {
      node.visible = base.visible
      node.matrix.copy(base.matrix)
      node.matrixAutoUpdate = base.auto
      node.matrixWorldNeedsUpdate = true
    }
    changed.clear()
  }
  return {
    at(time: number, idleTo?: number, poses?: ReadonlyMap<string, Pose>) {
      if (Math.max(time, idleTo ?? 0) > clip.duration + 0.0001) throw new Error(t.cameraTime)
      // Evaluate an absolute pose. No clock drift, even at the last frame,
      // on reverse, or when a presentation starts halfway through the deck.
      restore()
      action.time = Math.min(time, clip.duration)
      sampleBuilds(poses)
      mixer.update(0)
      view.fov = lens(time)
      view.updateProjectionMatrix()
      view.updateWorldMatrix(true, false)
      if (poses?.size) {
        project.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse)
        unproject.copy(project).invert()
        for (const [name, { size, view: frame }] of poses) {
          const node = objects.get(name)
          if (!node) throw Error(t.missingNode + ' — ' + name)
          const { scale, x, y } = frame
          if (size === 1 && scale === 1 && !x && !y) continue
          if (node.matrixAutoUpdate) node.updateMatrix()
          changed.set(node, {
            visible: node.visible,
            matrix: node.matrix.clone(),
            auto: node.matrixAutoUpdate,
          })
          if (!size) {
            node.visible = false
            continue
          }
          // Move the 3D set in projection space. A point remains exactly under
          // its DOM label regardless of depth, camera angle and aspect scaling.
          mat.makeScale(scale, scale, 1).setPosition(x / 800, -y / 450, 0)
          mat.premultiply(unproject).multiply(project)
          if (node.parent) {
            node.parent.updateWorldMatrix(true, false)
            mat.premultiply(inv.copy(node.parent.matrixWorld).invert()).multiply(node.parent.matrixWorld)
          }
          node.matrixAutoUpdate = false
          node.matrix.premultiply(mat).scale(new THREE.Vector3(size, size, size))
          node.matrixWorldNeedsUpdate = true
        }
      }
      return view
    },
    dispose() {
      restore()
      active.clear()
      mixer.stopAllAction()
      mixer.uncacheRoot(model.scene)
    },
  }
}
