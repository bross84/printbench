import { randomUUID, createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { resolvePhotoDataDir } from '../previews/photo-store'
import type { LocalAdapter } from '../storage/local-adapter'

const retention = 30 * 86400000
const validId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

interface Entry {
  id: string
  libraryId: string
  root: string
  name: string
  paths: string[]
  expires: number
}

async function digest(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

export class RecycleBin {
  private readonly root: string
  constructor(dataDir = process.env.DATA_DIR) {
    this.root = path.join(resolvePhotoDataDir(dataDir), 'recycle-bin')
  }

  // Save every file and the manifest before unlinking any original.
  // Publish for restore only after the deletion loop has finished.
  async save(storage: LocalAdapter, name: string, paths: string[]) {
    const id = randomUUID()
    const dir = path.join(this.root, id)
    await mkdir(dir, { recursive: true, mode: 0o700 })
    try {
      const removals = []
      for (const [i, file] of paths.entries()) {
        removals.push(await storage.snapshotFile(file, path.join(dir, String(i))))
      }
      const entry: Entry = {
        id,
        libraryId: storage.library.id,
        root: storage.library.path!,
        name,
        paths,
        expires: Date.now() + retention,
      }
      await writeFile(path.join(dir, 'pending'), JSON.stringify(entry))
      return {
        removals,
        publish: () => rename(path.join(dir, 'pending'), path.join(dir, 'entry.json')),
      }
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      throw error
    }
  }

  private async read(id: string): Promise<Entry> {
    if (!validId.test(id)) throw new Error('Invalid recycle bin ID')
    const dir = path.join(this.root, id)
    const raw = await readFile(path.join(dir, 'entry.json'), 'utf8').catch(async (error) => {
      if (error.code !== 'ENOENT') throw error
      // A crash mid-deletion can leave a complete, unpublished snapshot.
      const pending = await readFile(path.join(dir, 'pending'), 'utf8')
      if (JSON.parse(pending).expires - retention > Date.now() - 3600000) throw error
      return pending
    })
    const entry: Entry = JSON.parse(raw)
    if (entry.id !== id || !Number.isFinite(entry.expires) || !Array.isArray(entry.paths))
      throw new Error('Invalid recycle bin entry')
    return entry
  }

  private async entries() {
    const ids = await readdir(this.root).catch((error) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    const entries: Entry[] = []
    for (const id of ids) {
      if (!validId.test(id)) continue
      try {
        entries.push(await this.read(id))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
          console.error('[recycle bin]', error)
      }
    }
    return entries
  }

  async list() {
    return (await this.entries())
      .filter((entry) => entry.expires > Date.now())
      .sort((a, b) => b.expires - a.expires)
  }

  async restore(id: string, storage: LocalAdapter) {
    const entry = await this.read(id)
    if (
      entry.libraryId !== storage.library.id ||
      entry.root !== storage.library.path ||
      entry.expires <= Date.now()
    )
      throw new Error('Original library unavailable or entry expired')
    const dir = path.join(this.root, id)
    for (const [i, file] of entry.paths.entries()) {
      const source = path.join(dir, String(i))
      try {
        await storage.restoreFile(file, source)
      } catch (error) {
        // Retrying after a partial restore must never overwrite a newer file.
        if (
          (error as NodeJS.ErrnoException).code !== 'EEXIST' ||
          (await digest(source)) !== (await digest(await storage.existingFilePath(file)))
        )
          throw error
      }
    }
    await rm(dir, { recursive: true, force: true })
  }

  async purgeExpired(now = Date.now()) {
    for (const entry of await this.entries()) {
      if (entry.expires <= now)
        await rm(path.join(this.root, entry.id), { recursive: true, force: true })
    }
  }
}
