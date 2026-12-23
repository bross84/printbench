// @covers BROWSE-004
import { zstdCompressSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { readCadPicture } from './cad'
import { previewItems } from '../components/viewer/preview-items'

const png = unzipSync(
  readFileSync(new URL('../../../scripts/screenshots/plate.sc', import.meta.url)),
)['cache/thumbnail.png']!

it.each([
  ['f3d', 'Bracket[Active]/Previews/small.png'],
  ['fcstd', 'thumbnails/Thumbnail.png'],
] as const)('shows only the saved preview from a %s project', async (format, path) => {
  const project = zipSync({ [path]: png, 'other.png': new Uint8Array(128) })
  const image = readCadPicture(project.slice().buffer, format)
  expect(image.type).toBe('image/png')
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(png)
  expect(() => readCadPicture(zipSync({ 'other.png': png }).slice().buffer, format)).toThrow(
    'No saved image',
  )
})

it('extracts a Fusion preview compressed with ZIP method 93', async () => {
  const compressed = zstdCompressSync(png)
  const archive = zipSync(
    { 'FusionAssetName[Active]/Previews/small.png': compressed },
    { level: 0 },
  )
  const header = new DataView(archive.buffer)
  const central = header.getUint32(archive.length - 6, true)
  header.setUint16(8, 93, true)
  header.setUint16(central + 10, 93, true)
  header.setUint32(22, png.length, true)
  header.setUint32(central + 24, png.length, true)
  const preview = readCadPicture(archive.slice().buffer, 'f3d')
  expect(new Uint8Array(await preview.arrayBuffer())).toEqual(png)
})

it.each(['step', 'stp', 'iges', 'igs', 'f3d', 'fcstd'])(
  'opens a %s file in the signed-in viewer and uses scoped URLs on shares',
  (extension) => {
    const file = {
      id: 'part',
      filename: 'part.' + extension,
      extension,
      category: 'model',
      size: '120',
      thumb_state: 'pending',
      thumb_key: null,
    }
    expect(previewItems([file])[0]?.mesh).toMatchObject({
      format: extension,
      url: '/api/files/part/raw?inline=1',
    })
    expect(previewItems([file], null, 'token')[0]?.mesh?.url).toBe(
      '/api/share/token/files/part?inline=1',
    )
  },
)
