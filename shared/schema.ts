import { z } from 'zod'

export const idPattern = /^[a-z0-9][a-z0-9_-]{0,79}$/
export const assetPattern = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\/:?#%\x00-\x1f.][^\\:?#%\x00-\x1f]*$/u
export const mediaTypes: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  glb: 'model/gltf-binary',
  motion: 'application/vnd.amaroad.motion',
}
export function assetType(path: string) {
  const ext = path.split('.').pop()?.toLowerCase() || ''
  if (
    !Object.hasOwn(mediaTypes, ext) ||
    !assetPattern.test(path) ||
    /[\uD800-\uDFFF]/u.test(path) ||
    path.split('/').some((s) => !s || s.startsWith('.'))
  )
    return
  return mediaTypes[ext]
}
export const validation = {
  color: 'Use #RGB, #RRGGBB or #RRGGBBAA.',
  image: 'Select an image in assets/.',
  motion: 'Select a registered .motion asset.',
  title: 'Enter a title.',
  unicode: 'The title contains invalid Unicode.',
  slideId: 'Duplicate slide ID',
  layerId: 'Duplicate layer ID',
  final: 'Use the original layout and poster for the last step.',
  intermediate: 'Each intermediate motion step needs a poster.',
  empty: 'Nothing to show in this step.',
  camera: '3D steps require a GLB with a camera.',
  unknownLayer: 'Unknown layer',
  duplicate: 'Duplicate step target',
}

const color = z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/, validation.color)
const id = z.string().min(1).max(128)
const num = z.number().min(-100000).max(100000)
const size = z.number().min(0).max(100000)
const duration = z.number().int().min(0).max(30000)
const asset = z.string().max(512).regex(assetPattern)
const image = asset.refine((v) => assetType(v)?.startsWith('image/'), validation.image)
const base = {
  id: id.optional(),
  x: num,
  y: num,
  w: size,
  h: size.optional(),
  opacity: z.number().min(0).max(1).optional(),
  rotate: num.optional(),
  radius: size.optional(),
  enter: z.enum(['fade', 'rise', 'zoom', 'left', 'right', 'none']).optional(),
  delay: duration.optional(),
}
const media = {
  ...base,
  h: size,
  fit: z.enum(['cover', 'contain', 'fill']).optional(),
  alt: z.string().optional(),
  focusX: z.number().min(0).max(100).optional(),
  focusY: z.number().min(0).max(100).optional(),
}
const layerSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...base,
    type: z.literal('text'),
    text: z.string().max(20000),
    size: z.number().positive().max(3200),
    color: color.optional(),
    font: z.enum(['sans', 'serif', 'display', 'mono']).optional(),
    weight: z.number().int().min(100).max(1000).optional(),
    italic: z.boolean().optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
    tracking: num.optional(),
    leading: z.number().positive().max(8).optional(),
  }),
  z.strictObject({
    ...base,
    h: size,
    type: z.literal('shape'),
    fill: color.optional(),
    stroke: color.optional(),
    strokeWidth: size.optional(),
    shape: z.enum(['rect', 'ellipse']).optional(),
  }),
  z.strictObject({ ...media, type: z.literal('image'), src: image, behind: z.boolean().optional() }),
  z.strictObject({
    ...media,
    type: z.literal('video'),
    src: asset.refine((v) => assetType(v)?.startsWith('video/')),
    poster: image,
    loop: z.boolean().optional(),
  }),
])
const worldSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('motion'),
    src: asset.refine((v) => assetType(v) === mediaTypes.motion, validation.motion),
    scene: z.number().int().positive(),
    poster: image,
  }),
  z.strictObject({ kind: z.literal('saturn'), position: z.number().min(0).max(2), poster: image }),
  z.strictObject({
    kind: z.literal('camera'),
    src: asset.refine((v) => assetType(v) === 'model/gltf-binary'),
    time: z.number().nonnegative(),
    idleTo: z.number().nonnegative().optional(),
    poster: image.optional(),
  }),
  z.strictObject({
    kind: z.literal('object'),
    model: z.enum(['knot', 'torus', 'sphere', 'icosahedron']).optional(),
    src: asset.refine((v) => assetType(v) === 'model/gltf-binary').optional(),
    poster: image.optional(),
    x: num,
    y: num,
    scale: size,
    rx: num.optional(),
    ry: num.optional(),
    rz: num.optional(),
    spin: num.optional(),
    color: color.optional(),
    metalness: z.number().min(0).max(1).optional(),
    roughness: z.number().min(0).max(1).optional(),
  }),
])
const stepSchema = z.strictObject({
  layers: z.array(id).optional(),
  onlyLayers: z.array(id).optional(),
  nodes: z.array(id).optional(),
  poster: image.optional(),
  duration: duration.optional(),
  view: z.strictObject({ x: num, y: num, scale: z.number().positive().max(10) }).optional(),
})
const slideSchema = z.strictObject({
  id: id.optional(),
  name: z.string().max(300).optional(),
  background: color.optional(),
  duration: duration.optional(),
  world: worldSchema.optional(),
  layers: z.array(layerSchema),
  steps: z.array(stepSchema).min(2).optional(),
})
export const titleSchema = z
  .string()
  .trim()
  .min(1, validation.title)
  .max(120)
  .regex(/^[^\x00-\x1f]+$/)
  .refine((s) => !/[\uD800-\uDFFF]/u.test(s), validation.unicode)
