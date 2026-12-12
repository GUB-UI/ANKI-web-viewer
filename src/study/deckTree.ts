import type { Deck, DeckCounts } from '../db/schema'
import type { DailyNewContext } from './dailyNew'

export interface DeckNode {
  deck: Deck
  children: DeckNode[]
  counts: DeckCounts
  depth: number
}

export function buildDeckForest(decks: Deck[]): DeckNode[] {
  const byId = new Map<string, DeckNode>()
  for (const deck of decks) {
    byId.set(deck.id, {
      deck,
      children: [],
      counts: { new: 0, review: 0, learning: 0 },
      depth: 0,
    })
  }

  const roots: DeckNode[] = []
  for (const node of byId.values()) {
    const parentId = node.deck.parentId
    if (parentId && byId.has(parentId)) {
      byId.get(parentId)!.children.push(node)
    } else {
      roots.push(node)
    }
  }

  const sortRec = (nodes: DeckNode[], depth: number) => {
    nodes.sort(
      (a, b) => a.deck.order - b.deck.order || a.deck.name.localeCompare(b.deck.name),
    )
    for (const n of nodes) {
      n.depth = depth
      sortRec(n.children, depth + 1)
    }
  }
  sortRec(roots, 0)
  return roots
}

export function buildChildren(decks: Deck[], byId: Map<string, Deck>): Map<string, string[]> {
  const children = new Map<string, string[]>()
  for (const deck of decks) {
    if (!deck.parentId) continue
    const list = children.get(deck.parentId) ?? []
    list.push(deck.id)
    children.set(deck.parentId, list)
  }
  for (const list of children.values()) {
    list.sort((a, b) => {
      const left = byId.get(a)!
      const right = byId.get(b)!
      return left.order - right.order || left.name.localeCompare(right.name)
    })
  }
  return children
}

export function subtreeIds(rootId: string, context: Pick<DailyNewContext, 'childrenOf' | 'deckById'>): string[] {
  const result: string[] = []
  const visit = (deckId: string) => {
    result.push(deckId)
    for (const childId of context.childrenOf.get(deckId) ?? []) visit(childId)
  }
  if (context.deckById.has(rootId)) visit(rootId)
  return result
}

export function collectDescendantIds(rootId: string, decks: Deck[]): string[] {
  const deckById = new Map(decks.map(deck => [deck.id, deck]))
  return subtreeIds(rootId, { deckById, childrenOf: buildChildren(decks, deckById) })
}

export function computeDeckCounts(
  decks: Deck[],
  directDue: Map<string, DeckCounts>,
  availableNewByDeck: Map<string, number>,
  dailyNew: DailyNewContext,
): Map<string, DeckCounts> {
  const aggregated = new Map<string, DeckCounts>()
  // Each row uses its own cap. A parent's cap applies after summing its children.
  function visit(id: string): DeckCounts {
    const cached = aggregated.get(id)
    if (cached) return cached
    const due = directDue.get(id)
    const counts = {
      new: availableNewByDeck.get(id) ?? 0,
      learning: due?.learning ?? 0,
      review: due?.review ?? 0,
    }
    for (const childId of dailyNew.childrenOf.get(id) ?? []) {
      const child = visit(childId)
      counts.new += child.new
      counts.learning += child.learning
      counts.review += child.review
    }
    counts.new = Math.min(counts.new, dailyNew.remainingByDeck.get(id) ?? 0)
    aggregated.set(id, counts)
    return counts
  }
  for (const deck of decks) visit(deck.id)
  return aggregated
}

export function totalDue(counts: DeckCounts): number {
  return counts.new + counts.review + counts.learning
}
