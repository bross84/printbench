import { parentPort, workerData } from 'node:worker_threads'
import { tsImport } from 'tsx/esm/api'
import createEngine from 'occt-import-js'

const { exchangePositions } = await tsImport('@pb/mesh/parse', import.meta.url)
const positions = exchangePositions(await createEngine(), workerData.buffer, workerData.extension)
parentPort.postMessage(positions, [positions.buffer])
