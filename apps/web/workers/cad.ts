import { unzipSync } from 'fflate'

type Mesh = { attributes: { position: { array: number[] } }; index: { array: number[] } }
type Reader = (file: Uint8Array, options: null) => { success: boolean; meshes: Mesh[] }
type Factory = (options: {
  locateFile: (path: string) => string
}) => Promise<{ ReadStepFile: Reader; ReadIgesFile: Reader }>

// Keep native CAD parsing off the main thread and off the network until selected.
export async function readExchange(buffer: ArrayBuffer, format: 'step' | 'stp' | 'iges' | 'igs') {
  const root = '/cad/dist/'
  const url = root + 'occt.mjs'
  const { default: create }: { default: Factory } = await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ url
  )
  const engine = await create({ locateFile: (path) => root + path })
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
    const files = unzipSync(new Uint8Array(buffer), {
      filter: ({ name, originalSize, size }) => {
        if (!pattern.test(name) || originalSize < 24 || originalSize > remaining || size > 8 << 20)
          return false
        remaining -= originalSize
        return true
      },
    })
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
