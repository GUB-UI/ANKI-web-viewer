import { buildChildren } from './deckTree'
import { db, ensureSettings } from '../db/database'
import type { Card, Deck, ReviewLog } from '../db/schema'
import { startOfTodayMs, todayKey } from '../utils/dates'

export interface DailyNewContext {
  decks: Deck[]
  deckById: Map<string, Deck>
  childrenOf: Map<string, string[]>
  limitByDeck: Map<string, number>
  introducedByDeck: Map<string, number>
  introducedInSubtree: Map<string, number>
  remainingByDeck: Map<string, number>
}

async function resolveMissingDeckIds(logs: ReviewLog[]): Promise<void> {
  const missing = logs.filter((log) => !log.deckId)
  if (missing.length === 0) return
  const cards = await db.cards.bulkGet([...new Set(missing.map((log) => log.cardId))])
  const deckByCard = new Map(
    cards.filter((card): card is Card => card != null).map((card) => [card.id, card.deckId]),
  )
  for (const log of missing) log.deckId = deckByCard.get(log.cardId)
}

export async function loadDailyNewContext(
  now = Date.now(),
  suppliedDecks?: Deck[],
  todayLogs?: ReviewLog[],
): Promise<DailyNewContext> {
  const decks = suppliedDecks ?? (await db.decks.toArray())
  const [settings, overrides, introducedLogs] = await Promise.all([
    ensureSettings(),
    db.dailyOverrides.where('date').equals(todayKey(new Date(now))).toArray(),
    todayLogs
      ? todayLogs.filter(log => log.stateBefore === 'new' && log.source === 'normal')
      : db.reviewLogs
          .where('[stateBefore+reviewedAt]')
          .between(['new', startOfTodayMs(new Date(now))], ['new', now], true, true)
          .filter((log) => log.source === 'normal')
          .toArray(),
  ])

  await resolveMissingDeckIds(introducedLogs)

  const overrideByDeck = new Map(overrides.map((override) => [override.deckId, override]))
  const limitByDeck = new Map(
    decks.map((deck) => [
      deck.id,
      Math.max(
        0,
        overrideByDeck.get(deck.id)?.newCardsLimit ??
          deck.newCardsPerDay ??
          settings.newCardsPerDay,
      ),
    ]),
  )

  // Count each newly introduced card once, even if malformed logs contain duplicates.
  const seenByDeck = new Map<string, Set<string>>()
  for (const log of introducedLogs) {
    if (!log.deckId) continue
    const seen = seenByDeck.get(log.deckId) ?? new Set<string>()
    seen.add(log.cardId)
    seenByDeck.set(log.deckId, seen)
  }
  const introducedByDeck = new Map(
    [...seenByDeck].map(([deckId, cardIds]) => [deckId, cardIds.size]),
  )

  const deckById = new Map(decks.map((deck) => [deck.id, deck]))
  const childrenOf = buildChildren(decks, deckById)
  const introducedInSubtree = new Map<string, number>()

  const sumIntroduced = (deckId: string): number => {
    const cached = introducedInSubtree.get(deckId)
    if (cached != null) return cached
    let total = introducedByDeck.get(deckId) ?? 0
    for (const childId of childrenOf.get(deckId) ?? []) {
      total += sumIntroduced(childId)
    }
    introducedInSubtree.set(deckId, total)
    return total
  }

  const remainingByDeck = new Map<string, number>()
  for (const deck of decks) {
    remainingByDeck.set(
      deck.id,
      Math.max(0, (limitByDeck.get(deck.id) ?? settings.newCardsPerDay) - sumIntroduced(deck.id)),
    )
  }

  return {
    decks,
    deckById,
    childrenOf,
    limitByDeck,
    introducedByDeck,
    introducedInSubtree,
    remainingByDeck,
  }
}

/** Allocate in study order, spending each parent budget only once. */
export function allocateNewCards(
  rootId: string,
  available: Map<string, number>,
  context: DailyNewContext,
): Map<string, number> {
  const limits = new Map<string, number>()
  function visit(id: string, budget: number): number {
    const room = Math.min(budget, context.remainingByDeck.get(id) ?? 0)
    let used = Math.min(room, available.get(id) ?? 0)
    if (used > 0) limits.set(id, used)
    for (const child of context.childrenOf.get(id) ?? []) {
      if (used >= room) break
      used += visit(child, room - used)
    }
    return used
  }
  visit(rootId, Infinity)
  return limits
}

export async function getEffectiveNewLimit(
  deckId: string,
  deck?: Deck,
): Promise<number> {
  const d = deck ?? (await db.decks.get(deckId))
  const override = await db.dailyOverrides
    .where('[date+deckId]')
    .equals([todayKey(), deckId])
    .first()
  if (override) return override.newCardsLimit
  if (d?.newCardsPerDay != null) return d.newCardsPerDay
  return (await ensureSettings()).newCardsPerDay
}
