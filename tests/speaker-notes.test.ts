import assert from 'node:assert/strict'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Store } from '../server/store.ts'

test('speaker notes are opt-in, local, and addressed by slide ID and one-based step', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'amaroad-notes-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new Store(dir)
  await store.init()
  const doc = await store.create('研修')
  const slideId = doc.deck.slides[0].id!
  const path = join(store.folder(doc.id), 'speaker-notes.json')
  const save = (value: unknown) => writeFile(path, JSON.stringify(value))
  assert.equal(await store.speakerNotes(doc), undefined)
  await save([])
  assert.equal(await store.speakerNotes(doc), undefined)
  const notes = [{ slideId, step: 1, text: '講師だけのメモ' }]
  await save(notes)
  assert.deepEqual(await store.speakerNotes(doc), notes)
  assert.deepEqual(await store.read(doc.id), doc)
  assert.doesNotMatch(JSON.stringify(await store.list()), /講師だけのメモ/)
  const copy = await store.create('別の研修', { from: doc.id })
  assert.equal(await store.speakerNotes(copy), undefined)
  const renamed = await store.rename(doc.id, '更新後', doc.revision)
  assert.deepEqual(await store.speakerNotes(renamed), notes)
  for (const bad of [{ slideId: 'unknown' }, { step: 2 }, { step: 0 }, { text: '  ' }]) {
    await save([{ ...notes[0], ...bad }])
    await assert.rejects(store.speakerNotes(renamed), /speaker-notes\.json/)
  }
  await rm(path)
  await symlink(join(store.folder(doc.id), 'deck.json'), path)
  await assert.rejects(store.speakerNotes(renamed), /regular file/)
})

test('note edits are isolated, atomic and reject stale or invalid changes', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'amaroad-note-edits-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = new Store(dir)
  await store.init()
  const doc = await store.create('下書き')
  const { id, revision } = doc
  const slideId = doc.deck.slides[0].id!
  const note = { slideId, text: '元の本文' }
  const a = await store.saveSpeakerNote(id, { revision, notesRevision: '', note })
  const b = await store.saveSpeakerNote(id, {
    revision,
    notesRevision: a.notesRevision,
    note: { ...note, title: 'メモ2' },
  })
  const first = { ...note, title: '新しい見出し', text: '**確認**\n[案内](https://example.org/guide)' }
  const edit = { revision, notesRevision: b.notesRevision, note: first, index: 0 }
  const results = await Promise.allSettled([store.saveSpeakerNote(id, edit), store.saveSpeakerNote(id, edit)])
  assert.deepEqual(
    results.map((x) => x.status),
    ['fulfilled', 'rejected'],
  )
  const c = await store.noteState(doc)
  assert.deepEqual(c.speakerNotes, [first, { ...note, title: 'メモ2' }])
  const edit2 = { ...edit, notesRevision: c.notesRevision! }
  await assert.rejects(store.saveSpeakerNote(id, { ...edit2, index: 3 }), /match/)
  await assert.rejects(
    store.saveSpeakerNote(id, { ...edit2, note: { ...note, slideId: 'missing' } }),
    /match/,
  )
  await assert.rejects(
    store.saveSpeakerNote(id, { ...edit2, index: undefined, note: { ...note, step: 5 } }),
    /step/,
  )
  await assert.rejects(store.saveSpeakerNote(id, { ...edit2, revision: 'other' }), /updated/)
  await assert.rejects(store.saveSpeakerNote(id, { ...edit, note: null }), /updated/)
  assert.deepEqual(await store.noteState(doc), c)
  const d = await store.saveSpeakerNote(id, { ...edit2, note: null })
  assert.deepEqual(d.speakerNotes, [{ ...note, title: 'メモ2' }])
  await store.saveSpeakerNote(id, { ...edit2, notesRevision: d.notesRevision, note: null })
  assert.equal(await store.speakerNotes(doc), undefined)
  assert.deepEqual(await store.read(id), doc)
  const sidecar = join(store.folder(id), 'speaker-notes.json')
  await rm(sidecar)
  await symlink(join(store.folder(id), 'deck.json'), sidecar)
  await assert.rejects(store.saveSpeakerNote(id, { revision, notesRevision: '', note }), /regular file/)
  assert.deepEqual(await store.read(id), doc)
})
