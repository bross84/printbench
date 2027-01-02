/**
 * Reading models: the browse list and everything the model page shows about one.
 *
 * These queries used to live in the pages that render them. They are here so
 * the web UI and the public API read a model the same way. Rows keep their
 * database column names; presentation is the caller's job.
 */

import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { schema, type Database } from '@pb/db'
import { CAD_EXTENSIONS, CAD_THUMBNAIL_EXTENSIONS } from '../library/media-types'
import { quickSearch } from '../search/search-service'
import { listRemixSources, listRemixesOf, type RemixSource } from './remix-service'
import { modelFormatSql, modelGeometrySql, modelThumbnailSql } from './model-format'

export type ModelListRow = {
  id: string
  public_id: string
  library_id: string
  creator_id: string | null
  name: string
  path: string
  file_count: number
  total_size: string
  library_name: string
  is_package: boolean
  cad_file_id?: string | null
  preview_extension: string | null
  /** The photo someone chose as the thumbnail. It beats both files below. */
  preview_photo_id: string | null
  preview_image_file_id: string | null
  thumb_file_id: string | null
  thumb_key: string | null
  bbox_x: string | null
  bbox_y: string | null
  bbox_z: string | null
}

export interface ModelListPage {
  rows: ModelListRow[]
  /** True when another page follows the last row. */
  hasMore: boolean
  /** Models present in all libraries, ignoring the cursor. */
  total: number
}

/** Narrows the model list. Each is optional; together they must all match. */
export interface ModelListFilter {
  section?: 'cad' | 'models'
  cadExtension?: string
  libraryId?: string
  creatorId?: string
  tagId?: string
  collectionId?: string
  projectId?: string
}

/**
 * One page of present models, ordered by name.
 *
 * Keyset pagination on (name, id) rather than OFFSET. OFFSET degrades
 * linearly: page 200 of a 10,000-model library makes Postgres walk 9,600 rows
 * it will throw away. A keyset seek is the same cost on page 200 as on page 1,
 * and the partial index on (library_id, name, id) covers it.
 */
