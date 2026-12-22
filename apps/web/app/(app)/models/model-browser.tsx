import Link from 'next/link'
import { Boxes, ChevronLeft, ChevronRight, HardDrive } from 'lucide-react'
import { getDb, schema } from '@pb/db'
import { getSessionUser } from '@pb/auth'
import { can, listModelPage, listUploadTargets } from '@pb/core'
import { PageHeader } from '@/components/shell/page-header'
import { EmptyState } from '@/components/ui/empty-state'
import { Button } from '@/components/ui/button'
import { formatDimensions } from '@/components/model/model-card'
import { SelectableModels } from './selectable-models'
import { MODELS_PER_PAGE } from './pagination'

export type BrowseProps = { searchParams: Promise<{ after?: string; afterId?: string }> }

/** Keyset-paginated by (name, id); see listModelPage for why. */
export async function ModelBrowser({
  searchParams,
  section,
}: BrowseProps & { section: 'cad' | 'models' }) {
  const isCad = section === 'cad'
  const title = isCad ? 'CAD' : 'Models'
  const base = isCad ? '/cad' : '/models'
  const params = await searchParams
  const db = getDb()

  const afterName = params.after
  const afterId = params.afterId

  const [user, { rows, hasMore, total }] = await Promise.all([
    getSessionUser(),
    listModelPage(db, {
      after: afterName && afterId ? { name: afterName, id: afterId } : undefined,
      limit: MODELS_PER_PAGE,
      filter: { section },
    }),
  ])
  const last = rows[rows.length - 1]

  if (total === 0) {
    return (
      <>
        <PageHeader title={title} />
        <EmptyState
          icon={<HardDrive />}
          title={isCad ? 'No CAD projects yet' : 'Nothing indexed yet'}
          description={
            isCad
              ? 'Scan a library containing CAD files such as SolidCraft, STEP, or FreeCAD. Projects with printable files also appear in Models.'
              : 'Add a library and run a scan, and your models will appear here.'
          }
          action={
            <Button asChild>
              <Link href="/admin/libraries">Go to libraries</Link>
            </Button>
          }
        />
      </>
    )
  }

  const permissions = {
    move: can(user, 'model:edit'),
    collection: can(user, 'collection:edit'),
    remove: can(user, 'model:delete'),
    love: can(user, 'like:toggle'),
  }
  const [libraries, collections] = await Promise.all([
    permissions.move ? listUploadTargets(db) : [],
    permissions.collection
      ? db
          .select({ id: schema.collections.id, name: schema.collections.name })
          .from(schema.collections)
          .orderBy(schema.collections.name)
      : [],
  ])

  return (
    <>
      <PageHeader
        title={title}
        description={`${new Intl.NumberFormat('en-GB').format(total)} in your library${isCad ? ' � Projects with printable files also appear in Models.' : ''}`}
      />

      {rows.length === 0 ? (
        <EmptyState
          icon={<Boxes />}
          title="Nothing on this page"
          description="You have reached the end of the list."
          action={
            <Button asChild variant="secondary">
              <Link href={base}>Back to the start</Link>
            </Button>
          }
        />
      ) : (
        <>
          <SelectableModels
            key={afterId ?? 'first'}
            permissions={permissions}
            libraries={libraries}
            collections={collections}
            models={rows.map((row) => ({
              publicId: row.public_id,
              name: row.name,
              path: row.path,
              libraryId: row.library_id,
              libraryName: row.library_name,
              fileCount: row.file_count,
              totalSize: Number(row.total_size),
              previewExtension: row.preview_extension,
              isPackage: row.is_package,
              previewImageFileId: row.preview_image_file_id,
              thumbFileId: row.thumb_file_id,
              thumbKey: row.thumb_key,
              dimensions: formatDimensions(
                Number(row.bbox_x),
                Number(row.bbox_y),
                Number(row.bbox_z),
              ),
            }))}
          />

          <nav className="mt-8 flex items-center justify-between" aria-label="Pagination">
            <Button asChild variant="secondary" size="sm" disabled={!afterName}>
              <Link href={base}>
                <ChevronLeft />
                First page
              </Link>
            </Button>

            {hasMore && last && (
              <Button asChild variant="secondary" size="sm">
                <Link href={`${base}?after=${encodeURIComponent(last.name)}&afterId=${last.id}`}>
                  Next
                  <ChevronRight />
                </Link>
              </Button>
            )}
          </nav>
        </>
      )}
    </>
  )
}
