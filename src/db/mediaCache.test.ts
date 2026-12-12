import { describe, expect, it } from 'vitest'
import { pickMediaRow, retainMedia, invalidateMediaCaches } from './mediaCache'
import type { MediaFile } from './schema'

function row(id: string, filename: string): MediaFile {
  return {
    id,
    filename,
    filenameLower: filename.toLowerCase(),
    mimeType: 'audio/mpeg',
    blob: new Blob(),
  }
}

describe('pickMediaRow', () => {
  it('prefers exact filename then stable id order', () => {
    const rows = [row('b', 'Sound.mp3'), row('a', 'sound.mp3'), row('c', 'Sound.mp3')]
    expect(pickMediaRow(rows, 'Sound.mp3')?.id).toBe('b')
    expect(pickMediaRow(rows, 'SOUND.MP3')?.id).toBe('a')
  })
})

it('does not let aliases overwrite exact lowercase media', () => {
  const rows = [row('a', 'word.mp3'), row('b', 'Word.mp3')]
  const held = retainMedia(rows, ['word.mp3', 'Word.mp3'])
  expect(held.urls.get('word.mp3')).not.toBe(held.urls.get('Word.mp3'))
  invalidateMediaCaches()
})
