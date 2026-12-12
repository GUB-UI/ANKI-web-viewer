import { useEffect, useState } from 'react'
import { lookupMediaByFilenames } from '../db/mediaLookup'
import { releaseMedia, retainMedia } from '../db/mediaCache'

const empty = retainMedia([], [])

/** Each card supplies a memoized list of unique filenames. */
export function useMediaEntries(filenames: string[]) {
  const [loaded, setLoaded] = useState<{
    filenames: string[]
    entries: ReturnType<typeof retainMedia>
  } | null>(null)

  useEffect(() => {
    if (!filenames.length) return
    let cancelled = false
    let held: ReturnType<typeof retainMedia> | undefined
    lookupMediaByFilenames(filenames).then(rows => {
      if (cancelled) return
      held = retainMedia(rows, filenames)
      setLoaded({ filenames, entries: held })
    }).catch(error => {
      if (cancelled) return
      console.error(error)
      setLoaded({ filenames, entries: empty })
    })
    return () => {
      cancelled = true
      if (held) releaseMedia(held.ids.values())
    }
  }, [filenames])

  const current = loaded?.filenames === filenames ? loaded.entries : null
  return { ...(current ?? empty), ready: !filenames.length || current != null }
}
