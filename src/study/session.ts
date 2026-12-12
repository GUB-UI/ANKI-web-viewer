import type { Card, DeckCounts, RatingValue, ReviewSource } from '../db/schema'
import { previewRatings } from '../scheduler/fsrs'
import { loadCustomQueue } from './customStudy'
import { buildStudyQueue } from './queue'
import { answerCard } from './review'

const EMPTY_PREVIEWS: Record<RatingValue, { label: string; due: number }> = {
  1: { label: '—', due: 0 },
  2: { label: '—', due: 0 },
  3: { label: '—', due: 0 },
  4: { label: '—', due: 0 },
}

/**
 * Anki requeues still-learning cards and, if they would appear immediately,
 * places them after the next card (`requeue_learning_entry`). Waiting out
 * the stored 15m due in-session is impractical, so Again/Hard come back
 * after a few review cards instead.
 */
export const LEARNING_REQUEUE_REVIEW_GAP = 3

function isLearning(card: Card): boolean {
  return card.state === 'learning' || card.state === 'relearning'
}

export function continueQueue(
  remaining: Card[],
  updated: Card,
  source: ReviewSource,
): Card[] {
  const rest = remaining.filter(card => card.id !== updated.id)
  if (!rest.length || source !== 'normal' || !isLearning(updated)) return rest

  let reviews = 0
  let insertAt = 0
  for (let i = 0; i < rest.length; i++) {
    if (rest[i].state !== 'review') continue
    insertAt = i + 1
    if (++reviews === LEARNING_REQUEUE_REVIEW_GAP) break
  }
  // Only mutate our private copy, never the queue held by React.
  rest.splice(insertAt || LEARNING_REQUEUE_REVIEW_GAP, 0, updated)
  return rest
}

export async function loadStudyCards(
  deckId: string,
  source: ReviewSource,
): Promise<Card[]> {
  if (source === 'custom') return loadCustomQueue(deckId)
  const { cards } = await buildStudyQueue(deckId)
  return cards
}

export async function applyRating(
  card: Card,
  rating: RatingValue,
  source: ReviewSource,
  queue: Card[],
  durationMs?: number,
): Promise<{ updated: Card | null; remaining: Card[] }> {
  const updated = await answerCard(card, rating, source, durationMs)
  return {
    updated,
    remaining: updated
      ? continueQueue(queue, updated, source)
      : queue.filter((item) => item.id !== card.id),
  }
}

export function ratingPreviews(
  card: Card | null,
  source: ReviewSource,
): Record<RatingValue, { label: string; due: number }> {
  if (!card || source === 'custom') return EMPTY_PREVIEWS
  return previewRatings(card)
}

/** Counts the not-yet-answered queue, including the current card. */
export function remainingCounts(cards: Card[]): DeckCounts {
  const counts: DeckCounts = { new: 0, review: 0, learning: 0 }
  for (const item of cards) {
    if (item.state === 'new') counts.new += 1
    else if (item.state === 'learning' || item.state === 'relearning') {
      counts.learning += 1
    } else counts.review += 1
  }
  return counts
}
