'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import type { FileMatch } from '@pb/core'
import { Button } from '@/components/ui/button'
import { FileDownloadLink } from './file-download-link'
import { searchFiles, updateLink } from './cad-actions'

type Source = { id: string; filename: string; cad: boolean }

function location(file: FileMatch) {
  return [file.library, file.project, file.path, file.filename].filter(Boolean).join(' / ')
}

export function CadLinks({
  files,
  links,
  canEdit,
}: {
  files: Source[]
  links: (FileMatch & { source: string })[]
  canEdit: boolean
}) {
  const [source, setSource] = useState(files[0]?.id)
  const [matches, setMatches] = useState<FileMatch[] | null>(null)
  const [message, setMessage] = useState('')
  const [pending, start] = useTransition()
  const current = files.find((f) => f.id === source) ?? files[0]
  if (!current || (!canEdit && !links.length)) return null
  const kind = current.cad ? 'STL or 3MF' : 'CAD'
  function change(a: string, b: string, remove: boolean) {
    start(async () => {
      try {
        const changed = await updateLink(a, b, remove)
        setMatches(null)
        setMessage(
          changed
            ? remove
              ? 'Link removed.'
              : 'Files linked.'
            : 'No change. Refresh to check both files.',
        )
      } catch {
        setMessage('Unable to update the link. Check your permissions and try again.')
      }
    })
  }
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">CAD and print files</h2>
      {links.map((file) => (
        <div
          key={file.source + file.id}
          className="flex items-center gap-3 rounded-lg border p-3 text-sm"
        >
          <div className="min-w-0 flex-1 break-words">
            <div className="text-xs text-[var(--color-ink-muted)]">
              {files.find((f) => f.id === file.source)?.filename} links to
            </div>
            <Link className="underline underline-offset-4" href={`/models/${file.public_id}`}>
              {location(file)}
            </Link>
          </div>
          <FileDownloadLink fileId={file.id} filename={file.filename} />
          {canEdit && (
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => change(file.source, file.id, true)}
            >
              Unlink
            </Button>
          )}
        </div>
      ))}
      {canEdit && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Link a CAD file to an STL or 3MF
          </summary>
          <form
            className="mt-3 space-y-2 text-sm"
            onSubmit={(e) => {
              e.preventDefault()
              const query = String(new FormData(e.currentTarget).get('q') ?? '')
              setMessage('')
              setMatches(null)
              start(async () => {
                try {
                  setMatches(await searchFiles(current.id, query))
                } catch {
                  setMessage('Unable to search files. Try again.')
                }
              })
            }}
          >
            <label className="block">
              File in this project
              <select
                className="mt-1 block w-full rounded-md border bg-[var(--color-surface)] p-2"
                value={current.id}
                disabled={pending}
                onChange={(e) => {
                  setSource(e.target.value)
                  setMatches(null)
                  setMessage('')
                }}
              >
                {files.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.filename}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Find a {kind} file across libraries
              <input
                name="q"
                maxLength={200}
                disabled={pending}
                onChange={() => setMatches(null)}
                className="mt-1 block w-full rounded-md border bg-transparent p-2"
                placeholder="Library, project, or filename"
              />
            </label>
            <Button size="sm" disabled={pending}>
              Search files
            </Button>
          </form>
          {matches?.map((file) => (
            <div key={file.id} className="mt-2 flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 break-words">{location(file)}</span>
              <Button
                size="sm"
                disabled={pending}
                onClick={() => change(current.id, file.id, false)}
              >
                Link
              </Button>
            </div>
          ))}
          {matches?.length === 0 && <p className="text-sm">No unlinked {kind} files found.</p>}
          {matches?.length === 25 && (
            <p className="text-sm">Showing 25 results. Narrow your search to find other files.</p>
          )}
        </details>
      )}
      <div role="status" className="text-sm">
        {pending ? 'Working…' : message}
      </div>
    </section>
  )
}
