import test from 'node:test'
import assert from 'node:assert/strict'
import { noteURL, noteLink, noteLinks } from '../app/ui/note-links.ts'

test('note links retain label, range and the full destination in Japanese text', () => {
  const raw = 'https://example.org/研修(a)?lang=ja#概要'
  const label = '公式資料 [PDF]'
  const text = '前文' + noteLink(label, raw) + 'と[手順](http://example.org/guide_(new))。'
  const [first, second] = [...noteLinks(text)]
  assert.equal(first.label, label)
  assert.equal(text.slice(first.start, first.end), noteLink(label, raw))
  assert.equal(first.href, new URL(raw.replace('(', '%28').replace(')', '%29')).href)
  assert.equal(second.href, 'http://example.org/guide_(new)')
  assert.equal(second.label, '手順')
})
test('notes do not turn executable, file or invalid destinations into links', () => {
  for (const url of [
    'javascript:alert(1)',
    'DATA:text/html,abc',
    'file:///tmp/demo',
    '//example.org',
    'https://',
    'https://example.org/ a',
    'https://user:password@example.org',
    'http://example.org/\nend',
  ]) {
    assert.equal(noteURL(url), undefined)
    assert.deepEqual([...noteLinks('[ページ](' + url + ')')], [])
  }
})
