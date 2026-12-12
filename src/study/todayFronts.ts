import { replaceSoundTags } from '../utils/mediaRefs'
import { db } from '../db/database'
import type { Card, Note, ReviewLog } from '../db/schema'
import { htmlToPlainText, renderCardContent } from '../utils/cardRender'
import { startOfTodayMs, todayKey } from '../utils/dates'

export interface TodayFront {
  cardId: string
  text: string
}

export function loadTodayLogs(now: number) {
  return db.reviewLogs.where('reviewedAt')
    .between(startOfTodayMs(new Date(now)), now, true, true)
    .toArray()
}

/** The reviewedAt index already returns logs in first-seen order. */
export async function frontsFromTodayLogs(logs: ReviewLog[]): Promise<TodayFront[]> {
  const cardIds = [...new Set(logs.map(log => log.cardId))]
  if (!cardIds.length) return []
  const cards = (await db.cards.bulkGet(cardIds)).filter((card): card is Card => !!card)

  // Imported templates already contain the full front. Only fallback cards need notes.
  const noteIds = new Set<string>()
  for (const card of cards) {
    if (card.front == null || card.back == null) noteIds.add(card.noteId)
  }
  const notes = noteIds.size ? await db.notes.bulkGet([...noteIds]) : []
  const noteById = new Map(
    notes.filter((note): note is Note => !!note).map(note => [note.id, note]),
  )
  const fronts: TodayFront[] = []
  for (const card of cards) {
    let html: string
    if (card.front != null && card.back != null) {
      html = replaceSoundTags(card.front).html
    } else {
      const note = noteById.get(card.noteId)
      if (!note) continue
      html = renderCardContent(card, note, '').frontHtml
    }
    const text = htmlToPlainText(html)
    if (text) fronts.push({ cardId: card.id, text })
  }
  return fronts
}

export async function loadTodayFronts(now = Date.now()): Promise<TodayFront[]> {
  return frontsFromTodayLogs(await loadTodayLogs(now))
}

export function todayFrontsFilename(date = todayKey()): string {
  return `今日の単語-${date}.md`
}

export function todayFrontsMarkdown(fronts: TodayFront[], date = todayKey()): string {
  const body = fronts.map((item) => item.text).join('\n')
  return `# 今日の単語 ${date}\n\n${body}\n`
}
