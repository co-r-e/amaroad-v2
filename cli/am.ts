import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, join, relative, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { optimize } from './optimize.ts'
import { rehearse } from './rehearse.ts'
import { z } from 'zod'
import { finalStep, validCursor } from '../shared/navigation.ts'
import { deckSchema, slideAssets } from '../shared/schema.ts'
import type { DocumentData } from '../shared/schema.ts'
import { browserUrl, defaultPort } from '../server/config.ts'
import { message, Store } from '../server/store.ts'
import { openBrowser, pdf, renderBatch, renderPage } from '../server/browser.ts'

const help = `Amaroad2

pnpm am list
pnpm am create <id> [--title <title>] [--dark | --from <id>]
pnpm am open <id> [--slide 1 [--step 2]] [--port ${defaultPort}]
pnpm am rehearse <id> [--slide 2] [--json] [--strict]
pnpm am check [id] [--live] [--strict] [--json]
pnpm am preview <id> [--slide 1 [--step 2] | --all] [--live] [--out folder]
pnpm am optimize <id> --to <new-id>
pnpm am poster <id> --slide 1 [--step 2] [--out file.png]
pnpm am export <id> [--pdf] [--out file.pdf]
pnpm am trash
pnpm am restore <key>
pnpm am schema

Edit decks/<id>/deck.json. Slide and step numbers start at 1.`

