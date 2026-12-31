import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib'
import { merger } from '../server/merge.ts'

async function onePixel(maskValue: number) {
  const source = await PDFDocument.create()
  const { context } = source
  const sheet = source.addPage([1152, 648])
  const image = { Type: 'XObject', Subtype: 'Image', Width: 1, Height: 1, BitsPerComponent: 8 }
  const mask = context.register(
    context.stream(Uint8Array.of(maskValue), { ...image, ColorSpace: 'DeviceGray' }),
  )
  const object = context.register(
    context.stream(Uint8Array.of(0, 42, 255), { ...image, ColorSpace: 'DeviceRGB', SMask: mask }),
  )
  sheet.node.set(PDFName.of('Resources'), context.obj({ XObject: { Photo: object } }))
  return source.save()
}

test('PDF batches share identical images and preserve distinct alpha masks', async () => {
  const doc = await merger('透明度')
  for (const alpha of [128, 128, 255]) await doc.append(await onePixel(alpha), 1)
  const result = await PDFDocument.load(await doc.save())
  const refs = result.getPages().map((page) => {
    const resources = page.node.lookup(PDFName.of('Resources'), PDFDict)
    return resources.lookup(PDFName.of('XObject'), PDFDict).get(PDFName.of('Photo'))!
  })
  assert.equal(refs[0], refs[1])
  assert.notEqual(refs[0], refs[2])
  const values = refs.map(
    (ref) =>
      result.context.lookup(ref, PDFStream).dict.lookup(PDFName.of('SMask'), PDFStream).getContents()[0],
  )
  assert.deepEqual(values, [128, 128, 255])
})
