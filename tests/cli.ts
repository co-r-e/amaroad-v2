import { execFile } from 'node:child_process'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { localServer } from '../server/local.ts'
import { Store } from '../server/store.ts'

const root = await mkdtemp(join(tmpdir(), 'amaroad-cli-'))
const cli = async (args: string[], expected = 0) => {
  const res = await promisify(execFile)(process.execPath, ['cli/am.ts', ...args, '--json'], {
    env: { ...process.env, AMAROAD_DECKS: root },
    timeout: 45000,
  })
    .then((output) => ({ ...output, code: 0 }))
    .catch((error) => error)
  assert.equal(res.code, expected, res.stderr)
  return JSON.parse(res.stdout)
}

try {
  assert.equal((await cli(['create', 'first', '--title', '試作'])).id, 'first')
  await cli(['create', 'copy', '--from', 'first', '--title', '資料'.repeat(59)])
  await cli(['create', 'broken'])
  await writeFile(join(root, 'broken', 'deck.json'), '{')
  const { decks, issues } = await cli(['check', '--strict'], 1)
  assert.deepEqual(decks.map((d: { id: string }) => d.id).sort(), ['copy', 'first'])
  assert.ok(decks.every((d: { warnings: string[] }) => !d.warnings.length))
  assert.equal(issues.length, 1)
  assert.equal(issues[0].id, 'broken')
  const path = join(root, 'keep.pdf')
  await writeFile(path, 'prior output')
  const result = await cli(['export', 'broken', '--out', path], 1)
  assert.ok(result.error.includes('broken/deck.json'))
  assert.equal(await readFile(path, 'utf8'), 'prior output')
  const steps = {
    version: 1,
    title: '手順',
    duration: 100,
    slides: [1, 2].map((n) => ({
      layers: ['look', 'think', 'choose'].map((id, i) => ({
        type: 'text',
        id,
        text: n + ' ' + id,
        x: 165,
        y: 175 + 160 * i,
        w: 900,
        size: 65,
      })),
      steps: [
        { layers: ['look'], view: { x: 0, y: 180, scale: 1.2 } },
        { layers: ['think'], duration: 130 },
        { layers: ['choose'], duration: 125 },
      ],
    })),
  }
  await writeFile(join(root, 'first', 'deck.json'), JSON.stringify(steps))
  const local = await localServer(new Store(root))
  try {
    const { hostname, port } = new URL(local.base)
    assert.equal(hostname, '127.0.0.1')
    const opened = await cli(['open', 'first', '--port', port, '--slide', '2', '--step', '2'])
    assert.equal(opened.url, 'http://localhost:' + port + '/#/first/2/2')
    console.log('PASS CLI opens localhost with the requested port, slide and step')
  } finally {
    await local.close()
  }
  const stages = await cli(['rehearse', 'first', '--slide', '2', '--strict'])
  assert.deepEqual(
    stages.steps.map((s: { page: number; step: number }) => [s.page, s.step]),
    [
      [1, 3],
      [2, 1],
      [2, 2],
      [2, 3],
    ],
  )
  const partial = await cli(['preview', 'first', '--slide', '2', '--step', '2', '--out', root])
  assert.equal(partial.files[0], join(root, '002-2.png'))
  const whole = await cli(['preview', 'first', '--slide', '2', '--out', root])
  assert.notDeepEqual(await readFile(partial.files[0]), await readFile(whole.files[0]))
  assert.match((await cli(['preview', 'first', '--slide', '1', '--step', '4'], 1)).error, /step/)
  assert.match((await cli(['preview', 'first', '--all', '--step', '2'], 1)).error, /--slide/)
  steps.slides[0].steps[0].view!.x = -1500
  await writeFile(join(root, 'first', 'deck.json'), JSON.stringify(steps))
  const audit = await cli(['check', 'first', '--strict'], 1)
  assert.ok(audit.warnings.some((msg: string) => msg.includes('step 1') && msg.includes('overflowing')))
  // An intact final poster used to hide corrupt intermediate files.
  const assets = join(root, 'first', 'assets')
  await writeFile(join(assets, 'idle.motion'), 'unregistered')
  await writeFile(join(assets, 'ok.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="56"/>')
  await writeFile(join(assets, 'broken.webp'), 'partial')
  const partialDeck = {
    version: 1,
    title: '途中の静止画',
    slides: [
      {
        layers: [],
        world: { kind: 'motion', scene: 1, src: 'idle.motion', poster: 'ok.svg' },
        steps: [{ poster: 'broken.webp' }, {}],
      },
    ],
  }
  await writeFile(join(root, 'first', 'deck.json'), JSON.stringify(partialDeck))
  const brokenStep = await cli(['check', 'first', '--strict'], 1)
  assert.match(brokenStep.warnings[0], /step 1.*broken.webp/)
  console.log('PASS CLI preview and rehearsal use the requested build, partial text is checked')
  console.log('PASS CLI returns one report, preserves the previous output on failure')
} finally {
  await rm(root, { recursive: true, force: true })
}
