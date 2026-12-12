import { db } from '../db/database'
import type { Card, RatingValue } from '../db/schema'
import { daysAgoMs, todayKey } from '../utils/dates'
import { createId } from '../utils/id'
import { collectDescendantIds } from './deckTree'

export async function setDailyNewOverride(
  deckId: string,
  newCardsLimit: number,
): Promise<void> {
  const date = todayKey()
  await db.dailyOverrides.put({
    id: `${date}_${deckId}`,
    date,
    deckId,
    newCardsLimit,
  })
}

async function failedCardIds(rootDeckId: string, days: number): Promise<string[]> {
  const now = Date.now()
  const [decks, logs] = await Promise.all([
    db.decks.toArray(),
    db.reviewLogs.where('[rating+source+reviewedAt]')
      .between([1, 'normal', daysAgoMs(days, new Date(now))], [1, 'normal', now], true, true)
      .toArray(),
  ])
  const deckIds = new Set(collectDescendantIds(rootDeckId, decks))
  const ids = new Set<string>()
  for (const log of logs) {
    if (!log.deckId || deckIds.has(log.deckId)) ids.add(log.cardId)
  }
  const cards = await db.cards.bulkGet([...ids])
  return cards.flatMap(card => card?.active === 1 && deckIds.has(card.deckId) ? [card.id] : [])
}

export async function countFailedCards(rootDeckId: string, days: number): Promise<number> {
  return (await failedCardIds(rootDeckId, days)).length
}

function customQueueKey(deckId: string): string {
  return `customQueue:${deckId}`
}

function saveCustomQueue(deckId: string, ids: string[]): void {
  sessionStorage.setItem(customQueueKey(deckId), JSON.stringify(ids))
}

export async function loadCustomQueue(deckId: string): Promise<Card[]> {
  const raw = sessionStorage.getItem(customQueueKey(deckId))
  const ids: string[] = raw ? (JSON.parse(raw) as string[]) : []
  if (ids.length === 0) return []
  const cards = await db.cards.bulkGet(ids)
  return cards.filter((card): card is Card => card?.active === 1)
}

export async function beginFailedReview(
  rootDeckId: string,
  days: number,
): Promise<void> {
  saveCustomQueue(rootDeckId, await failedCardIds(rootDeckId, days))
}

export async function recordCustomReview(
  cardId: string,
  deckId: string,
  rating: RatingValue,
  durationMs?: number,
): Promise<void> {
  await db.reviewLogs.add({
    id: createId('rev'),
    cardId,
    deckId,
    reviewedAt: Date.now(),
    rating,
    source: 'custom',
    durationMs,
  })
}
