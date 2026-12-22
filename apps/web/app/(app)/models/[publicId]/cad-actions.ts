'use server'
import { requireUser } from '@pb/auth'
import { assertCan, findFileMatches, changeFileLink } from '@pb/core'
import { getDb } from '@pb/db'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'

async function authorize() {
  const user = await requireUser()
  assertCan({ id: user.id, role: user.role ?? null, banned: user.banned ?? false }, 'model:edit')
}

export async function searchFiles(source: string, query: string) {
  await authorize()
  return findFileMatches(
    getDb(),
    z.string().uuid().parse(source),
    z.string().trim().max(200).parse(query),
  )
}

export async function updateLink(source: string, target: string, remove: boolean) {
  await authorize()
  const id = z.string().uuid()
  const changed = await changeFileLink(
    getDb(),
    id.parse(source),
    id.parse(target),
    z.boolean().parse(remove),
  )
  revalidatePath('/models/[publicId]', 'page')
  return changed
}
