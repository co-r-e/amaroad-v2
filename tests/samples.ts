import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Store } from '../server/store.ts'
import type { Deck, Slide } from '../shared/schema.ts'

// Build disposable samples so tests never depend on the user's local decks.
export async function sample(store: Store, id: string) {
  const title = id === 'architecture' ? '光と余白の建築' : id === 'flux' ? 'Flux' : id
  const image = id + '.svg'
  const count = id === 'grid' ? 5 : id === 'saturn' ? 3 : 4
  const slides = Array.from({ length: count }, (_, i): Slide => {
    const slide: Slide = { id: 's' + i, layers: [] }
    if (id === 'saturn') slide.world = { kind: 'saturn', position: i, poster: image }
    else if (id === 'flux')
      slide.world = { kind: 'object', model: 'knot', x: 900, y: 450, scale: 550, ry: i * 40, poster: image }
    else if (id === 'grid')
      slide.layers.push({
        type: 'shape',
        id: 'tile-0',
        x: 100 + i * 150,
        y: 250,
        w: 130,
        h: 130,
        fill: '#ff7733',
      })
    else
      slide.layers.push({ type: 'image', id: 'photo', src: image, x: 800 - i * 100, y: 140, w: 600, h: 400 })
    slide.layers.push({
      type: 'text',
      id: 'title',
      x: 120,
      y: 88,
      w: 1300,
      size: 60,
      text: i === 4 ? '一つだけ' : title + ' {{page}}',
    })
    return slide
  })
  const data: Deck = { version: 1, title, slides }
  return store.create(title, {
    id,
    data,
    populate: (dir) =>
      writeFile(
        join(dir, image),
        '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect x="0" y="0" width="400" height="300" fill="#2957aa"/></svg>',
      ),
  })
}
