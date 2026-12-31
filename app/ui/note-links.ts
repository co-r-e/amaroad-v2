// Speaker notes use plain text with **emphasis** and [text](URL).
// Never pass stored text to an HTML parser or treat an arbitrary scheme as a URL.
export function noteURL(value: string) {
  const raw = value.trim()
  if (!/^https?:\/\/[^/]/i.test(raw) || /[\s\\<>]/.test(raw)) return
  try {
    const url = new URL(raw)
    if (url.username || url.password) return
    return url.href
  } catch {
    return
  }
}

export function noteLink(label: string, url: string) {
  const name = label.replace(/[\\[\]]/g, '\\$&')
  return '[' + name + '](' + url.replaceAll('(', '%28').replaceAll(')', '%29') + ')'
}

export function* noteLinks(text: string) {
  const pattern = /\[((?:[^\[\]\\\n]|\\.)+)\]\((https?:\/\/(?:[^\s()<>]|\([^\s()<>]*\))+)\)/gi
  for (const m of text.matchAll(pattern)) {
    const href = noteURL(m[2])
    if (!href) continue
    yield { start: m.index, end: m.index + m[0].length, label: m[1].replace(/\\(.)/g, '$1'), url: m[2], href }
  }
}

export function renderNote(body: HTMLElement, text: string) {
  body.replaceChildren()
  // Split emphasis separately so a link can also be inside a bold sentence.
  for (const [i, part] of text.split(/(\*\*[^*\n]+\*\*)/g).entries()) {
    const parent = i % 2 ? document.createElement('strong') : body
    if (parent !== body) body.append(parent)
    const value = i % 2 ? part.slice(2, -2) : part
    let at = 0
    for (const link of noteLinks(value)) {
      const a = document.createElement('a')
      a.href = link.href
      a.textContent = link.label
      a.title = link.href
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      parent.append(value.slice(at, link.start), a)
      at = link.end
    }
    parent.append(value.slice(at))
  }
}
