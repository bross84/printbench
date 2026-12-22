import { exchangePositions, type ExchangeReader } from '@pb/mesh/parse'
export { readCadPicture } from '@pb/mesh/parse'
type Factory = (options: { locateFile: (path: string) => string }) => Promise<ExchangeReader>

// Keep native CAD parsing off the main thread and off the network until selected.
export async function readExchange(buffer: ArrayBuffer, format: 'step' | 'stp' | 'iges' | 'igs') {
  const root = '/cad/dist/'
  const url = root + 'occt.mjs'
  const { default: create }: { default: Factory } = await import(
    /* webpackIgnore: true */ /* turbopackIgnore: true */ url
  )
  const engine = await create({ locateFile: (path) => root + path })
  return exchangePositions(engine, buffer, format)
}
