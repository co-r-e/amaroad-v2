import { messages, parseOptions, validationMessage } from './i18n.ts'
import { createHash, randomUUID } from 'node:crypto'
import { constants, watch } from 'node:fs'
import {
  copyFile,
  cp,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { assetType, deckSchema, idPattern, slideAssets, titleSchema } from '../shared/schema.ts'
import {
  speakerNotesSchema,
  type NoteChange,
  type NoteState,
  type SpeakerNote,
} from '../shared/speaker-notes.ts'
import type { Deck, DocumentData, Library } from '../shared/schema.ts'
import { emptyDeck, summarize, titleSize } from '../shared/deck.ts'

export class Problem extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
export function message(error: unknown) {
  if (error instanceof SyntaxError) return messages().invalidJson
  if (error instanceof z.ZodError)
    return error.issues
      .slice(0, 4)
      .map((i) => i.path.join('.') + ' ' + validationMessage(i.message))
      .join(' / ')
  return error instanceof Error ? error.message : String(error)
}
export function checkId(id: string) {
  if (!idPattern.test(id)) throw new Problem(messages().invalidId)
  return id
}
export async function exists(path: string) {
  try {
    await lstat(path)
    return true
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw e
  }
}

const project = process.cwd()
const fileRevision = (source: string) => createHash('sha256').update(source).digest('hex').slice(0, 20)

function validateNotes(doc: DocumentData, notes: SpeakerNote[]) {
  const slides = new Map(doc.deck.slides.map((s) => [s.id, s.steps?.length ?? 1]))
  for (const [i, note] of notes.entries()) {
    const count = slides.get(note.slideId)
    if (!count) throw new Problem(messages().missingSlide(i + 1), 422)
    if (note.step && note.step > count) throw new Problem(messages().invalidStep(i + 1, count), 422)
  }
}

function titled(data: Deck, title: string) {
  const deck = deckSchema.parse({ ...data, title }, parseOptions())
  const cover = deck.slides[0]
  const first = cover.layers[0]
  if (
    cover.layers.length === 1 &&
    first?.type === 'text' &&
    first.text === '{{title}}' &&
    first.id === 'title' &&
    first.size === titleSize(data.title)
  )
    first.size = titleSize(deck.title)
  return deck
}

function references(data: DocumentData) {
  const assets = new Map<string, number>()
  data.deck.slides.forEach((slide, i) => {
    for (const path of slideAssets(slide)) if (!assets.has(path)) assets.set(path, i + 1)
  })
  return assets
}
export class Store {
  private directory: string
  get root() {
    return this.directory
  }
  get trash() {
    return join(this.root, '.trash')
  }
  private queue: Promise<unknown> = Promise.resolve()
  constructor(root = process.env.AMAROAD_DECKS || join(project, 'decks')) {
    this.directory = resolve(root)
  }
  async init() {
    await mkdir(this.root, { recursive: true })
    this.directory = await realpath(this.root)
  }
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task)
    this.queue = next.catch(() => {})
    return next
  }
  private async contained(file: string) {
    if ((await realpath(file)) !== file) throw new Problem(messages().symlink, 403)
    return file
  }
  folder(id: string) {
    return join(this.root, checkId(id))
  }
  private async inspectAsset(id: string, name: string) {
    if (!assetType(name)) throw new Problem(messages().assetPath, 404)
    const file = await this.contained(join(this.folder(id), 'assets', name))
    const info = await stat(file, { bigint: true })
    if (!info.isFile()) throw new Problem(messages().noAsset, 404)
    return { file, stamp: [info.dev, info.ino, info.size, info.ctimeNs, info.mtimeNs].join('-') }
  }
  async asset(id: string, name: string) {
    return (await this.inspectAsset(id, name)).file
  }
  async read(id: string): Promise<DocumentData> {
    const file = join(this.folder(id), 'deck.json')
    try {
      if (!(await lstat(file)).isFile()) throw new Problem(id + '/deck.json — ' + messages().regular, 422)
      const handle = await open(await this.contained(file), 'r')
      try {
        const source = await handle.readFile('utf8')
        const modified = (await handle.stat()).mtimeMs
        const revision = fileRevision(source)
        const deck = deckSchema.parse(JSON.parse(source.replace(/^\uFEFF/, '')), parseOptions())
        return { id, modified, revision, deck }
      } finally {
        await handle.close()
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Problem(messages().missingDeck(id), 404)
      if (error instanceof SyntaxError || error instanceof z.ZodError)
        throw new Problem(id + '/deck.json — ' + message(error), 422)
      throw error
    }
  }
  // Only the local presenter and the checker request this file. Keeping it out of
  // read() prevents notes entering covers, copies, shared viewers and job data.
  async noteState(doc: DocumentData): Promise<NoteState> {
    const file = join(this.folder(doc.id), 'speaker-notes.json')
    if (!(await exists(file))) return {}
    try {
      if (!(await lstat(file)).isFile()) throw Error(messages().regular)
      const handle = await open(await this.contained(file), 'r')
      try {
        const source = await handle.readFile('utf8')
        const notes = speakerNotesSchema.parse(JSON.parse(source.replace(/^\uFEFF/, '')), parseOptions())
        validateNotes(doc, notes)
        return { speakerNotes: notes.length ? notes : undefined, notesRevision: fileRevision(source) }
      } finally {
        await handle.close()
      }
    } catch (e) {
      const reason = message(e)
      throw new Problem(doc.id + '/speaker-notes.json — ' + reason, 422)
    }
  }
  async speakerNotes(doc: DocumentData) {
    return (await this.noteState(doc)).speakerNotes
  }
  async saveSpeakerNote(id: string, change: NoteChange) {
    return this.serial(async () => {
      const current = async () => {
        const doc = await this.checkRevision(id, change.revision)
        const state = await this.noteState(doc)
        if ((state.notesRevision ?? '') !== change.notesRevision)
          throw new Problem(messages().noteConflict, 409)
        return { doc, notes: state.speakerNotes ?? [] }
      }
      const { doc, notes } = await current()
      const { index, note } = change
      if (index === undefined) {
        if (!note) throw new Problem(messages().noNote, 400)
        notes.push(note)
      } else {
        const old = notes[index]
        if (!old || (note && (old.slideId !== note.slideId || old.step !== note.step)))
          throw new Problem(messages().wrongNote, 409)
        if (note) notes[index] = note
        else notes.splice(index, 1)
      }
      validateNotes(doc, notes)
      const dest = join(this.folder(id), 'speaker-notes.json')
      const tmp = dest + '.' + randomUUID() + '.tmp'
      const source = JSON.stringify(notes, null, 2) + '\n'
      try {
        await writeFile(tmp, source, { flag: 'wx', mode: 0o600 })
        await current()
        await rename(tmp, dest)
      } finally {
        await rm(tmp, { force: true })
      }
      return { speakerNotes: notes.length ? notes : undefined, notesRevision: fileRevision(source) }
    })
  }
  async list(): Promise<Library> {
    const library: Library = { items: [], issues: [] }
    for (const dir of await readdir(this.root, { withFileTypes: true })) {
      if (dir.name.startsWith('.') || !dir.isDirectory()) continue
      try {
        if (!(await exists(join(this.root, dir.name, 'deck.json')))) continue
        library.items.push(summarize(await this.read(dir.name)))
      } catch (e) {
        library.issues.push({ id: dir.name, message: message(e) })
      }
    }
    return library
  }
  async missing(data: DocumentData) {
    const errors: string[] = []
    for (const [name, index] of references(data)) {
      try {
        await this.asset(data.id, name)
      } catch {
        errors.push(messages().missingAsset(index) + ' — ' + name)
      }
    }
    return errors
  }
  private async checkRevision(id: string, expected: string) {
    const current = await this.read(id)
    if (!expected || current.revision !== expected) throw new Problem(messages().conflict, 409)
    return current
  }
  async create(
    title: string,
    options: {
      id?: string
      dark?: boolean
      from?: string
      revision?: string
      data?: Deck
      populate?: (dir: string) => Promise<void>
    } = {},
  ) {
    return this.serial(async () => {
      const id = checkId(options.id ?? 'deck-' + randomUUID().slice(0, 8))
      const folder = this.folder(id)
      if (await exists(folder)) throw new Problem(messages().duplicate, 409)
      const original = options.from
        ? options.revision === undefined
          ? await this.read(options.from)
          : await this.checkRevision(options.from, options.revision)
        : undefined
      const deck = titled(original?.deck ?? options.data ?? emptyDeck(title, options.dark), title)
      const staging = join(this.root, '.new-' + randomUUID())
      await mkdir(staging)
      try {
        const dest = join(staging, 'assets')
        const source = options.from && join(this.folder(options.from), 'assets')
        if (source && (await exists(source))) {
          await cp(source, dest, {
            recursive: true,
            filter: async (p) => {
              if ((await lstat(p)).isSymbolicLink()) throw new Problem(messages().linked)
              return true
            },
          })
        } else await mkdir(dest)
        await options.populate?.(dest)
        if (original) await this.checkRevision(original.id, original.revision)
        await writeFile(join(staging, 'deck.json'), JSON.stringify(deck, null, 2) + '\n')
        await rename(staging, folder)
      } finally {
        await rm(staging, { recursive: true, force: true })
      }
      return this.read(id)
    })
  }
  async rename(id: string, rawTitle: string, expected: string) {
    return this.serial(async () => {
      const deck = titled(
        (await this.checkRevision(id, expected)).deck,
        titleSchema.parse(rawTitle, parseOptions()),
      )
      const dest = join(this.folder(id), 'deck.json')
      const tmp = dest + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(tmp, JSON.stringify(deck, null, 2) + '\n', { flag: 'wx' })
        await this.checkRevision(id, expected)
        await rename(tmp, dest)
      } finally {
        await rm(tmp, { force: true })
      }
      return this.read(id)
    })
  }
  async remove(id: string, expected: string) {
    return this.serial(async () => {
      const key = id + '.' + randomUUID()
      await mkdir(this.trash, { recursive: true })
      await this.contained(this.trash)
      await this.checkRevision(id, expected)
      await rename(this.folder(id), join(this.trash, key))
      return { key }
    })
  }
  async restore(key: string) {
    return this.serial(async () => {
      if (!/^[a-z0-9_-]+\.[0-9a-f-]{36}$/.test(key)) throw new Problem(messages().restoreId)
      const id = checkId(key.split('.')[0])
      if (await exists(this.folder(id))) throw new Problem(messages().duplicate, 409)
      await rename(await this.contained(join(this.trash, key)), this.folder(id))
      return this.read(id)
    })
  }
  watch(changed: (ids: string[], notesOnly: boolean) => void) {
    let timer: NodeJS.Timeout
    const dirty = new Set<string>()
    const notes = new Set<string>()
    const watcher = watch(this.root, { recursive: true }, (_, path) => {
      const [name, file] = path?.split(/[\\/]/) ?? []
      if (name?.startsWith('.') || path?.endsWith('.tmp')) return
      if (name && file === 'speaker-notes.json') notes.add(name)
      else dirty.add(name ?? '*')
      clearTimeout(timer)
      timer = setTimeout(() => {
        // A note edit should never restart the slide's animation or video.
        if (dirty.size) changed([...dirty], false)
        const only = [...notes].filter((id) => !dirty.has(id) && !dirty.has('*'))
        if (only.length) changed(only, true)
        dirty.clear()
        notes.clear()
      }, 160)
    })
    return () => {
      clearTimeout(timer)
      watcher.close()
    }
  }
  // Freeze the referenced assets for presentation and export. An agent can keep editing the originals.
  async snapshot(
    data: DocumentData,
    destination: string,
    selected?: ReadonlySet<string>,
    signal?: AbortSignal,
  ) {
    const files = references(data)
    const inputs = []
    for (const name of selected ?? files.keys()) {
      signal?.throwIfAborted()
      const page = files.get(name)
      if (!page) throw new Problem(messages().unlisted, 422)
      try {
        inputs.push({ name, ...(await this.inspectAsset(data.id, name)) })
      } catch (e) {
        if (e instanceof Problem && e.status === 403) throw e
        throw new Problem(messages().unreadable(page) + ' — ' + name, 422)
      }
    }
    for (const { name, file } of inputs) {
      signal?.throwIfAborted()
      const target = join(destination, name)
      await mkdir(resolve(target, '..'), { recursive: true })
      await copyFile(file, target, constants.COPYFILE_FICLONE)
    }
    // A save during the copy must not pair an old deck with new scene assets.
    for (const { name, stamp } of inputs) {
      signal?.throwIfAborted()
      const after = await this.inspectAsset(data.id, name).catch(() => null)
      if (after?.stamp !== stamp) throw new Problem(messages().changed + ' — ' + name, 409)
    }
    await this.checkRevision(data.id, data.revision)
  }
}
