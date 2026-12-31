import { t } from '../i18n.ts'
import type { Scene } from './world.ts'

// Only the exact self-contained visual code reviewed with the application
// can be loaded. Neither a deck nor an asset can supply its own trust entry.
const reviewed = new Set([
  'ea9fc4d6aa9e6d1e9ae050767b7f9cb6ad2f87db2a578e1b60efdf7357774f54', // Previously exported copies
  '330d73b7fde32bf785c3d46315df23c2079b8b79d548a88f102ef12f91a120ad',
  '6d0bf40f13dfed86e58cfe56da470f807d6022a29afcaed51f75b244f5bf50c5',
  '3c86d27b4b435a3580d3170a44deeffc29163de9abe89627ffbfc276aaf66ce3',
  '6986cf0977b973ed1dac75d3b6da209793c325106e394a1c862301bad2c60574',
  '958e048d355c77a0c21543d86906c20a0a00e9168173f43af526a4975e70d5d5',
  'b6a99bdcf44fa90d240dcfd7fc5fbaaea1bf01396ddca378383946088ab8c99c',
  'b0ec3358d7e778095fc690eecf8523ed551d1fc5f7cdd6d825cf2b62806775cf',
  'b52610a9e414d9a7f762e48e8bcd707f68a3937905392fc3b7ad7b13ec41d14e',
  '69f00363593cd243dbd3e855ab7ce1ee6a6153042afd2b2b0965b4b298ae92f5',
  '23e0dac473f59cc6f83d5658bc5964084b052f318e8d022aa5ef06eb20c9548d',
  '70ec9360c724cdb33b87bc3887e68ef5e300fa274a4a2120802ac4a85a152e04',
  '6d3ee512a8a6fd133c65fa72d81c20655b74155a6a4846246bbea2ace9b7a297',
])

type Visual = {
  scenes: { steps: number[] }[]
  play(scene: number, step: number, seconds: number, width: number, still: boolean): void
  dispose(): void
}
type Pack = { create(canvas: HTMLCanvasElement): Promise<Visual> }

const modules = new Map<string, Promise<Pack>>()

export async function verifiedPack(bytes: ArrayBuffer) {
  const snapshot = new Blob([bytes], { type: 'text/javascript' })
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await snapshot.arrayBuffer()))
  const id = Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')
  if (!reviewed.has(id)) throw new Error(t.unknownMotion)
  const loaded = modules.get(id)
  if (loaded) return loaded

  // Use precisely the verified bytes. Never execute the source URL, or
  // make a second request which could refer to an updated local file.
  const src = URL.createObjectURL(snapshot)
  const pack: Promise<Pack> = import(/* @vite-ignore */ src).finally(() => URL.revokeObjectURL(src))
  modules.set(id, pack)
  pack.catch(() => modules.delete(id))
  return pack
}

export async function motionScene(
  canvas: HTMLCanvasElement,
  url: string,
  signal?: AbortSignal,
): Promise<Scene> {
  const res = await fetch(url, { signal, redirect: 'error', mode: 'same-origin' })
  if (!res.ok) throw new Error(t.motionFailed)
  const bytes = await res.arrayBuffer()
  signal?.throwIfAborted()
  const module = await verifiedPack(bytes)
  signal?.throwIfAborted()
  const visual = await module.create(canvas)
  return {
    draw(world, seconds, width, _poses, playback) {
      if (world.kind !== 'motion') return
      const scene = visual.scenes[world.scene - 1]
      if (!scene) throw new RangeError(t.sceneRange)
      // The visual lists transitions, whereas deck.json counts the opening
      // pose as a step too. Validate even when capturing just the final pose.
      if (playback && playback.steps !== scene.steps.length + 1)
        throw new RangeError(t.mismatch(world.scene, scene.steps.length + 1, playback.steps))
      visual.play(world.scene, playback?.step ?? scene.steps.length, seconds, width, playback?.still ?? true)
    },
    dispose() {
      visual.dispose()
    },
  }
}