export async function listModelPage(
  db: Database,
  options: { after?: { name: string; id: string }; limit: number; filter?: ModelListFilter },
): Promise<ModelListPage> {
  const { after, limit, filter = {} } = options
  // Keep packages and projects with only supporting files in Models. A mixed
  // project has one identity and is reachable from either browse section.
  const extensions =
    filter.section === 'cad' && filter.cadExtension && CAD_EXTENSIONS.includes(filter.cadExtension)
      ? [filter.cadExtension]
      : CAD_EXTENSIONS
  const isCad = filter.section === 'cad'
  const cadFiles = sql`FROM model_files cf
    WHERE cf.model_id = m.id AND cf.missing_at IS NULL
      AND cf.extension IN ${extensions}`
  const cad = sql`EXISTS (SELECT 1 ${cadFiles})`
  // A mixed project's print cover, dimensions and totals describe its exports.
  // Choose one matching source for the CAD card and count only matching CAD files.
  const cardFields = isCad
    ? sql`
    source.file_count,source.total_size,source.extension AS preview_extension,
    source.id AS cad_file_id, NULL::uuid AS preview_photo_id,
    CASE WHEN source.thumb_state='ok' THEN source.id END AS thumb_file_id,
    source.thumb_key, NULL AS bbox_x,NULL AS bbox_y,NULL AS bbox_z,
    CASE WHEN source.thumb_state <> 'ok' AND f.category='image' THEN f.id END AS preview_image_file_id`
    : sql`m.file_count,m.total_size,cover.id AS preview_photo_id,
    ${modelFormatSql(sql`m.id`, sql`m.preview_file_id`)} AS preview_extension,
    thumb.id AS thumb_file_id,thumb.thumb_key,geometry.bbox_x,geometry.bbox_y,geometry.bbox_z,
    CASE WHEN f.category='image' THEN f.id END AS preview_image_file_id`
  const cardJoins = isCad
    ? sql`JOIN LATERAL (
    SELECT cf.id,cf.extension,cf.thumb_key,cf.thumb_state,
      (count(*) OVER ())::int AS file_count, sum(cf.size) OVER () AS total_size
    ${cadFiles}
    ORDER BY (cf.thumb_state='ok') DESC,(cf.extension IN ${CAD_THUMBNAIL_EXTENSIONS}) DESC,
      cf.size DESC,cf.filename COLLATE "C",cf.id LIMIT 1
    ) source ON true`
    : sql`LEFT JOIN LATERAL (${modelGeometrySql(sql`m.id`, sql`m.preview_file_id`)}) geometry ON true
    LEFT JOIN LATERAL (${modelThumbnailSql(sql`m.id`, sql`m.preview_file_id`)}) thumb ON true
    LEFT JOIN model_photos cover ON cover.model_id = m.id AND cover.is_cover`
  const printable = sql`EXISTS (SELECT 1 FROM model_files pf
    WHERE pf.model_id = m.id AND pf.missing_at IS NULL
      AND pf.category IN ('model', 'slicer') AND pf.extension NOT IN ${CAD_EXTENSIONS})`
  const filters = sql.join(
    [
      filter.section === 'cad'
        ? sql`AND ${cad}`
        : filter.section === 'models'
          ? sql`AND (NOT ${cad} OR ${printable})`
          : sql``,
      filter.libraryId ? sql`AND m.library_id = ${filter.libraryId}` : sql``,
      filter.creatorId ? sql`AND m.creator_id = ${filter.creatorId}` : sql``,
      filter.tagId
        ? sql`AND EXISTS (SELECT 1 FROM model_tags mt WHERE mt.model_id = m.id AND mt.tag_id = ${filter.tagId})`
        : sql``,
      filter.collectionId
        ? sql`AND EXISTS (SELECT 1 FROM collection_models cm WHERE cm.model_id = m.id AND cm.collection_id = ${filter.collectionId})`
        : sql``,
      filter.projectId
        ? sql`AND EXISTS (SELECT 1 FROM project_models pm WHERE pm.model_id = m.id AND pm.project_id = ${filter.projectId})`
        : sql``,
    ],
    sql` `,
  )

  const result = await db.execute<ModelListRow>(sql`
    SELECT m.id, m.public_id, m.library_id, m.creator_id, m.name, m.path,
           m.is_package, l.name AS library_name, ${cardFields}
    FROM models m
    JOIN libraries l ON l.id = m.library_id
    LEFT JOIN model_files f ON f.id = m.preview_file_id AND f.missing_at IS NULL
    ${cardJoins}
    WHERE m.missing_at IS NULL
      ${filters}
      ${after ? sql`AND (m.name, m.id) > (${after.name}, ${after.id}::uuid)` : sql``}
    ORDER BY m.name ASC, m.id ASC
    LIMIT ${limit + 1}
  `)

  const totals = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM models m WHERE m.missing_at IS NULL ${filters}`,
  )

  return {
    rows: result.rows.slice(0, limit),
    hasMore: result.rows.length > limit,
    total: totals.rows[0]?.n ?? 0,
  }
}

export type ModelDetailRow = {
  id: string
  library_id: string
  public_id: string
  name: string
  path: string
  notes: string | null
  license: string | null
  license_url: string | null
  license_expires_at: string | null
  commercial_use: boolean | null
  license_notes: string | null
  file_count: number
  total_size: string
  is_file_model: boolean
  is_package: boolean
  missing_at: string | null
  share_token: string | null
  preview_file_id: string | null
  bbox_x: string | null
  bbox_y: string | null
  bbox_z: string | null
  /** The file whose thumbnail stands for the model, as in the model list. */
  thumb_file_id: string | null
  creator_id: string | null
  library_name: string
  library_path: string
  library_backend: 'local' | 's3'
  library_writable: boolean
}

export type PackageRelation = {
  public_id: string
  name: string
  path: string
  file_count: number
  total_size: string
}

export type ModelLinkRow = {
  url: string
  title: string | null
  host: string | null
}

export type ModelFileRow = {
  id: string
  filename: string
  extension: string
  category: string
  size: string
  previewable: boolean
  presupported: boolean
  missing_at: string | null
  thumb_state: string
  thumb_key: string | null
  triangle_count: number | null
  bbox_x: string | null
  bbox_y: string | null
  bbox_z: string | null
}

export interface ModelDetail {
  model: ModelDetailRow
  /** Models inside this one, when it is a package. */
  packageChildren: PackageRelation[]
  /** The innermost package containing this model, if any. */
  parentPackage: { public_id: string; name: string } | undefined
  files: ModelFileRow[]
  links: ModelLinkRow[]
  /** What this model was made from. */
  remixOf: RemixSource[]
  /** Models here that were made from this one. */
  remixes: { publicId: string; name: string }[]
  creator: string | null
  creatorId: string | null
  tags: string[]
}

/** The internal id behind a public one; null if no such model. */
export async function modelIdByPublicId(db: Database, publicId: string): Promise<string | null> {
  const rows = await db
    .select({ id: schema.models.id })
    .from(schema.models)
    .where(eq(schema.models.publicId, publicId))
    .limit(1)
  return rows[0]?.id ?? null
}

export async function modelNameByPublicId(
  db: Database,
  publicId: string,
): Promise<string | undefined> {
  const result = await db.execute<{ name: string }>(
    sql`SELECT name FROM models WHERE public_id = ${publicId} LIMIT 1`,
  )
  return result.rows[0]?.name
}

/** One model with its files, links, package relations, creator and tags; null if unknown. */
export async function getModelDetail(db: Database, publicId: string): Promise<ModelDetail | null> {
  const models = await db.execute<ModelDetailRow>(sql`
    SELECT m.id, m.library_id, m.public_id, m.name, m.path, m.notes, m.license,
           m.license_url, m.license_expires_at, m.commercial_use, m.license_notes,
           m.file_count, m.total_size, m.is_file_model, m.is_package,
           m.missing_at, m.share_token,
           m.preview_file_id,
           geometry.bbox_x, geometry.bbox_y, geometry.bbox_z,
           thumb.id AS thumb_file_id, m.creator_id,
           l.name AS library_name, l.path AS library_path, l.backend AS library_backend,
           (l.kind = 'managed' OR l.allow_writes) AS library_writable
    FROM models m JOIN libraries l ON l.id = m.library_id
    LEFT JOIN LATERAL (${modelGeometrySql(sql`m.id`, sql`m.preview_file_id`)}) geometry ON true
    LEFT JOIN LATERAL (${modelThumbnailSql(sql`m.id`, sql`m.preview_file_id`)}) thumb ON true
    WHERE m.public_id = ${publicId} LIMIT 1
  `)

  const model = models.rows[0]
  if (!model) return null

  const packageChildren = model.is_package
    ? (
        await db.execute<PackageRelation>(sql`
          SELECT public_id, name, path, file_count, total_size
          FROM models
          WHERE library_id = ${model.library_id}
            AND id <> ${model.id}
            AND missing_at IS NULL
            AND starts_with(path, ${`${model.path}/`})
          ORDER BY path
        `)
      ).rows
    : []

  const parentPackage = !model.is_package
    ? (
        await db.execute<{ public_id: string; name: string }>(sql`
          SELECT public_id, name
          FROM models
          WHERE library_id = ${model.library_id}
            AND is_package = true
            AND missing_at IS NULL
            AND starts_with(${model.path}, path || '/')
          ORDER BY length(path) DESC
          LIMIT 1
        `)
      ).rows[0]
    : undefined

  const files = await db.execute<ModelFileRow>(sql`
    SELECT id, filename, extension, category, size, previewable, presupported, missing_at,
           thumb_state, thumb_key, triangle_count, bbox_x, bbox_y, bbox_z
    FROM model_files WHERE model_id = ${model.id}
    ORDER BY category, filename
  `)

  const links = await db.execute<ModelLinkRow>(sql`
    SELECT url, title, host
    FROM model_links
    WHERE model_id = ${model.id}
    ORDER BY position, id
  `)

  const meta = await db.execute<{
    creator: string | null
    creator_id: string | null
    tags: string[] | null
  }>(sql`
    SELECT c.name AS creator, c.id AS creator_id,
           (SELECT array_agg(t.name ORDER BY t.name) FROM model_tags mt
              JOIN tags t ON t.id = mt.tag_id WHERE mt.model_id = m.id) AS tags
    FROM models m LEFT JOIN creators c ON c.id = m.creator_id
    WHERE m.id = ${model.id}
  `)

  return {
    model,
    packageChildren,
    parentPackage,
    files: files.rows,
    links: links.rows,
    remixOf: await listRemixSources(db, model.id),
    remixes: await listRemixesOf(db, model.id),
    creator: meta.rows[0]?.creator ?? null,
    creatorId: meta.rows[0]?.creator_id ?? null,
    tags: meta.rows[0]?.tags ?? [],
  }
}

/** A model offered in a picker, with enough to tell it from another of the same name. */
export interface ModelChoice {
  publicId: string
  name: string
  libraryName: string
  path: string
}

/** Models to pick from: a search, or the newest when nothing is typed. */
export async function listModelChoices(
  db: Database,
  query: string,
  where: SQL | undefined,
): Promise<ModelChoice[]> {
  const typed = query.trim() !== ''
  const hits = typed
    ? (await quickSearch(db, query, 40)).filter((hit) => hit.kind === 'model').map((hit) => hit.id)
    : []
  if (typed && hits.length === 0) return []

  const rows = await db
    .select({
      id: schema.models.id,
      publicId: schema.models.publicId,
      name: schema.models.name,
      libraryName: schema.libraries.name,
      path: schema.models.path,
    })
    .from(schema.models)
    .innerJoin(schema.libraries, eq(schema.libraries.id, schema.models.libraryId))
    .where(
      and(
        isNull(schema.models.missingAt),
        typed ? inArray(schema.models.id, hits) : undefined,
        where,
      ),
    )
    .orderBy(desc(schema.models.createdAt), schema.models.name)
    .limit(typed ? 40 : 8)

  // The search's own ranking, which the IN above does not keep.
  if (typed) rows.sort((a, b) => hits.indexOf(a.id) - hits.indexOf(b.id))
  return rows
    .slice(0, 8)
    .map(({ publicId, name, libraryName, path }) => ({ publicId, name, libraryName, path }))
}
