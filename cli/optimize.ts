import { suffixedTitle } from '../shared/deck.ts'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Page } from 'playwright'
import { slideAssets, type DocumentData } from '../shared/schema.ts'
import type { Job } from '../server/jobs.ts'
import { checkId, type Store } from '../server/store.ts'

async function checksum(path: string) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path)) digest.update(chunk)
  return digest.digest('hex')
}

// Optimize a separate deck. Never overwrite the author's images or JSON.
export async function optimize(store: Store, doc: DocumentData, job: Job, page: Page, target: string) {
  const id = checkId(target)
  const deck = structuredClone(doc.deck)
  const referenced = new Set(deck.slides.flatMap((s) => [...slideAssets(s)]))
  const byContent = new Map<string, string>()
  const paths = new Map<string, string>()
  const originals = new Map<string, string>()
  const posters = new Map<string, Buffer>()
  let bytesSaved = 0
  for (const name of referenced) {
    const file = join(job.assets, name)
    const hash = (await checksum(file)) + ':' + name.split('.').at(-1)!.toLowerCase()
    const existing = byContent.get(hash)
    paths.set(name, existing ?? name)
    if (existing) bytesSaved += (await stat(file)).size
    else {
      byContent.set(hash, name)
      originals.set(name, file)
    }
  }
  const poses = new Map<string, string>()
  for (const [index, s] of deck.slides.entries()) {
    for (const step of s.steps ?? []) if (step.poster) step.poster = paths.get(step.poster)!
    for (const l of s.layers) {
      if (l.type === 'image' || l.type === 'video') l.src = paths.get(l.src)!
      if (l.type === 'video') l.poster = paths.get(l.poster)!
    }
    const world = s.world
    if (world && 'src' in world && world.src) world.src = paths.get(world.src)!
    if (world?.poster) world.poster = paths.get(world.poster)!
    else if (world) {
      const pose = JSON.stringify(world)
      let poster = poses.get(pose)
      if (!poster) {
        let name = 'poster-' + (index + 1) + '.png'
        while (referenced.has(name)) name = 'am-' + name
        const src = await page.evaluate((i) => window.captureWorld!(i), index)
        posters.set(name, Buffer.from(src.split(',')[1], 'base64'))
        poster = name
        poses.set(pose, name)
      }
      world.poster = poster
    }
  }
  await store.create(suffixedTitle(doc.deck.title, ' (optimized)'), {
    id,
    data: deck,
    populate: async (dir) => {
      for (const [file, src] of originals) {
        const dest = join(dir, file)
        await mkdir(dirname(dest), { recursive: true })
        await copyFile(src, dest)
      }
      for (const [file, buffer] of posters) await writeFile(join(dir, file), buffer, { flag: 'wx' })
    },
  })
  return {
    id,
    referenced: referenced.size,
    duplicates: referenced.size - originals.size,
    duplicateBytesRemoved: bytesSaved,
    posters: posters.size,
  }
}
