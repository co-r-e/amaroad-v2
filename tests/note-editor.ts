import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page, Locator } from 'playwright'
import type { Store } from '../server/store.ts'

export async function checkNoteEditor(p: Page, base: string, store: Store) {
  const { id } = await store.create('手動メモのテスト', { id: 'manual-notes' })
  const path = join(store.folder(id), 'speaker-notes.json')
  const route = base + '/#/' + id + '/1'
  const btn = (el: Page | Locator, name: string) => el.getByRole('button', { name, exact: true })
  const toggle = btn(p, '講師メモ')
  const form = p.locator('.note-dialog[open]')
  const editor = form.getByLabel('本文', { exact: true })
  const link = p.locator('.note-link-dialog[open]')
  const url = link.getByLabel('URL', { exact: true })
  const entry = p.locator('.note-entry')
  const save = async () => {
    await btn(form, '保存').click()
    await form.waitFor({ state: 'detached' })
  }
  const add = async () => {
    await btn(p, '「手動メモのテスト」の操作').click()
    await p.getByRole('menuitem', { name: '講師メモを追加' }).click()
  }
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.goto(route)
  await p.waitForSelector('.active-slide')
  assert.equal(await toggle.count(), 0)
  await add()
  await btn(form, 'キャンセル').click()
  assert.equal(await store.speakerNotes(await store.read(id)), undefined)
  await add()
  await form.getByLabel('見出し').fill('説明の前に')
  await editor.fill('研修資料')
  await editor.selectText()
  await editor.press('Control+k')
  assert.equal(await link.getByLabel('表示テキスト').inputValue(), '研修資料')
  await url.fill('javascript:alert(1)')
  await btn(link, '適用').click()
  assert.ok(await link.getByRole('alert').isVisible())
  await url.fill(base + '/#/' + id + '/1')
  await btn(link, '適用').click()
  const preview = form.getByRole('link', { name: '研修資料' })
  assert.equal(await preview.getAttribute('href'), route)
  assert.ok(
    await editor.evaluate((field) => {
      const body = field as HTMLTextAreaElement
      return body.selectionStart === body.value.length
    }),
  )
  await editor.press('Enter')
  await editor.press('ArrowLeft')
  await editor.press('ArrowRight')
  await editor.press('o')
  assert.equal(new URL(p.url()).hash, '#/' + id + '/1')
  assert.equal(await p.locator('dialog.overview').count(), 0)
  await save()
  await entry.getByRole('link').waitFor()
  const slide = await p.locator('.active-slide').elementHandle()
  await p.waitForTimeout(350)
  assert.ok(await slide!.evaluate((el) => el.isConnected), 'note writes should not restart slide playback')
  await p.reload()
  await toggle.click()
  const anchor = entry.getByRole('link', { name: '研修資料' })
  assert.equal(await anchor.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(await anchor.getAttribute('target'), '_blank')
  const popup = p.waitForEvent('popup')
  await anchor.focus()
  await anchor.press('Enter')
  const newPage = await popup
  await newPage.waitForURL(route)
  await newPage.close()
  await btn(entry, '講師メモを編集').click()
  await editor.evaluate((t) => {
    ;(t as HTMLTextAreaElement).setSelectionRange(2, 2)
  })
  await btn(form, 'リンク').click()
  assert.equal(await url.inputValue(), route)
  await url.fill('https://example.com/案内?lang=ja')
  await btn(link, '適用').click()
  await editor.press('Control+s')
  await form.waitFor({ state: 'detached' })
  assert.equal(await anchor.getAttribute('href'), new URL('https://example.com/案内?lang=ja').href)
  await btn(entry, '講師メモを編集').click()
  await editor.evaluate((t) => {
    ;(t as HTMLTextAreaElement).setSelectionRange(3, 3)
  })
  await btn(form, 'リンク').click()
  await btn(link, 'リンクを解除').click()
  assert.equal(await editor.inputValue(), '研修資料\no')
  await save()
  assert.equal(await entry.getByRole('link').count(), 0)
  assert.ok((await readFile(path, 'utf8')).includes('研修資料'))
  const other = await p.context().newPage()
  try {
    await other.goto(route)
    await btn(other, '講師メモ').click()
    await btn(other, '講師メモを編集').click()
    await other.getByLabel('本文', { exact: true }).fill('別のタブの編集中の内容')
    await btn(entry, '講師メモを編集').click()
    await editor.fill('こちらを保存')
    await save()
    await btn(other, '保存').click()
    await other.locator('.note-dialog .error').filter({ hasText: '更新' }).waitFor()
    assert.equal(await other.getByLabel('本文', { exact: true }).inputValue(), '別のタブの編集中の内容')
    assert.ok((await readFile(path, 'utf8')).includes('こちらを保存'))
    await btn(other, 'キャンセル').click()
  } finally {
    await other.close()
  }
  await btn(entry, '講師メモを編集').click()
  p.once('dialog', (dialog) => void dialog.accept())
  await btn(form, 'このメモを削除').click()
  await toggle.waitFor({ state: 'detached' })
  assert.equal(await store.speakerNotes(await store.read(id)), undefined)
  console.log('PASS note and link editing, reload, conflict handling and deletion')
}
