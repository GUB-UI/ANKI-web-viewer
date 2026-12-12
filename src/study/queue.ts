import { capDurationMs } from '../db/reviewFields'
import { db } from '../db/database'
import type { Card, Deck, DeckCounts } from '../db/schema'
import {
  countActiveNewByDeck,
  fetchDueCardsByDeck,
  fetchDueCountsByDeck,
  fetchNewCardsByDeck,
} from './cardQueries'
import { allocateNewCards, loadDailyNewContext } from './dailyNew'
import { computeDeckCounts, subtreeIds } from './deckTree'
import { frontsFromTodayLogs, loadTodayLogs, type TodayFront } from './todayFronts'

/** Keep near-term learning steps available when a study session is reopened. */
export const LEARNING_RESTORE_WINDOW_MS = 25 * 60 * 1000

export async function buildStudyQueue(rootDeckId: string): Promise<{
  cards: Card[]
  deckIds: string[]
}> {
  const now = Date.now()
  const dailyNew = await loadDailyNewContext(now)
  const deckIds = subtreeIds(rootDeckId, dailyNew)

  async function loadNewCards() {
    const remaining = dailyNew.remainingByDeck.get(rootDeckId)
    if (!remaining) return []
    // Avoid reading a full daily allowance from every child of a large deck.
    const limits = deckIds.length === 1
      ? new Map([[rootDeckId, remaining]])
      : allocateNewCards(rootDeckId, await countActiveNewByDeck(deckIds), dailyNew)
    const ids = [...limits.keys()]
    const rows = await fetchNewCardsByDeck(ids, limits)
    return ids.flatMap(id => rows.get(id) ?? [])
  }

  const [{ learning, review }, newCards] = await Promise.all([
    fetchDueCardsByDeck(deckIds, now, now + LEARNING_RESTORE_WINDOW_MS),
    loadNewCards(),
  ])

  // Intraday learning first, followed by due review and then bounded new cards.
  const cards = [...learning, ...review, ...newCards]
  return { cards, deckIds }
}

export async function snapshotHomeState(now = Date.now()): Promise<{
  decks: Deck[]
  counts: Map<string, DeckCounts>
  today: { new: number; review: number; durationMs: number }
  todayFronts: TodayFront[]
}> {
  const [decks, todayLogs] = await Promise.all([db.decks.toArray(), loadTodayLogs(now)])
  const deckIds = decks.map((deck) => deck.id)
  const [dueByDeck, availableNewByDeck, dailyNew, todayFronts] = await Promise.all([
    fetchDueCountsByDeck(deckIds, now, now + LEARNING_RESTORE_WINDOW_MS),
    countActiveNewByDeck(deckIds),
    loadDailyNewContext(now, decks, todayLogs),
    frontsFromTodayLogs(todayLogs),
  ])
  const counts = computeDeckCounts(decks, dueByDeck, availableNewByDeck, dailyNew)
  const today = decks
    .filter((deck) => !deck.parentId)
    .reduce(
      (total, root) => {
        const count = counts.get(root.id)
        if (count) {
          total.new += count.new
          total.review += count.review + count.learning
        }
        return total
      },
      { new: 0, review: 0, durationMs: 0 },
    )
  today.durationMs = todayLogs.reduce(
    (sum, log) => sum + (capDurationMs(log.durationMs) ?? 0),
    0,
  )
  return { decks, counts, today, todayFronts }
}
