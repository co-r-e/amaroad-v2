import { messages } from './i18n.ts'
import { createHash } from 'node:crypto'
import {
  PDFDocument,
  PDFName,
  PDFRef,
  PDFDict,
  PDFArray,
  PDFRawStream,
  type PDFObject,
  type PDFContext,
} from 'pdf-lib'

// Chromium reuses an image across pages of one print job, but not across jobs.
// Only share byte-identical images whose entire rendering metadata also agrees,
// including soft masks and ICC profiles. Never transcode photos or rasterize text.
function signature(value: PDFObject, context: PDFContext, depth = 0): unknown {
  if (depth > 8) throw new Error('Nested image metadata')
  const child = (v: PDFObject) => signature(v, context, depth + 1)
  if (value instanceof PDFRef) {
    const resolved = context.lookup(value)
    if (!resolved) throw new Error('Missing reference')
    return child(resolved)
  }
  if (value instanceof PDFRawStream)
    return ['stream', child(value.dict), createHash('sha256').update(value.getContents()).digest('hex')]
  if (value instanceof PDFArray) return ['array', ...value.asArray().map(child)]
  if (value instanceof PDFDict) return ['dict', ...value.entries().map(([k, v]) => [k.toString(), child(v)])]
  return value.toString()
}

function rewrite(obj: PDFObject, replacements: Map<PDFRef, PDFRef>) {
  if (obj instanceof PDFRawStream) rewrite(obj.dict, replacements)
  if (obj instanceof PDFDict) {
    for (const [k, v] of obj.entries()) {
      if (v instanceof PDFRef) {
        const mapped = replacements.get(v)
        if (mapped) obj.set(k, mapped)
      } else rewrite(v, replacements)
    }
  }
  if (obj instanceof PDFArray) {
    for (let i = 0; i < obj.size(); i++) {
      const v = obj.get(i)
      if (v instanceof PDFRef) {
        const mapped = replacements.get(v)
        if (mapped) obj.set(i, mapped)
      } else rewrite(v, replacements)
    }
  }
}

export async function merger(title: string) {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  const known = new Map<string, PDFRef>()
  const context = doc.context
  return {
    async append(bytes: Uint8Array, count: number) {
      const part = await PDFDocument.load(bytes)
      if (part.getPageCount() !== count) throw new Error(messages().pageCount)
      const before = context.largestObjectNumber
      const pages = await doc.copyPages(part, part.getPageIndices())
      pages.forEach((p) => doc.addPage(p))
      const added = context.enumerateIndirectObjects().filter(([ref]) => ref.objectNumber > before)
      const duplicates = new Map<PDFRef, PDFRef>()
      for (const [ref, obj] of added) {
        if (!(obj instanceof PDFRawStream) || obj.dict.get(PDFName.of('Subtype')) !== PDFName.of('Image'))
          continue
        let key: string
        try {
          key = JSON.stringify(signature(obj, context))
        } catch {
          continue
        }
        const first = known.get(key)
        if (first) duplicates.set(ref, first)
        else known.set(key, ref)
      }
      if (!duplicates.size) return
      for (const [, value] of added) rewrite(value, duplicates)
      for (const ref of duplicates.keys()) context.delete(ref)
    },
    save: async () => Buffer.from(await doc.save()),
  }
}
