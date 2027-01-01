const migrationRoot = 'packages/db/migrations'
const journalPath = `${migrationRoot}/meta/_journal.json`
const cadKey = 'public.cad_file_links'

function requireCondition(condition, message) {
  if (!condition) throw new Error(message)
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return Object.fromEntries(keys.map((key) => [key, canonical(value[key])]))
  }
  return value
}

function equal(left, right) {
  return JSON.stringify(canonical(left)) === JSON.stringify(canonical(right))
}

function numberPrefix(index) {
  return String(index).padStart(4, '0')
}

function snapshotPath(index) {
  return `${migrationRoot}/meta/${numberPrefix(index)}_snapshot.json`
}

function migrationPath(entry) {
  return `${migrationRoot}/${entry.tag}.sql`
}

function validateJournal(journal, name) {
  requireCondition(journal.dialect === 'postgresql', `${name}: unexpected database dialect`)
  requireCondition(
    Array.isArray(journal.entries) && journal.entries.length > 0,
    `${name}: empty journal`,
  )
  let last = -1
  for (const [index, entry] of journal.entries.entries()) {
    requireCondition(
      entry.idx === index &&
        entry.tag.startsWith(`${numberPrefix(index)}_`) &&
        /^[0-9]{4}_[a-z0-9_]+$/.test(entry.tag) &&
        Number.isSafeInteger(entry.when) &&
        entry.when > last,
      `${name}: unexpected numbering or timestamp at ${entry.tag}`,
    )
    last = entry.when
  }
}

function withoutSnapshotIds(snapshot) {
  const { id: _id, prevId: _prevId, ...schema } = snapshot
  return schema
}

// Preserve the fork history and append new SQL byte-for-byte; reject unknown schema differences.
export function planMigrations({ fork, upstream, base, read, changedPaths }) {
  const readJson = (ref, path) => JSON.parse(read(ref, path))
  const old = readJson(fork, journalPath)
  const next = readJson(upstream, journalPath)
  const common = readJson(base, journalPath)
  validateJournal(old, 'fork')
  validateJournal(next, 'upstream')
  validateJournal(common, 'merge base')
  requireCondition(
    old.version === next.version && common.version === next.version,
    'Drizzle journal version changed; review migrations manually.',
  )

  const byTime = new Map(old.entries.map((entry) => [entry.when, entry]))
  const upstreamByTime = new Map(next.entries.map((entry) => [entry.when, entry]))
  for (const entry of common.entries) {
    requireCondition(
      equal(entry, upstreamByTime.get(entry.when)) && byTime.has(entry.when),
      `Upstream changed or removed an already merged migration: ${entry.tag}`,
    )
  }

  const pending = []
  let seenPending = false
  for (const entry of next.entries) {
    const existing = byTime.get(entry.when)
    if (!existing) {
      pending.push(entry)
      seenPending = true
      continue
    }
    requireCondition(!seenPending, `New migration precedes an applied migration: ${entry.tag}`)
    requireCondition(
      existing.tag.slice(4) === entry.tag.slice(4) &&
        existing.version === entry.version &&
        existing.breakpoints === entry.breakpoints &&
        read(fork, migrationPath(existing)) === read(upstream, migrationPath(entry)),
      `Previously applied SQL or metadata differs: ${entry.tag}`,
    )
  }

  const permittedPaths = new Set(
    pending.length
      ? [
          journalPath,
          ...pending.flatMap((entry) => [migrationPath(entry), snapshotPath(entry.idx)]),
        ]
      : [],
  )
  requireCondition(
    changedPaths.every((path) => permittedPaths.has(path)),
    'Upstream changed a historical migration or added an unexpected migration file. Review manually.',
  )
  if (!pending.length) return { writes: [], count: 0 }

  const lastFork = old.entries.at(-1)
  const lastUpstream = next.entries[pending[0].idx - 1]
  requireCondition(
    lastUpstream && pending[0].when > lastFork.when,
    'New migrations are not later than the fork history.',
  )

  const forkSnapshot = readJson(fork, snapshotPath(lastFork.idx))
  const previousUpstreamSnapshot = readJson(upstream, snapshotPath(lastUpstream.idx))
  const cadTable = forkSnapshot.tables[cadKey]
  requireCondition(
    cadTable && !previousUpstreamSnapshot.tables[cadKey],
    'CAD table divergence changed; review manually.',
  )
  const forkSchema = withoutSnapshotIds({
    ...forkSnapshot,
    tables: { ...forkSnapshot.tables },
  })
  delete forkSchema.tables[cadKey]
  requireCondition(
    equal(forkSchema, withoutSnapshotIds(previousUpstreamSnapshot)),
    'Fork has schema differences beyond the known CAD table; review manually.',
  )
  requireCondition(
    previousUpstreamSnapshot.tables['public.model_files']?.columns?.id?.type === 'uuid',
    'Model file ID changed; CAD foreign keys need manual review.',
  )

  const entries = [...old.entries]
  const writes = []
  let previousForkId = forkSnapshot.id
  let previousUpstreamId = previousUpstreamSnapshot.id
  for (const entry of pending) {
    const index = entries.length
    const renamed = { ...entry, idx: index, tag: `${numberPrefix(index)}${entry.tag.slice(4)}` }
    const snapshot = readJson(upstream, snapshotPath(entry.idx))
    requireCondition(
      snapshot.prevId === previousUpstreamId &&
        !snapshot.tables[cadKey] &&
        snapshot.tables['public.model_files']?.columns?.id?.type === 'uuid',
      `Unexpected snapshot chain or CAD schema conflict at migration ${entry.tag}`,
    )
    previousUpstreamId = snapshot.id
    snapshot.prevId = previousForkId
    previousForkId = snapshot.id
    snapshot.tables[cadKey] = cadTable
    writes.push(
      [migrationPath(renamed), read(upstream, migrationPath(entry))],
      [snapshotPath(index), `${JSON.stringify(snapshot, null, 2)}\n`],
    )
    entries.push(renamed)
  }
  writes.push([journalPath, `${JSON.stringify({ ...old, entries }, null, 2)}\n`])
  return { writes, count: pending.length }
}
