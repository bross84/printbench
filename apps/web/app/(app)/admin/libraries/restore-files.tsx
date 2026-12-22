'use client'
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { restoreFiles } from './actions'

export function RestoreFiles({ id, libraryId }: { id: string; libraryId: string }) {
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  return (
    <div>
      <Button
        size="sm"
        variant="secondary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const result = await restoreFiles(id, libraryId)
            setError(result.ok ? '' : result.error)
          })
        }
      >
        {pending ? 'Restoring…' : 'Restore files'}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  )
}
