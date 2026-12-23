import { Unzip, UnzipPassThrough, unzipSync } from 'fflate'
import { decompress } from 'fzstd'

// Recent Fusion archives store even the preview PNG using ZIP method 93.
// Pass only the selected compressed bytes to the bounded Zstandard decoder.
class ZstdEntry extends UnzipPassThrough {
  static override compression = 93
}

type Mesh = { attributes: { position: { array: number[] } }; index: { array: number[] } }
type Reader = (file: Uint8Array, options: null) => { success: boolean; meshes: Mesh[] }
export type ExchangeReader = { ReadStepFile: Reader; ReadIgesFile: Reader }
export function exchangePositions(
  engine: ExchangeReader,
  buffer: ArrayBuffer,
  format: 'step' | 'stp' | 'iges' | 'igs',
) {
  const bytes = new Uint8Array(buffer)
  const result =
    format === 'step' || format === 'stp'
      ? engine.ReadStepFile(bytes, null)
      : engine.ReadIgesFile(bytes, null)
  if (!result.success || !result.meshes?.length)
    throw new Error('No displayable CAD surfaces. Try a linked STL or 3MF export.')
  const count = result.meshes.reduce((sum, m) => sum + m.index.array.length, 0)
  if (count > 9000000)
    throw new Error('This CAD preview exceeds three million triangles. Try a simpler export.')
  const out = new Float32Array(count * 3)
  let offset = 0
  for (const mesh of result.meshes) {
    const vertices = mesh.attributes.position.array
    if (mesh.index.array.length % 3) throw new Error('Invalid CAD triangles.')
    for (const index of mesh.index.array) {
      for (let axis = 0; axis < 3; axis++) {
        out[offset] = vertices[index * 3 + axis]!
        if (!Number.isFinite(out[offset++])) throw new Error('Invalid CAD coordinates.')
      }
    }
  }
  return out
}

export function readCadPicture(buffer: ArrayBuffer, format: 'f3d' | 'fcstd') {
  const pattern =
    format === 'fcstd'
      ? /^thumbnails\/thumbnail\.png$/i
      : /(?:^|\/)previews\/(?:small|medium|large|preview|thumbnail)\.png$/i
  // Only inflate named previews. Never unpack the design or its attachments.
  let remaining = 8 << 20
  try {
    const zstd = new Map<string, { size: number; originalSize: number }>()
    const files = unzipSync(new Uint8Array(buffer), {
      filter: ({ name, originalSize, size, compression }) => {
        if (!pattern.test(name) || originalSize < 24 || originalSize > remaining || size > 8 << 20)
          return false
        remaining -= originalSize
        if (compression === 93) zstd.set(name, { size, originalSize })
        return compression === 0 || compression === 8
      },
    })
    if (zstd.size) {
      const archive = new Unzip((file) => {
        const entry = zstd.get(file.name)
        if (!entry || file.compression !== 93 || entry.size > 8 << 20) return
        zstd.delete(file.name)
        const bytes = new Uint8Array(entry.size)
        let filled = 0
        file.ondata = (error, chunk, final) => {
          if (error) throw error
          bytes.set(chunk, filled)
          filled += chunk.length
          if (final && filled === bytes.length)
            files[file.name] = decompress(bytes, new Uint8Array(entry.originalSize)).slice()
        }
        file.start()
      })
      archive.register(ZstdEntry)
      archive.push(new Uint8Array(buffer), true)
    }
    let best: Uint8Array | undefined,
      area = 0
    for (const png of Object.values(files)) {
      if (png.length < 24) continue
      const v = new DataView(png.buffer, png.byteOffset, png.length)
      if (
        v.getUint32(0) !== 0x89504e47 ||
        v.getUint32(4) !== 0x0d0a1a0a ||
        v.getUint32(12) !== 0x49484452
      )
        continue
      const width = v.getUint32(16),
        height = v.getUint32(20)
      if (width <= 4096 && height <= 4096 && width * height > area) {
        best = png
        area = width * height
      }
    }
    if (best) return new Blob([best.slice()], { type: 'image/png' })
  } catch {
    // Some versions do not contain a readable ZIP preview.
  }
  throw new Error('No saved image found. Link an STL or 3MF export for an interactive view.')
}
