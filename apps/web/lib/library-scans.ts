import { sql } from 'drizzle-orm'
import type { Database } from '@pb/db'
import { CAD_THUMBNAIL_EXTENSIONS } from '@pb/core'
import { activityJobs, JOB } from '@pb/jobs'
import type { Db } from 'pg-boss'

type Summary = {
  libraryId: string
  id: string | null
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'aborted' | null
  mode: string | null
  started: number | null
  finished: number | null
  files: number
  added: number
  updated: number
  missing: number
  reason: string | null
  pending: number
  failed: number
}

export async function libraryScans(db: Database, queue: Db): Promise<Summary[]> {
  const jobs = (await activityJobs(queue)).filter((j) => j.name === JOB.libraryScan)
  const { rows } = await db.execute<Summary>(sql`
    WITH previews AS (
      SELECT m.library_id,
        count(*) FILTER (WHERE f.thumb_state = 'pending')::int AS pending,
        count(*) FILTER (WHERE f.thumb_state = 'failed')::int AS failed
      FROM models m JOIN model_files f ON f.model_id = m.id
      WHERE m.missing_at IS NULL AND f.missing_at IS NULL
        AND (f.previewable OR f.extension IN ${CAD_THUMBNAIL_EXTENSIONS})
        AND f.thumb_state IN ('pending', 'failed')
      GROUP BY m.library_id
    )
    SELECT l.id AS "libraryId", r.id, r.status, r.mode,
      (extract(epoch FROM r.started_at)*1000)::float8 AS started,
      (extract(epoch FROM r.finished_at)*1000)::float8 AS finished,
      r.files_seen AS files, r.models_created AS added, r.models_updated AS updated,
      r.models_missing AS missing, coalesce(r.abort_reason, left(r.errors->0->>'reason',300)) AS reason,
      coalesce(p.pending,0) AS pending, coalesce(p.failed,0) AS failed
    FROM libraries l LEFT JOIN previews p ON p.library_id = l.id
    LEFT JOIN LATERAL (
      SELECT * FROM scan_runs WHERE library_id = l.id ORDER BY started_at DESC LIMIT 1
    ) r ON true
  `)
  for (const row of rows) {
    const scans = jobs.filter((j) => j.libraryId === row.libraryId)
    const active = scans.find((j) => j.state === 'active')
    if (
      active &&
      (!row.started || row.started < Number(new Date(active.startedOn ?? active.createdOn)))
    ) {
      row.status = 'running'
      row.files = row.added = row.updated = 0
      row.finished = null
    } else if (!active && scans.some((j) => j.state === 'created' || j.state === 'retry')) {
      row.status = 'queued'
    } else if (
      !active &&
      scans.some(
        (j) =>
          (j.state === 'failed' || j.state === 'cancelled') &&
          Number(new Date(j.completedOn ?? j.createdOn)) > (row.finished ?? row.started ?? 0),
      ) &&
      row.status !== 'failed'
    ) {
      row.status = 'failed'
      row.reason = 'The worker stopped or the scan was cancelled. Check the worker logs.'
    }
  }
  return rows
}
export type LibraryScan = Summary