export const deckSchema = z
  .strictObject({
    $schema: z.string().optional(),
    version: z.literal(1),
    title: titleSchema,
    background: color.optional(),
    foreground: color.optional(),
    duration: duration.optional(),
    slides: z.array(slideSchema).min(1),
  })
  .superRefine((deck, ctx) => {
    const ids = new Set<string>()
    deck.slides.forEach((slide, i) => {
      if (slide.id && ids.has(slide.id))
        ctx.addIssue({ code: 'custom', path: ['slides', i, 'id'], message: validation.slideId })
      if (slide.id) ids.add(slide.id)
      const layers = new Set<string>()
      slide.layers.forEach((layer, j) => {
        if (layer.id && layers.has(layer.id))
          ctx.addIssue({
            code: 'custom',
            path: ['slides', i, 'layers', j, 'id'],
            message: validation.layerId,
          })
        if (layer.id) layers.add(layer.id)
      })
      if (!slide.steps) return
      const motion = slide.world?.kind === 'motion'
      const last = slide.steps.length - 1
      const used = { layers: new Set<string>(), nodes: new Set<string>() }
      slide.steps.forEach((step, j) => {
        const path = ['slides', i, 'steps', j]
        if (j === last && (step.view || step.poster))
          ctx.addIssue({
            code: 'custom',
            path,
            message: validation.final,
          })
        if (motion && j < last && !step.poster)
          ctx.addIssue({ code: 'custom', path, message: validation.intermediate })
        if (j && !motion && !step.layers?.length && !step.onlyLayers?.length && !step.nodes?.length)
          ctx.addIssue({ code: 'custom', path, message: validation.empty })
        if ((step.nodes?.length || (step.poster && !motion)) && slide.world?.kind !== 'camera')
          ctx.addIssue({ code: 'custom', path, message: validation.camera })
        for (const field of ['layers', 'onlyLayers', 'nodes'] as const) {
          const seen = field === 'nodes' ? used.nodes : used.layers
          for (const name of step[field] ?? []) {
            if (field !== 'nodes' && !layers.has(name))
              ctx.addIssue({ code: 'custom', path, message: validation.unknownLayer + ' — ' + name })
            if (seen.has(name))
              ctx.addIssue({ code: 'custom', path, message: validation.duplicate + ' — ' + name })
            seen.add(name)
          }
        }
      })
    })
  })
export type Deck = z.infer<typeof deckSchema>
export type Slide = Deck['slides'][number]
export type Layer = Slide['layers'][number]
export type World = NonNullable<Slide['world']>
export type RecordInfo = { id: string; modified: number; revision: string }
export type DocumentData = RecordInfo & { deck: Deck }
export type Summary = RecordInfo & {
  title: string
  count: number
  cover: Slide
  background?: string
  foreground?: string
}
export type Library = { items: Summary[]; issues: { id: string; message: string }[] }

export function slideAssets(slide: Slide) {
  const paths = new Set<string>()
  for (const step of slide.steps ?? []) if (step.poster) paths.add(step.poster)
  if (slide.world?.poster) paths.add(slide.world.poster)
  if (slide.world && 'src' in slide.world && slide.world.src) paths.add(slide.world.src)
  for (const layer of slide.layers) {
    if (layer.type === 'image' || layer.type === 'video') paths.add(layer.src)
    if (layer.type === 'video') paths.add(layer.poster)
  }
  return paths
}
