import { sql } from 'drizzle-orm'
import type { Database } from '@pb/db'
import { CAD_EXTENSIONS } from '../library/media-types'

export const printExports = ['stl', '3mf']

export type FileMatch = {
  id: string
  filename: string
  library: string
  project: string
  path: string
  public_id: string
}

const target = sql`f.id, f.filename, m.public_id, m.name as project, m.path, l.name as library`
const present = sql`FROM model_files f JOIN models m ON m.id=f.model_id
 JOIN libraries l ON l.id=m.library_id WHERE f.missing_at IS NULL AND m.missing_at IS NULL`

export async function linkedFiles(db: Database, modelId: string) {
  return (
    await db.execute<FileMatch & { source: string; extension: string; size: string }>(sql`
 SELECT pairs.source, f.extension, f.size, ${target} FROM (
 SELECT cad_id as source, print_id as dest FROM cad_file_links
 UNION ALL SELECT print_id, cad_id FROM cad_file_links
 ) pairs JOIN model_files s ON s.id=pairs.source
 JOIN model_files f ON f.id=pairs.dest JOIN models m ON m.id=f.model_id
 JOIN libraries l ON l.id=m.library_id
 WHERE s.model_id=${modelId} AND s.missing_at IS NULL AND m.missing_at IS NULL AND f.missing_at IS NULL
 ORDER BY s.filename,l.name,m.path,f.filename`)
  ).rows
}

export async function findFileMatches(db: Database, source: string, query: string) {
  return (
    await db.execute<FileMatch>(sql`
 SELECT ${target} ${present}
 AND EXISTS (SELECT 1 FROM model_files s WHERE s.id=${source} AND s.missing_at IS NULL AND
 ((s.extension IN ${CAD_EXTENSIONS} AND f.extension IN ${printExports}) OR
 (s.extension IN ${printExports} AND f.extension IN ${CAD_EXTENSIONS})))
 AND NOT EXISTS (SELECT 1 FROM cad_file_links c WHERE
 (c.cad_id=${source} AND c.print_id=f.id) OR (c.print_id=${source} AND c.cad_id=f.id))
 AND strpos(lower(concat_ws(' ',l.name,m.name,m.path,f.filename)),lower(${query}))>0
 ORDER BY (m.id=(SELECT model_id FROM model_files WHERE id=${source})) DESC,l.name,m.path,f.filename
 LIMIT 25`)
  ).rows
}

// Validate both live endpoints in the write, regardless of which side initiated it.
export async function changeFileLink(db: Database, a: string, b: string, remove: boolean) {
  const pair = sql`SELECT c.id,p.id FROM model_files c JOIN models cm ON cm.id=c.model_id
 CROSS JOIN model_files p JOIN models pm ON pm.id=p.model_id
 WHERE ((c.id=${a} AND p.id=${b}) OR (c.id=${b} AND p.id=${a}))
 AND c.extension IN ${CAD_EXTENSIONS} AND p.extension IN ${printExports}
 AND c.missing_at IS NULL AND p.missing_at IS NULL AND cm.missing_at IS NULL AND pm.missing_at IS NULL`
  const result = await db.execute(
    remove
      ? sql`DELETE FROM cad_file_links WHERE (cad_id,print_id) IN (${pair})`
      : sql`INSERT INTO cad_file_links(cad_id,print_id) ${pair} ON CONFLICT DO NOTHING`,
  )
  return result.rowCount === 1
}
