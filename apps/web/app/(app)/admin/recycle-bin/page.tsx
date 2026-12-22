import { getSessionUser } from '@pb/auth'
import { can, RecycleBin } from '@pb/core'
import { getDb, schema } from '@pb/db'
import { PageHeader } from '@/components/shell/page-header'
import { NotPermitted } from '@/components/shell/not-permitted'
import { Card, CardContent } from '@/components/ui/card'
import { RestoreFiles } from '../libraries/restore-files'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Recycle bin' }
const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

export default async function RecycleBinPage() {
  const user = await getSessionUser()
  if (!can({ id: user?.id ?? '', role: user?.role ?? null }, 'library:manage'))
    return <NotPermitted what="the recycle bin" />
  const [recycled, libraries] = await Promise.all([
    new RecycleBin().list(),
    getDb().select({ id: schema.libraries.id, name: schema.libraries.name }).from(schema.libraries),
  ])
  return (
    <>
      <PageHeader
        title="Recycle bin"
        description="Deleted local files stay here for 30 days. Restoring them starts a library scan. Tags and print history are not restored."
      />
      <section className="space-y-3">
        {!recycled.length && <p className="text-sm">The recycle bin is empty.</p>}
        {recycled.map((entry) => {
          const library = libraries.find((item) => item.id === entry.libraryId)
          return (
            <Card key={entry.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 break-all">
                  <strong>{entry.name}</strong>
                  <p className="text-sm">
                    {library?.name ?? 'Library unavailable'} · {entry.paths.length}{' '}
                    {entry.paths.length === 1 ? 'file' : 'files'} · Expires{' '}
                    {DATE.format(entry.expires)}
                  </p>
                  <details className="text-xs">
                    <summary>Original paths</summary>
                    {entry.paths.map((file) => (
                      <p key={file}>{file}</p>
                    ))}
                  </details>
                </div>
                {library && <RestoreFiles id={entry.id} libraryId={library.id} />}
              </CardContent>
            </Card>
          )
        })}
      </section>
    </>
  )
}
