import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { liveQuery } from 'dexie'
import { ActionSheet } from '../components/ActionSheet'
import { DeckTree } from '../components/DeckTree'
import { downloadBlob } from '../utils/downloadBlob'
import { requestPersistentStorage } from '../db/database'
import type { Deck } from '../db/schema'
import {
  buildDeckForest,
  deleteDeck,
  snapshotHomeState,
  todayFrontsFilename,
  todayFrontsMarkdown,
  totalDue,
  type TodayFront,
} from '../study'
import { releaseAudioSession, unlockAudio } from '../utils/audio'
import { formatStudyDuration } from '../utils/dates'

export function DecksPage() {
  const navigate = useNavigate()
  const [decks, setDecks] = useState<Deck[]>([])
  const [counts, setCounts] = useState<Map<string, import('../db/schema').DeckCounts>>(
    new Map(),
  )
  const [today, setToday] = useState({ new: 0, review: 0, durationMs: 0 })
  const [todayFronts, setTodayFronts] = useState<TodayFront[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [menuDeck, setMenuDeck] = useState<Deck | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    void requestPersistentStorage()
    releaseAudioSession()
  }, [])

  useEffect(() => {
    // Time can change the due counts even while IndexedDB is idle.
    const refreshHome = () => {
      if (!document.hidden) setRefresh(n => n + 1)
    }
    const midnight = new Date()
    midnight.setHours(24, 0, 0, 0)
    const timer = window.setTimeout(refreshHome, midnight.getTime() - Date.now())
    document.addEventListener('visibilitychange', refreshHome)
    const sub = liveQuery(() => snapshotHomeState()).subscribe({
      next: ({ decks: deckList, counts: c, today: t, todayFronts: fronts }) => {
        setLoadError('')
        setDecks(deckList)
        setCounts(c)
        setToday(t)
        setTodayFronts(fronts)
        setExpanded((prev) => {
          if (prev.size > 0) return prev
          // expand top-level by default
          return new Set(deckList.filter((d) => !d.parentId).map((d) => d.id))
        })
      },
      error: (error) => {
        console.error(error)
        setLoadError('デッキを読み込めませんでした。アプリを再起動してください。')
      },
    })
    return () => {
      sub.unsubscribe()
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refreshHome)
    }
  }, [refresh])

  const forest = useMemo(() => buildDeckForest(decks), [decks])

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function showMenu(deck: Deck) {
    setConfirmingDelete(false)
    setMenuDeck(deck)
  }

  function closeMenu() {
    setMenuDeck(null)
    setConfirmingDelete(false)
  }

  function openDeck(deck: Deck) {
    const due = totalDue(counts.get(deck.id) ?? { new: 0, review: 0, learning: 0 })
    if (due === 0) {
      showMenu(deck)
      return
    }
    void unlockAudio()
    navigate(`/study/${deck.id}`)
  }

  function removeDeck(deck: Deck) {
    setActionError('')
    setDeleting(true)
    closeMenu()
    void deleteDeck(deck.id)
      .catch((error: unknown) => {
        console.error(error)
        setActionError('デッキを削除できませんでした。')
      })
      .finally(() => setDeleting(false))
  }

  return (
    <div className="app-shell">
      <header className="page-header">
        <div className="brand-block">
          <span className="eyebrow">Local Deck</span>
          <div className="brand">
            Kio<span>ku</span>
          </div>
          <span className="brand-jp">記憶</span>
        </div>
        <div className="header-actions">
          <Link to="/stats" className="icon-btn" aria-label="統計">
            ▦
          </Link>
          <Link to="/import" className="icon-btn" aria-label="インポート">
            ＋
          </Link>
          <Link to="/settings" className="icon-btn" aria-label="設定">
            ⚙
          </Link>
        </div>
      </header>

      {actionError && (
        <p className="muted" role="alert">
          {actionError}
        </p>
      )}
      {deleting && <p className="muted">削除しています…</p>}

      {loadError ? (
        <div className="empty-state glass">
          <h2 style={{ marginTop: 0, color: 'var(--danger)' }}>読み込みエラー</h2>
          <p>{loadError}</p>
        </div>
      ) : decks.length === 0 ? (
        <div className="empty-state glass">
          <h2 style={{ marginTop: 0 }}>デッキがありません</h2>
          <p>Ankiの .apkg を読み込んで、このiPhoneだけで復習を続けましょう。</p>
          <Link to="/import" className="btn btn-primary btn-block" style={{ marginTop: 20 }}>
            .apkg を読み込む
          </Link>
        </div>
      ) : (
        <>
          <div className="panel glass">
            <div className="panel-head">
              <span className="eyebrow">Decks</span>
              <span className="index numeric">{decks.length}</span>
            </div>
            <DeckTree
              nodes={forest}
              counts={counts}
              expanded={expanded}
              onToggle={toggle}
              onOpen={openDeck}
              onLongPress={showMenu}
            />
          </div>
          {todayFronts.length > 0 && (
            <section className="panel glass today-words">
              <div className="panel-head">
                <span className="eyebrow">Today</span>
                <span className="index numeric">{todayFronts.length}</span>
              </div>
              <div className="today-words-title">
                <h2>今日の単語</h2>
                <button
                  type="button"
                  className="btn today-words-dl"
                  onClick={() => {
                    const markdown = todayFrontsMarkdown(todayFronts)
                    downloadBlob(
                      new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
                      todayFrontsFilename(),
                    )
                  }}
                >
                  .md をダウンロード
                </button>
              </div>
              <ul className="today-word-list">
                {todayFronts.map((item) => (
                  <li key={item.cardId}>{item.text}</li>
                ))}
              </ul>
            </section>
          )}
          <div className="today-bar">
            <div className="today-item glass">
              <div className="label">今日 · 新規</div>
              <div className="value">{today.new}</div>
            </div>
            <div className="today-item glass">
              <div className="label">今日 · 復習</div>
              <div className="value">{today.review}</div>
            </div>
            <div className="today-item today-time glass">
              <div className="label">今日 · 勉強時間</div>
              <div className="value">{formatStudyDuration(today.durationMs)}</div>
            </div>
          </div>
          <footer className="shell-footer">
            <span>Sumiwatari</span>
            <span>Designed with care</span>
          </footer>
        </>
      )}

      {menuDeck && (
        <ActionSheet
          title={menuDeck.path}
          message={
            confirmingDelete
              ? '配下のデッキ、カード、学習履歴も消えます。元に戻せません。'
              : undefined
          }
          actions={
            confirmingDelete
              ? [
                  {
                    label: '削除する',
                    danger: true,
                    onClick: () => removeDeck(menuDeck),
                  },
                ]
              : [
                  {
                    label: '学習開始',
                    onClick: () => {
                      void unlockAudio()
                      navigate(`/study/${menuDeck.id}`)
                    },
                  },
                  {
                    label: 'カスタム学習',
                    onClick: () => navigate(`/custom/${menuDeck.id}`),
                  },
                  {
                    label: '統計',
                    onClick: () => navigate(`/stats/${menuDeck.id}`),
                  },
                  {
                    label: 'デッキを削除',
                    danger: true,
                    onClick: () => {
                      setConfirmingDelete(true)
                      return false
                    },
                  },
                ]
          }
          onClose={closeMenu}
        />
      )}
    </div>
  )
}
