import { getSessionUser } from '@pb/auth'
import { can } from '@pb/core'
import { getDb, getPool } from '@pb/db'
import { libraryScans } from '@/lib/library-scans'

export async function GET() {
  const user = await getSessionUser()
  if (
    !can({ id: user?.id ?? '', role: user?.role ?? null, banned: user?.banned }, 'library:manage')
  )
    return Response.json({ error: 'Not permitted' }, { status: 403 })
  const scans = await libraryScans(getDb(), {
    executeSql: (query, values) => getPool().query(query, values),
  })
  return Response.json(scans, { headers: { 'Cache-Control': 'private, no-store' } })
}
