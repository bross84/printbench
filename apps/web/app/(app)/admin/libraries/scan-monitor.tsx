'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { LibraryScan } from '@/lib/library-scans'

const Monitor = createContext<{
  scans: LibraryScan[]
  offline: boolean
  refresh: (id: string) => void
} | null>(null)

export function useLibraryScan(id: string) {
  const monitor = useContext(Monitor)!
  return { ...monitor, scan: monitor.scans.find((s) => s.libraryId === id) }
}

// One request for the whole page. Restart after submission so an older
// response cannot replace a new scan with the previous result.
export function ScanMonitor({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [scans, setScans] = useState<LibraryScan[]>([])
  const [offline, setOffline] = useState(false)
  const [revision, setRevision] = useState(0)
  function refresh(id: string) {
    setScans((old) => old.map((s) => (s.libraryId === id ? { ...s, status: 'queued' } : s)))
    setRevision((n) => n + 1)
  }
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let previous: LibraryScan[] | undefined
    async function poll() {
      let delay = 3000
      try {
        const response = await fetch('/api/admin/library-scans', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!response.ok) throw new Error()
        const next: LibraryScan[] = await response.json()
        if (controller.signal.aborted) return
        setOffline(false)
        setScans(next)
        if (
          next.some(
            (s) =>
              s.finished &&
              s.status !== 'queued' &&
              s.status !== 'running' &&
              (previous
                ? previous.find((p) => p.libraryId === s.libraryId)?.finished !== s.finished
                : revision > 0),
          )
        )
          router.refresh()
        previous = next
        if (!next.some((s) => s.status === 'queued' || s.status === 'running' || s.pending))
          delay = 15000
      } catch {
        if (controller.signal.aborted) return
        setOffline(true)
      }
      timer = setTimeout(poll, delay)
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [revision, router])
  return <Monitor.Provider value={{ scans, offline, refresh }}>{children}</Monitor.Provider>
}

export function ScanStatus({
  libraryId,
  fallback,
}: {
  libraryId: string
  fallback: string | null
}) {
  const { scan: s, offline } = useLibraryScan(libraryId)
  let summary = fallback
  if (s?.status === 'queued') summary = 'Scan queued · Waiting for worker'
  if (s?.status === 'running')
    summary = `Scanning · ${s.files} files seen · ${s.added + s.updated} models processed`
  if (s?.status === 'failed')
    summary = `Scan failed · ${s.reason || 'Check the worker logs for details.'}`
  if (s?.status === 'aborted')
    summary = `Last scan was stopped for safety (${s.reason?.replace(/_/g, ' ') ?? 'check the library'}). Nothing was removed from the index.`
  if (s?.status === 'succeeded' && s.finished) {
    const duration = s.started
      ? ` in ${Math.max(0, (s.finished - s.started) / 1000).toFixed(1)}s`
      : ''
    summary = `${s.mode === 'deep' ? 'Deep' : 'Fast'} scan completed${duration} · ${new Date(s.finished).toLocaleString()} · ${s.files} files seen · ${s.added} added · ${s.updated} updated · ${s.missing} missing`
  }
  return (
    <div
      role="status"
      aria-atomic="true"
      className="mt-2 space-y-1 text-xs text-[var(--color-ink-muted)]"
    >
      {offline ? (
        <p>Scan status unavailable. Retrying…</p>
      ) : (
        <>
          {summary && (
            <p
              className={
                s?.status === 'failed' || s?.status === 'aborted'
                  ? 'text-[var(--color-danger)] break-words'
                  : undefined
              }
            >
              {summary}
            </p>
          )}
          {s && s.pending > 0 && (
            <p>
              Rendering · {s.pending} {s.pending === 1 ? 'preview' : 'previews'} remaining in this
              library
            </p>
          )}
          {s && s.failed > 0 && (
            <p className="text-[var(--color-danger)]">
              {s.failed} {s.failed === 1 ? 'preview' : 'previews'} failed in this library
            </p>
          )}
        </>
      )}
    </div>
  )
}
