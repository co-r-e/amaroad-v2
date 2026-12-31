// Rebuild the freestanding C++ module without a package manager or a WASI runtime.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = mkdtempSync(join(tmpdir(), 'am-native-'))
const text = (...args) =>
  execFileSync(args[0], args.slice(1), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
function linker() {
  if (process.env.WASM_LD) return process.env.WASM_LD
  try {
    text('wasm-ld', '--version')
    return 'wasm-ld'
  } catch {
    const host = text('rustc', '-vV').match(/^host: (.+)$/m)?.[1]
    if (!host) throw new Error('Set WASM_LD to your wasm-ld executable')
    return join(text('rustc', '--print', 'sysroot'), 'lib', 'rustlib', host, 'bin', 'gcc-ld', 'wasm-ld')
  }
}
try {
  const object = join(dir, 'saturn.o')
  const output = join(dir, 'saturn.wasm')
  execFileSync(
    process.env.CXX || 'clang++',
    [
      '-Os',
      '--target=wasm32-unknown-unknown',
      '-std=c++17',
      '-fno-exceptions',
      '-fno-rtti',
      '-nostdlib',
      '-c',
      'native/saturn.cpp',
      '-o',
      object,
    ],
    { stdio: 'inherit' },
  )
  execFileSync(
    linker(),
    [
      '--no-entry',
      '--strip-all',
      '--export=rings',
      '--export=rock',
      '--export=particles',
      object,
      '-o',
      output,
    ],
    { stdio: 'inherit' },
  )
  const bytes = readFileSync(output)
  const { exports: e } = new WebAssembly.Instance(new WebAssembly.Module(bytes))
  for (const name of ['rings', 'rock', 'particles'])
    if (!e[name]()) throw new Error('Bad native export: ' + name)
  writeFileSync('app/engine/saturn/saturn.wasm', bytes)
  console.log('saturn.wasm · ' + bytes.length + ' bytes')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
