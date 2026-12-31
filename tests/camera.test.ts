import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three/webgpu'
import { cameraTrack } from '../app/engine/camera.ts'
import { deckSchema, slideAssets } from '../shared/schema.ts'

function sceneWithRig() {
  const scene = new THREE.Group()
  const rig = new THREE.Group()
  const eye = new THREE.PerspectiveCamera(45)
  rig.name = 'Rig'
  eye.position.z = 3
  const subject = new THREE.Group()
  subject.name = 'Subject'
  rig.add(eye)
  scene.add(rig, subject)
  const clip = new THREE.AnimationClip('move', 1, [
    new THREE.VectorKeyframeTrack('Rig.position', [0, 1], [1, 0, 0, 5, 0, 0]),
    new THREE.NumberKeyframeTrack('Subject.position[y]', [0, 1], [1, -1]),
  ])
  return { scene, eye, subject, animations: [clip] }
}

test('a camera and its subjects seek together, including reverse from the final frame', () => {
  const model = sceneWithRig()
  const path = cameraTrack(model)
  for (const t of [0.5, 1, 0.25, 0, 1]) {
    const eye = path.at(t)
    assert.equal(eye, model.eye)
    assert.equal(eye.fov, 45)
    assert.equal(eye.aspect, 16 / 9)
    assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld).toArray(), [1 + 4 * t, 0, 3])
    assert.equal(model.subject.position.y, 1 - 2 * t)
  }
  assert.throws(() => path.at(1.1), /time/)
  assert.throws(() => path.at(0.5, 1.1), /time/)
  path.dispose()
  assert.equal(model.subject.position.y, 0)
})

test('the camera lens follows focal length and holds the first and last keys', () => {
  const model = sceneWithRig()
  model.eye.userData.amaroadFov = [
    [0.25, 90],
    [0.75, 60],
  ]
  const path = cameraTrack(model)
  assert.equal(path.at(0).fov, 90)
  assert.equal(path.at(1).fov, 60)
  const expected = (Math.atan(2 / (1 + Math.sqrt(3))) * 360) / Math.PI
  assert.ok(Math.abs(path.at(0.5).fov - expected) < 1e-6)
  path.dispose()
})

test('invalid lens data, missing perspective cameras and missing clips are rejected', () => {
  for (const bad of [
    [],
    'invalid',
    [
      [1, 90],
      [1, 60],
    ],
    [[0, 180]],
    [[-1, 60]],
    [[0, NaN]],
  ]) {
    const model = sceneWithRig()
    model.eye.userData.amaroadFov = bad
    assert.throws(() => cameraTrack(model), /field of view/)
  }
  const model = sceneWithRig()
  assert.throws(() => cameraTrack({ ...model, animations: [] }), /animation/)
  model.eye.removeFromParent()
  model.scene.add(new THREE.OrthographicCamera())
  assert.throws(() => cameraTrack(model), /perspective camera/)
})

test('camera decks reference local GLB, poster and backdrop in the asset manifest', () => {
  const world = { kind: 'camera', src: 'flight.glb', time: 2, idleTo: 1.9, poster: 'pose.webp' }
  const image = { type: 'image', src: 'light.svg', behind: true, x: 0, y: 0, w: 1600, h: 900 }
  const deck = (patch: object) => ({
    version: 1,
    title: '光学系',
    slides: [{ world: { ...world, ...patch }, layers: [image] }],
  })
  const result = deckSchema.parse(deck({}))
  assert.deepEqual(slideAssets(result.slides[0]), new Set(['flight.glb', 'pose.webp', 'light.svg']))
  for (const patch of [
    { time: -1 },
    { idleTo: -0.1 },
    { time: undefined },
    { src: 'https://remote/flight.glb' },
    { src: 'pose.webp' },
    { poster: 'file.glb' },
  ]) {
    assert.equal(deckSchema.safeParse(deck(patch)).success, false)
  }
})

test('3D build groups stay registered to text and restore their transforms after seeking', () => {
  const model = sceneWithRig()
  const root = new THREE.Group()
  root.name = 'Group'
  root.position.set(3, 0, 0)
  root.add(model.subject)
  model.scene.add(root)
  const path = cameraTrack(model)
  const view = { x: 80, y: -45, scale: 1.5 }
  const eye = path.at(0.5)
  model.scene.updateMatrixWorld(true)
  const original = root.matrix.clone()
  const start = model.subject.getWorldPosition(new THREE.Vector3()).project(eye)
  const screen = () => model.subject.getWorldPosition(new THREE.Vector3()).project(eye)
  for (const size of [1, 0, 1]) {
    path.at(0.5, undefined, new Map([['Group', { size, view }]]))
    assert.equal(root.visible, !!size)
    if (size) {
      const now = screen()
      assert.ok(Math.abs((now.x - 1.5 * start.x) * 800 - 80) < 0.001)
      assert.ok(Math.abs((now.y - 1.5 * start.y) * 450 - 45) < 0.001)
    }
  }
  path.at(0.5)
  assert.equal(root.matrixAutoUpdate, true)
  assert.ok(root.matrix.equals(original))
  assert.ok(screen().distanceTo(start) < 1e-7)
  assert.throws(() => path.at(0.5, undefined, new Map([['Absent', { size: 1, view }]])), /3D node/)
  path.dispose()
})

test('a per-build GLB clip can scrub in either direction independently of the camera', () => {
  const model = sceneWithRig()
  const prop = new THREE.Group()
  prop.name = 'Switch'
  model.subject.add(prop)
  model.animations.push(
    new THREE.AnimationClip('build:Subject', 1, [
      new THREE.NumberKeyframeTrack('Switch.position[x]', [0, 1], [-8, 0]),
    ]),
  )
  const path = cameraTrack(model)
  const view = { x: 0, y: 0, scale: 1 }
  for (const progress of [0.5, 0.25, 0.75, 1]) {
    const eye = path.at(0.25, undefined, new Map([['Subject', { size: 1, view, progress }]]))
    assert.equal(eye.matrixWorld.elements[12], 2)
    assert.equal(model.subject.position.y, 0.5)
    assert.equal(prop.position.x, 8 * progress - 8)
  }
  path.at(0.75)
  assert.equal(prop.position.x, 0)
  path.dispose()
})
