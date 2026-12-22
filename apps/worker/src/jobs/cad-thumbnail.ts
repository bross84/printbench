import { Worker } from 'node:worker_threads'
import { collectBounded, renderCadPreview, type StreamSource } from '@pb/mesh'
import { readCadPicture, readSolidCraft } from '@pb/mesh/parse'

// Termination releases the CAD kernel's WASM heap after each job. A slow
// import must not prevent the worker from renewing queue leases.
function convert(buffer: ArrayBuffer, extension: string) {
  return new Promise<Float32Array>((resolve, reject) => {
    const worker = new Worker(new URL('./cad-exchange.mjs', import.meta.url), {
      workerData: { buffer, extension },
      transferList: [buffer],
      resourceLimits: { maxOldGenerationSizeMb: 384 },
    })
    const timeout = setTimeout(() => {
      reject(new Error('CAD conversion timed out'))
      void worker.terminate()
    }, 60000)
    worker.once('message', (positions: Float32Array) => {
      resolve(positions)
      void worker.terminate()
    })
    worker.once('error', reject)
    worker.once('exit', () => {
      clearTimeout(timeout)
      reject(new Error('CAD conversion stopped before returning a mesh'))
    })
  })
}

export async function cadThumbnail(
  extension: string,
  source: StreamSource,
  byteLength: number | undefined,
  size: number,
) {
  const bytes = await collectBounded(source, 64 * 1024 * 1024, 'unknown', { byteLength })
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.length,
  ) as ArrayBuffer
  const display =
    extension === 'sc'
      ? readSolidCraft(buffer)
      : extension === 'fcstd' || extension === 'f3d'
        ? readCadPicture(buffer, extension)
        : await convert(buffer, extension)
  return renderCadPreview(display, size)
}
