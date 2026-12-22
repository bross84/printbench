'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, EyeOff, Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { deleteFiles, removeFromLibrary } from './delete-actions'

export function ModelRemovalActions({
  publicId,
  name,
  libraryName,
  fileCount,
  recyclable,
  canDeleteFiles,
}: {
  publicId: string
  name: string
  libraryName: string
  fileCount: number
  recyclable: boolean
  canDeleteFiles: boolean
}) {
  const router = useRouter()
  const [action, setAction] = useState<'remove' | 'delete' | null>(null)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function show(next: typeof action) {
    if (pending) return
    setTyped('')
    setError(null)
    setAction(next)
  }

  function confirm() {
    if (!action || pending) return
    if (action === 'delete' && (!canDeleteFiles || typed.trim() !== name.trim())) return
    setError(null)
    startTransition(async () => {
      const result =
        action === 'remove' ? await removeFromLibrary(publicId) : await deleteFiles(publicId)
      if (!result.ok) {
        setError(result.error)
        return
      }
      router.push('/models')
      router.refresh()
    })
  }

  const files = `${fileCount} ${fileCount === 1 ? 'file' : 'files'}`
  const feedback = error && (
    <p role="alert" className="text-xs text-[var(--color-danger)]">
      {error}
    </p>
  )
  return (
    <>
      <Popover open={action === 'remove'} onOpenChange={(open) => show(open ? 'remove' : null)}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            title="Hide from library and keep files"
          >
            <EyeOff /> Remove
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 space-y-3 p-3">
          <p className="text-sm">
            Hide <strong>{name}</strong> from {libraryName}? The files stay in place and scans will
            keep the model hidden.
          </p>
          <p className="text-xs text-[var(--color-ink-muted)]">
            An admin can restore it under Libraries → Removed models. Tags and print history may be
            lost.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={pending} onClick={confirm}>
              {pending && <Loader2 className="animate-spin" />} Remove from library
            </Button>
            <Button variant="ghost" size="sm" disabled={pending} onClick={() => show(null)}>
              Cancel
            </Button>
          </div>
          {feedback}
        </PopoverContent>
      </Popover>
      <Popover open={action === 'delete'} onOpenChange={(open) => show(open ? 'delete' : null)}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            disabled={pending}
            className="text-[var(--color-danger)]"
            title={
              canDeleteFiles
                ? recyclable
                  ? 'Move files to recycle bin'
                  : 'Permanently delete S3 files'
                : 'File deletion is disabled'
            }
          >
            <Trash2 /> {recyclable || !canDeleteFiles ? 'Delete' : 'Delete permanently'}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-80 space-y-3 p-3">
          {!canDeleteFiles ? (
            <p className="text-sm">
              File deletion is disabled for {libraryName}. Use Remove to hide the model and keep the
              files.
            </p>
          ) : (
            <>
              <p className="flex items-start gap-2 text-sm text-[var(--color-danger)]">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {recyclable
                  ? `Move ${files} to the recycle bin for 30 days? Tags and print history will be lost.`
                  : `This permanently deletes ${files} from S3. These files bypass the recycle bin.`}
              </p>
              <p className="text-xs text-[var(--color-ink-muted)]">
                Type <span className="font-medium text-[var(--color-ink)]">{name}</span> to confirm.
              </p>
              <Input
                aria-label="Model name"
                autoFocus
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={name}
              />
              <div className="flex gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={pending || typed.trim() !== name.trim()}
                  onClick={confirm}
                >
                  {pending && <Loader2 className="animate-spin" />}
                  {recyclable ? 'Move to recycle bin' : 'Delete permanently'}
                </Button>
                <Button variant="ghost" size="sm" disabled={pending} onClick={() => show(null)}>
                  Cancel
                </Button>
              </div>
            </>
          )}

          {feedback}
        </PopoverContent>
      </Popover>
    </>
  )
}
