// @covers BROWSE-004
import { readFileSync } from 'node:fs'
import { unzipSync, zipSync, strToU8 } from 'fflate'
import { expect, it } from 'vitest'
import { readSolidCraft } from './solidcraft'
import { previewItems } from '../components/viewer/preview-items'

// Saved by SolidCraft 0.68 with a single 60 x 40 x 4 mm solid.box.
const plate = readFileSync(new URL('../../../scripts/screenshots/plate.sc', import.meta.url))
function archive(edit: (parts: Record<string, Uint8Array>) => void) {
  const parts = unzipSync(plate)
  edit(parts)
  return zipSync(parts).slice().buffer
}

it('opens a native SolidCraft project in the viewer with the saved dimensions', () => {
  const [item] = previewItems([
    {
      id: 'part',
      filename: 'plate.SC',
      extension: 'SC',
      size: String(plate.length),
      category: 'model',
      thumb_state: 'pending',
      thumb_key: null,
    },
  ])
  expect(item?.mesh?.format).toBe('sc')
  const points = readSolidCraft(Uint8Array.from(plate).buffer)
  if (!(points instanceof Float32Array)) throw new Error('Expected the saved mesh')
  expect(points.length).toBe(12 * 9)
  expect([0, 1, 2].map((axis) => Math.max(...points.filter((_, i) => i % 3 === axis)))).toEqual([
    60, 40, 4,
  ])
})

it('shows a saved PNG when SolidCraft omitted the display mesh', () => {
  const image = readSolidCraft(
    archive((parts) => {
      delete parts['cache/preview.bin']
      delete parts['cache/preview.json']
    }),
  )
  expect(image).toMatchObject({ type: 'image/png', size: expect.any(Number) })
})

it('places repeated components and rejects references outside the saved mesh', () => {
  function assembly(source: number) {
    return archive((parts) => {
      const mesh = parts['cache/preview.bin']!
      const data = new Uint8Array(mesh.length + 144)
      data.set(mesh)
      data.set(strToU8('SCCOPY01'), mesh.length)
      const copy = new DataView(data.buffer, mesh.length)
      copy.setBigUint64(8, BigInt(source), true)
      for (const i of [0, 5, 10, 15]) copy.setFloat64(16 + i * 8, 1, true)
      copy.setFloat64(16 + 12 * 8, 80, true)
      parts['cache/preview.bin'] = data
      parts['cache/preview.json'] = strToU8(
        JSON.stringify({
          format: 'solidcraft-preview/2',
          meshes: [
            { offset: 0, length: mesh.length },
            { offset: mesh.length, length: 144 },
          ],
        }),
      )
    })
  }
  const points = readSolidCraft(assembly(0))
  if (!(points instanceof Float32Array)) throw new Error('Expected a mesh')
  expect(points.length).toBe(24 * 9)
  expect(Math.max(...points)).toBe(140)
  expect(() => readSolidCraft(assembly(1))).toThrow(/No readable/)
})

it('keeps invalid vertex indices and oversized display data out of the renderer', () => {
  expect(() =>
    readSolidCraft(
      archive((parts) => {
        const mesh = parts['cache/preview.bin']!
        const view = new DataView(mesh.buffer, mesh.byteOffset)
        view.setUint32(32 + Number(view.getBigUint64(8, true)) * 8, 99999, true)
      }),
    ),
  ).toThrow(/No readable/)
  expect(() =>
    readSolidCraft(
      archive((parts) => {
        parts['cache/preview.bin'] = new Uint8Array((8 << 20) + 1)
      }),
    ),
  ).toThrow(/No readable/)
})