const store = new Store()
const { values, positionals } = parseArgs({
  options: {
    help: { type: 'boolean', short: 'h' },
    port: { type: 'string' },
    to: { type: 'string' },
    title: { type: 'string' },
    dark: { type: 'boolean' },
    from: { type: 'string' },
    slide: { type: 'string' },
    step: { type: 'string' },
    all: { type: 'boolean' },
    out: { type: 'string' },
    pdf: { type: 'boolean' },
    live: { type: 'boolean' },
    strict: { type: 'boolean' },
    json: { type: 'boolean' },
  },
  allowPositionals: true,
})
const [cmd, id] = positionals
const log = (v: unknown) => console.log(JSON.stringify(v, null, 2))
const pathOf = (id: string) => relative(process.cwd(), join(store.folder(id), 'deck.json'))
function created(id: string) {
  const path = pathOf(id)
  if (values.json) log({ id, path })
  else console.log(path)
}
async function output(file: string, buffer: Uint8Array) {
  await mkdir(dirname(file), { recursive: true })
  // A failed or interrupted export must leave the previous output intact.
  const temporary = join(dirname(file), '.amaroad-' + randomUUID() + '.tmp')
  try {
    await writeFile(temporary, buffer, { flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
  if (!values.json) console.log(file)
  return file
}

function requestedStep(doc: DocumentData, index: number) {
  if (values.step === undefined) return
  const step = Number(values.step) - 1
  if (!validCursor(doc.deck.slides, index, step))
    throw new Error('Choose a step from 1 to ' + (finalStep(doc.deck.slides[index]) + 1))
  return step
}
async function inspect(doc: DocumentData) {
  const index = values.slide === undefined ? 0 : Number(values.slide) - 1
  const count = doc.deck.slides.length
  if (!Number.isInteger(index) || index < 0 || index >= count)
    throw new Error('Choose a slide from 1 to ' + count)
  const step = requestedStep(doc, index)
  const suffix = step === undefined ? '' : '-' + (step + 1)
  // A poster can be generated before the referenced poster file exists.
  let selected: Set<string> | undefined
  if (cmd === 'poster') {
    const scene = doc.deck.slides[index].world
    if (!scene) throw new Error('This slide has no 3D scene.')
    selected = new Set('src' in scene && scene.src ? [scene.src] : [])
  } else if (cmd === 'preview' && !values.all) {
    selected = slideAssets(doc.deck.slides[index])
  } else {
    const errors = await store.missing(doc)
    if (errors.length) throw new Error(errors.join('\n'))
    if (cmd === 'check') await store.speakerNotes(doc)
  }
  const { localServer } = await import('../server/local.ts')
  const local = await localServer(store)
  try {
    const initial = cmd === 'rehearse' ? Math.max(0, index - 1) : index
    const initialStep = initial < index ? finalStep(doc.deck.slides[initial]) : 0
    const job = await local.api.jobs.open(doc, initial, selected, undefined, initialStep)
    job.browser = await openBrowser()
    const page = await renderPage(job.browser, local.base, job.key)
    const dir = resolve('exports', doc.id)
    const warnings: string[] = []
    const files: string[] = []
    let check
    page.on('pageerror', (e) => warnings.push(e.message))
    if (cmd === 'optimize') {
      log(await optimize(store, doc, job, page, values.to!))
    } else if (cmd === 'rehearse') {
      const result = await rehearse(page, local.base, job, values.slide ? index : undefined)
      warnings.push(...result.warnings)
      if (values.json) log({ ...result, id: doc.id, warnings })
      else {
        console.table(result.steps)
        console.log(
          'Frame intervals are from headless playback. Presentation speed depends on the GPU and resolution.',
        )
      }
    } else if (cmd === 'check') {
      const batch = values.live ? 4 : 20
      for (let start = 0; start < count; start += batch) {
        const indices = Array.from({ length: Math.min(count - start, batch) }, (_, i) => i + start)
        warnings.push(...(await renderBatch(page, indices, values.live, { checkSteps: true })))
      }
      const size = (await stat(store.folder(doc.id) + '/deck.json')).size
      check = { id: doc.id, count, bytes: size, warnings }
      if (!values.json)
        console.log(
          doc.id +
            '   ' +
            count +
            ' slides   ' +
            size +
            ' bytes   ' +
            (warnings.length ? warnings.length + ' warnings' : 'OK'),
        )
    } else if (cmd === 'export') {
      const path = resolve(values.out ?? join('exports', doc.id + '.pdf'))
      if (!path.toLowerCase().endsWith('.pdf')) throw new Error('Use a .pdf output file.')
      const bytes = await pdf(page, count, doc.deck.title, (_, issues) => warnings.push(...issues))
      files.push(await output(path, bytes))
    } else if (cmd === 'poster') {
      const src = await page.evaluate(({ index, step }) => window.captureWorld!(index, step), { index, step })
      const path = resolve(values.out ?? join(dir, 'poster-' + (index + 1) + suffix + '.png'))
      if (!path.toLowerCase().endsWith('.png')) throw new Error('Use a .png output file.')
      files.push(await output(path, Buffer.from(src.split(',')[1], 'base64')))
    } else {
      const folder = resolve(values.out ?? dir)
      for (let i = values.all ? 0 : index; i < (values.all ? count : index + 1); i++) {
        warnings.push(...(await renderBatch(page, [i], values.live, { step })))
        const png = await page.locator('.sheet').screenshot({ type: 'png' })
        files.push(await output(join(folder, String(i + 1).padStart(3, '0') + suffix + '.png'), png))
      }
    }
    if (values.json && files.length) log({ id: doc.id, files, warnings })
    if (warnings.length) {
      if (!values.json) console.warn(warnings.join('\n'))
      if (values.strict) process.exitCode = 1
    }
    return check
  } finally {
    await local.close()
  }
}

async function main() {
  if (!cmd || values.help || cmd === 'help') {
    console.log(help)
    return
  }
  if (positionals.length > 2) throw new Error(help)
  if (values.all && values.slide) throw new Error('Choose either --all or --slide.')
  if (values.step !== undefined && (!['open', 'preview', 'poster'].includes(cmd) || !values.slide))
    throw new Error('Use --step with --slide for open, preview or poster.')
  if (cmd === 'schema') {
    log(z.toJSONSchema(deckSchema))
    return
  }
  await store.init()
  if (cmd === 'list') {
    const data = await store.list()
    const rows = data.items.map(({ id, title, count }) => ({ id, title, count, path: pathOf(id) }))
    if (values.json) log({ decks: rows, issues: data.issues })
    else {
      for (const r of rows)
        console.log([r.id, r.title, r.count + (r.count === 1 ? ' slide' : ' slides'), r.path].join('\t'))
      for (const e of data.issues) console.warn(e.message)
    }
    if (data.issues.length) process.exitCode = 1
  } else if (cmd === 'trash') {
    const files = await readdir(store.trash).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return []
      throw e
    })
    if (values.json) log({ keys: files })
    else for (const key of files) console.log(key)
  } else if (cmd === 'check' && !id) {
    const { items, issues } = await store.list()
    const decks = []
    for (const item of items) {
      try {
        decks.push(await inspect(await store.read(item.id)))
      } catch (e) {
        issues.push({ id: item.id, message: message(e) })
      }
    }
    if (values.json) {
      log({ decks, issues })
      if (issues.length) process.exitCode = 1
    } else if (issues.length) throw new Error(issues.map((x) => x.id + ' — ' + x.message).join('\n'))
  } else if (!id) throw new Error(help)
  else if (cmd === 'restore') created((await store.restore(id)).id)
  else if (cmd === 'create') {
    if (values.from && values.dark) throw new Error('Choose either --from or --dark.')
    const doc = await store.create(values.title ?? id, { id, dark: values.dark, from: values.from })
    created(doc.id)
  } else if (cmd === 'open') {
    const doc = await store.read(id)
    const n = Number(values.slide ?? 1)
    const port = Number(values.port ?? defaultPort)
    if (!Number.isInteger(n) || n < 1 || n > doc.deck.slides.length)
      throw new Error('Slide number out of range')
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Port number out of range')
    const base = 'http://127.0.0.1:' + port
    const current = await fetch(base + '/api/decks/' + id, {
      redirect: 'error',
      signal: AbortSignal.timeout(2500),
    })
      .then((r) => r.json())
      .catch(() => null)
    if (current?.revision !== doc.revision) throw new Error('Make sure pnpm dev is running and check --port.')
    const step = requestedStep(doc, n - 1)
    const url = browserUrl(base) + '#/' + id + '/' + n + (step ? '/' + (step + 1) : '')
    if (values.json) log({ url })
    else {
      console.log(url)
      if (process.platform === 'win32')
        await promisify(execFile)('rundll32.exe', ['url.dll,FileProtocolHandler', url])
      else await promisify(execFile)(process.platform === 'darwin' ? 'open' : 'xdg-open', [url])
    }
  } else if (['optimize', 'rehearse', 'check', 'preview', 'poster', 'export'].includes(cmd)) {
    if (cmd === 'optimize' && !values.to) throw new Error('Use --to to specify the new deck ID.')
    const result = await inspect(await store.read(id))
    if (result && values.json) log(result)
  } else throw new Error(help)
}
main().catch((e) => {
  if (values.json) log({ id, error: message(e) })
  else console.error(message(e))
  process.exitCode = 1
})
