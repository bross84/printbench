import { URL } from 'node:url'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

// Serve the Emscripten runtime from this installation, including in standalone Docker builds.
const source = dirname(createRequire(import.meta.url).resolve('occt-import-js'))
const out = new URL('./public/cad/dist/', import.meta.url)
await mkdir(out, { recursive: true })
for (const file of ['occt-import-js.wasm', 'license.occt.txt', 'license.occt-import-js.txt']) {
  await copyFile(join(source, file), new URL(file, out))
}
const runtime = await readFile(join(source, 'occt-import-js.js'), 'utf8')
await writeFile(new URL('occt.mjs', out), runtime + '\nexport default occtimportjs;\n')
