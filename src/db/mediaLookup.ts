import { db } from './database'
import type { MediaFile } from './schema'
import {
  isKnownMissingName,
  mediaFilenameLower,
  rememberMissingNames,
} from './mediaCache'

export async function lookupMediaByFilenames(
  names: string[],
): Promise<MediaFile[]> {
  const query = [...new Set(names)].filter(name => name && !isKnownMissingName(name))
  if (!query.length) return []

  const rows = await db.media.where('filename').anyOf(query).toArray()
  const exact = new Set(rows.map(row => row.filename))
  const unresolved = query.filter(name => !exact.has(name))
  if (!unresolved.length) return rows

  // Another request in the batch can be an exact match for just one variant.
  const lower = [...new Set(unresolved.map(mediaFilenameLower))]
  const variants = await db.media.where('filenameLower').anyOf(lower).toArray()
  const found = new Set(variants.map(row => mediaFilenameLower(row.filename)))
  rememberMissingNames(lower.filter(name => !found.has(name)))
  return rows.concat(variants.filter(row => !exact.has(row.filename)))
}
