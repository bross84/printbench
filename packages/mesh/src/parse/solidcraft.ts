import { unzipSync } from 'fflate'

// SolidCraft's optional display cache, not the parametric document or kernel data.
// https://github.com/tangency-labs/solidcraft/blob/main/docs/design-container.md
const maxBytes = 8 << 20
const limits = new Map([
  ['container.json', 65536],
  ['cache/preview.json', 65536],
  ['cache/preview.bin', maxBytes],
  ['cache/thumbnail.png', 2 << 20],
])
const decoder = new TextDecoder()
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid SolidCraft preview')
}

function count(view: DataView, offset: number) {
  const n = Number(view.getBigUint64(offset, true))
  check(n <= maxBytes)
  return n
}

function point(value: number) {
  check(Math.abs(value) <= 1e9)
  return value
}

function readBodies(metadata: Uint8Array, data: Uint8Array) {
  const { format, meshes } = JSON.parse(decoder.decode(metadata))
  check(format === 'solidcraft-preview/1' || format === 'solidcraft-preview/2')
  check(Array.isArray(meshes) && meshes.length > 0 && meshes.length <= 1024)
  const full: ({ positions: Float32Array; bytes: number } | null)[] = []
  const output = new Float32Array(100000 * 9)
  let used = 0,
    end = 0,
    expanded = 0
  for (const { offset, length } of meshes) {
    check(offset === end && Number.isSafeInteger(length) && length >= 24)
    end += length
    check(end <= data.length)
    const view = new DataView(data.buffer, data.byteOffset + offset, length)
    const tag = decoder.decode(data.subarray(offset, offset + 8))
    if (tag === 'SCCOPY01') {
      check(format === 'solidcraft-preview/2' && length === 144)
      const source = full[count(view, 8)]
      check(source && used + source.positions.length <= output.length)
      expanded += source.bytes
      check(expanded <= maxBytes)
      // SolidCraft stores row vectors. Translation is the last row.
      const m = Array.from({ length: 16 }, (_, i) => view.getFloat64(16 + i * 8, true))
      check(m.every(Number.isFinite))
      const p = source.positions
      for (let i = 0; i < p.length; i += 3) {
        for (let j = 0; j < 3; j++) {
          output[used++] = point(
            p[i]! * m[j]! + p[i + 1]! * m[j + 4]! + p[i + 2]! * m[j + 8]! + m[j + 12]!,
          )
        }
      }
      full.push(null)
      continue
    }
    check(tag === 'SCMESH01' || tag === 'SCMESH02')
    expanded += length
    check(expanded <= maxBytes)
    const header = tag === 'SCMESH02' ? 32 : 24
    const coords = count(view, 8),
      indices = count(view, 16)
    const normals = header === 32 ? count(view, 24) : 0
    const indexStart = header + coords * 8
    check(coords % 3 === 0 && indices % 3 === 0 && used + indices * 3 <= output.length)
    check(
      (normals === 0 || normals === indices * 3) &&
        indexStart + indices * 4 + normals * 8 === length,
    )
    // The viewer recomputes face normals for every supported format.
    const start = used
    for (let i = 0; i < indices; i++) {
      const vertex = view.getUint32(indexStart + i * 4, true)
      check(vertex < coords / 3)
      for (let axis = 0; axis < 3; axis++)
        output[used++] = point(view.getFloat64(header + vertex * 24 + axis * 8, true))
    }
    full.push({ positions: output.subarray(start, used), bytes: length })
  }
  check(end === data.length && used > 0)
  return output.slice(0, used)
}

export function readSolidCraft(buffer: ArrayBuffer): Float32Array | Blob {
  try {
    const seen = new Set<string>()
    const files = unzipSync(new Uint8Array(buffer), {
      filter: ({ name, originalSize, size }) => {
        const limit = limits.get(name)
        if (!limit) return false
        check(!seen.has(name) && originalSize > 0 && originalSize <= limit && size <= limit + 65536)
        seen.add(name)
        return true
      },
    })
    check(JSON.parse(decoder.decode(files['container.json'])).format === 'solidcraft-container/1')
    const manifest = files['cache/preview.json'],
      data = files['cache/preview.bin']
    if (manifest && data) return readBodies(manifest, data)
    const png = files['cache/thumbnail.png']
    if (png && png.length >= 24) {
      const view = new DataView(png.buffer, png.byteOffset, png.length)
      check(view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a)
      check(view.getUint32(16) <= 2048 && view.getUint32(20) <= 2048)
      return new Blob([png.slice()], { type: 'image/png' })
    }
  } catch {
    // Older JSON designs and malformed caches are still downloadable.
  }
  throw new Error(
    'No readable SolidCraft preview. Save again in SolidCraft with the part visible, or link an STL or 3MF export.',
  )
}
