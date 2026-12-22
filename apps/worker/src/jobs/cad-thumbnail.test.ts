// @covers BROWSE-004
import { createReadStream } from 'node:fs'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { unzipSync, zipSync } from 'fflate'
import sharp from 'sharp'
import { expect, it } from 'vitest'
import { cadThumbnail } from './cad-thumbnail'

const plate = new URL('../../../../scripts/screenshots/plate.sc', import.meta.url)
const step = new URL('./plate.step', plate)

it('renders the same plate from STEP surfaces and the SolidCraft display cache', async () => {
  const fromStep = await cadThumbnail('step', () => createReadStream(step), undefined, 256)
  const fromSc = await cadThumbnail('sc', () => createReadStream(plate), undefined, 256)
  for (const data of [fromStep, fromSc]) {
    expect(await sharp(data).metadata()).toMatchObject({ format: 'webp', width: 256, height: 256 })
    const { channels } = await sharp(data).stats()
    expect(channels[3]?.min).toBe(0)
    expect(channels[3]?.max).toBe(255)
  }
}, 15000)

it.each([
  ['f3d', 'FusionAssetName[Active]/Previews/small.png'],
  ['fcstd', 'thumbnails/Thumbnail.png'],
])('saves a grid thumbnail from a %s archive', async (extension, path) => {
  const png = unzipSync(readFileSync(plate))['cache/thumbnail.png']!
  const bytes = zipSync({ [path!]: png })
  const image = await cadThumbnail(extension!, () => Readable.from([bytes]), bytes.length, 256)
  expect(await sharp(image).metadata()).toMatchObject({ format: 'webp', width: 256, height: 192 })
})
