import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtemp, realpath, rm, stat, symlink, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { assetType, deckSchema } from '../shared/schema.ts'
import { blendColor } from '../app/engine/color.ts'
import { emptyDeck, fillText, suffixedTitle } from '../shared/deck.ts'
import { sample } from './samples.ts'
import { sampleDeckIds } from '../shared/deck.ts'
import { Store } from '../server/store.ts'

test('contract covers the checked-in schema and samples', async (t) => {
  const file = JSON.parse(await readFile('skills/amaroad2/references/deck.schema.json', 'utf8'))
  assert.deepEqual(file, JSON.parse(JSON.stringify(z.toJSONSchema(deckSchema))))
  const root = await realpath(await mkdtemp(join(tmpdir(), 'amaroad2-samples-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new Store(root)
  for (const id of sampleDeckIds) await sample(store, id)
  const { items, issues } = await store.list()
  assert.deepEqual(issues, [])
  for (const { id } of items) {
    const doc = await store.read(id)
    assert.deepEqual(await store.missing(doc), [])
  }
})
test('variable expansion is single pass and titles are plain text', () => {
  assert.equal(
    fillText('{{title}} {{page}} / {{total}}', { title: '<i>{{page}}</i>', count: 4 }, 2),
    '<i>{{page}}</i> 3 / 4',
  )
})
test('reject ambiguous IDs, bad schema, and unsupported or non-local media', () => {
  const deck = emptyDeck('例')
  const cover = deck.slides[0]
  for (const invalid of [
    { slides: [] },
    { version: 0 },
    { title: ' ' },
    { slides: [cover, cover] },
    { slides: [{ layers: [...cover.layers, ...cover.layers] }] },
    { slides: [{ layers: [{ type: 'shape', x: 1, y: 3 }] }] },
  ]) {
    assert.equal(deckSchema.safeParse({ ...deck, ...invalid }).success, false)
  }
  for (const path of [
    '../deck.json',
    'foo/../../test.png',
    '/tmp/x.jpg',
    '/a/../x.svg',
    '.x.webp',
    '%2e%2e/a.jpg',
    'a//b.jpg',
    'a\\b.png',
    'https://example.com/1.jpg',
    'z.html',
    'z.constructor',
  ]) {
    assert.equal(assetType(path), undefined, path)
  }
  assert.equal(assetType('写真/梅 雨.WEBP'), 'image/webp')
})
test('create, duplicate with assets, optimistic rename, archive, restore', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'amaroad2-unit-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const s = new Store(root)
  await s.init()
  const first = await s.create('一', { id: 'first' })
  await assert.rejects(s.create('一', { id: 'first' }), /already exists/)
  await assert.rejects(s.create('一', { id: '../outside' }))
  await writeFile(join(root, 'first/assets/image.jpg'), 'local')
  const copy = await s.create('二', { from: first.id, id: 'second' })
  assert.equal(await readFile(await s.asset(copy.id, 'image.jpg'), 'utf8'), 'local')
  const changes = await Promise.allSettled([
    s.rename('first', '三', first.revision),
    s.rename('first', '四', first.revision),
  ])
  assert.deepEqual(
    changes.map((v) => v.status),
    ['fulfilled', 'rejected'],
  )
  const latest = await s.read('first')
  assert.equal(latest.deck.title, '三')
  await assert.rejects(s.remove('first', first.revision), /updated/)
  const { key } = await s.remove('first', latest.revision)
  assert.equal((await s.list()).items.length, 1)
  assert.equal((await s.restore(key)).deck.title, '三')
  assert.equal((await s.list()).items.length, 2)
  await symlink(join(root, 'first/deck.json'), join(root, 'first/assets/test.jpg'))
  await assert.rejects(s.asset('first', 'test.jpg'), /link/i)
  await assert.rejects(s.create('危険', { from: 'first', id: 'third' }), /link/i)
  await assert.rejects(stat(join(root, 'third')))
  await writeFile(join(root, 'second/deck.json'), '{')
  const lib = await s.list()
  assert.equal(lib.items.length, 1)
  assert.equal(lib.issues[0].id, 'second')
})

test('duplicate resizes generated titles and refuses stale source documents', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'amaroad2-store-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new Store(root)
  const document = await store.create('1', { id: 'one' })
  const title = 'とても長い資料の名前です'.repeat(10).slice(0, 119)
  const copy = await store.create(title, { id: 'two', from: document.id, revision: document.revision })
  assert.deepEqual(copy.deck.slides[0], emptyDeck(title).slides[0])
  await store.rename('one', '2', document.revision)
  await assert.rejects(
    store.create('3', { id: 'no-copy', from: 'one', revision: document.revision }),
    /updated/,
  )
  await assert.rejects(store.snapshot(document, join(root, 'invalid')), /updated/)
  assert.equal((await store.list()).items.length, 2)
})

test('snapshot identifies missing media, isolates later edits and respects cancellation', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'amaroad2-store-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = new Store(root)
  const data = emptyDeck('写真')
  data.slides.push({ layers: [{ type: 'image', x: 0, y: 0, w: 1600, h: 900, src: '森.jpg' }] })
  const doc = await store.create('写真', { id: 'nature', data })
  const src = join(store.folder('nature'), 'assets', '森.jpg')
  const target = join(root, 'copy')
  await assert.rejects(store.snapshot(doc, target), /slide 2.*森.jpg/i)
  await writeFile(src, 'original content')
  await store.snapshot(doc, target)
  await writeFile(src, 'new content')
  assert.equal(await readFile(join(target, '森.jpg'), 'utf8'), 'original content')
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(store.snapshot(doc, target, undefined, controller.signal), { name: 'AbortError' })
})

test('preserve Unicode and interpolate all four color channels', () => {
  const original = 'あ'.repeat(114) + '🌎'
  const copy = suffixedTitle(original, ' (複製)')
  assert.equal(copy, 'あ'.repeat(114) + ' (複製)')
  assert.equal(assetType('🪐.png'), 'image/png')
  assert.equal(assetType('bad\ud83c.png'), undefined)
  assert.equal(blendColor('#fff', '#00000000', 0.5), '#80808080')
})
