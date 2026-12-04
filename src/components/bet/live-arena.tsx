'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CircleAlert, ExternalLink, Radio, RotateCcw, Wallet } from 'lucide-react'
import { useBetSlip } from '@/components/bet/bet-slip-provider'
import { formatOdds, formatTzs } from '@/lib/bet/format'
import {
  shuffleLiveGames,
  type LiveArenaGame,
  type LiveArenaMarket,
  type LiveArenaSession,
} from '@/lib/bet/live-arena-pure'
import type { BetSlipItem } from '@/lib/bet/types'

interface ArenaResponse {
  error?: string
  active?: boolean
  session?: LiveArenaSession
  games?: LiveArenaGame[]
  generatedAt?: string
}

const REFRESH_MS = 10_000
const ROTATE_MS = 20_000

function marketsFor(game: LiveArenaGame): LiveArenaMarket[] {
  if (Array.isArray(game.markets) && game.markets.length > 0) return game.markets
  return [
    {
      marketId: game.marketId,
      marketName: game.marketName,
      selections: [
        {
          selectionId: game.selectionId,
          label: game.selectionLabel,
          probability: 1 / game.baseOdds,
          baseOdds: game.baseOdds,
          odds: game.odds,
        },
      ],
    },
  ]
}

export function LiveArena() {
  const {
    viewer,
    wallet,
    walletLoading,
    minStakeMinor,
    toggleSelection,
    hasSelection,
    openSlip,
    locked,
  } = useBetSlip()
  const [session, setSession] = useState<LiveArenaSession | null>(null)
  const [games, setGames] = useState<LiveArenaGame[]>([])
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [bucket, setBucket] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/bet/live-arena', { credentials: 'include' })
      const payload = (await response.json().catch(() => ({}))) as ArenaResponse
      if (!response.ok) {
        setError(payload.error ?? 'Could not load live games.')
        return
      }
      setSession(payload.session ?? null)
      setGames(payload.games ?? [])
      setGeneratedAt(payload.generatedAt ?? null)
      setError(null)
    } catch {
      setError('Network error. Live games will retry shortly.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const start = window.setTimeout(() => {
      void load()
      setBucket(Math.floor(Date.now() / ROTATE_MS))
    }, 0)
    const refresh = window.setInterval(() => void load(), REFRESH_MS)
    const rotate = window.setInterval(
      () => setBucket(Math.floor(Date.now() / ROTATE_MS)),
      ROTATE_MS,
    )
    return () => {
      window.clearTimeout(start)
      window.clearInterval(refresh)
      window.clearInterval(rotate)
    }
  }, [load])

  const minimumStakeMinor = session?.stakeMinor ?? 0
  const displayMinStakeMinor = Math.max(minStakeMinor, minimumStakeMinor)
  const shuffled = useMemo(() => {
    if (games.length < 2) return games
    return shuffleLiveGames(games, session?.sessionCode ?? 'live', bucket)
  }, [bucket, games, session?.sessionCode])

  function select(game: LiveArenaGame, market: LiveArenaMarket, selection: LiveArenaMarket['selections'][number]) {
    if (locked) return
    const item: BetSlipItem = {
      key: `${game.fixtureId}:${market.marketId}:${selection.selectionId}`,
      fixtureId: game.fixtureId,
      marketId: market.marketId,
      selectionId: selection.selectionId,
      odds: selection.odds,
      fixtureLabel: game.fixtureLabel,
      competition: game.competition,
      marketName: market.marketName,
      selectionLabel: selection.label,
      kickoffIso: game.kickoffIso,
      source: 'live-arena',
      arenaCode: game.code,
      minStakeMinor: minimumStakeMinor,
    }
    const wasSelected = hasSelection(item.key)
    toggleSelection(item)
    if (!wasSelected) openSlip()
  }

  if (!session?.active || shuffled.length === 0) {
    if (loading) {
      return (
        <section className="rounded-2xl border border-border bg-surface/60 p-5 text-xs text-muted-text">
          Checking live games…
        </section>
      )
    }
    if (error) {
      return (
        <section className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-300">
          <CircleAlert className="h-4 w-4 shrink-0" />
          {error}
        </section>
      )
    }
    return null
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-red-500/30 bg-gradient-to-b from-red-500/10 to-surface/60">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-red-500/20 px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-main-text">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
            </span>
            {session.title || 'Live arena'}
          </h2>
          <p className="mt-1 text-[11px] text-muted-text">
            Random high-odds games started by the admin · {shuffled.length} in play · positions
            reshuffle automatically
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-red-300">
            <Radio className="mr-1 inline h-3 w-3 animate-pulse" />
            Live now
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-[10px] font-semibold text-muted-text transition-colors hover:border-accent/40 hover:text-main-text"
          >
            <RotateCcw className="h-3 w-3" />
            Refresh
          </button>
        </div>
      </div>

      <div className="px-4 py-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-muted-text">
          <span className="font-mono font-bold text-red-300">{session.sessionCode}</span>
          <span>Pool: {session.leagueName}</span>
          <span>Minimum odds: {formatOdds(session.minOdds)}</span>
          <span>Minimum stake: {formatTzs(displayMinStakeMinor)}</span>
          <span className="inline-flex items-center gap-1.5">
            <Wallet className="h-3.5 w-3.5" />
            Wallet: {walletLoading && !wallet ? '…' : formatTzs(wallet?.balanceMinor ?? 0)}
          </span>
          {generatedAt ? <span>Updated {new Date(generatedAt).toLocaleTimeString()}</span> : null}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shuffled.map(game => {
            const markets = marketsFor(game)
            return (
              <article
                key={game.code}
                className="flex min-w-0 flex-col rounded-2xl border border-border bg-surface/80 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-muted-text">
                      {game.competition}
                    </p>
                    <p className="mt-0.5 truncate text-xs font-bold text-main-text">
                      {game.fixtureLabel}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-red-500/15 px-2 py-1 text-[10px] font-bold tabular-nums text-red-300">
                    {game.clockLabel ?? 'LIVE'}
                  </span>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{game.home}</p>
                    <p className="mt-1 truncate text-sm font-semibold">{game.away}</p>
                  </div>
                  {game.score ? (
                    <div className="shrink-0 text-right font-mono text-lg font-bold tabular-nums">
                      <p>{game.score.home}</p>
                      <p>{game.score.away}</p>
                    </div>
                  ) : null}
                </div>

                <div className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                  {markets.map(market => (
                    <div key={market.marketId}>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-text">
                        {market.marketName}
                      </p>
                      <div className="mt-1 grid grid-cols-2 gap-1.5">
                        {market.selections.map(selection => {
                          const key = `${game.fixtureId}:${market.marketId}:${selection.selectionId}`
                          const selected = hasSelection(key)
                          return (
                            <button
                              key={selection.selectionId}
                              type="button"
                              onClick={() => select(game, market, selection)}
                              disabled={locked}
                              aria-pressed={selected}
                              title={`${market.marketName}: ${selection.label}`}
                              className={`flex min-w-0 items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors ${
                                selected
                                  ? 'border-accent bg-accent text-background'
                                  : 'border-border bg-background/40 text-main-text hover:border-accent/50 hover:bg-accent/10'
                              } ${locked ? 'cursor-not-allowed opacity-40' : ''}`}
                            >
                              <span
                                className={`min-w-0 truncate text-[10px] font-semibold ${
                                  selected ? 'text-background/80' : 'text-muted-text'
                                }`}
                              >
                                {selection.label}
                              </span>
                              <span className="shrink-0 text-[11px] font-bold tabular-nums">
                                {formatOdds(selection.odds)}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-text">
                  <span>{markets.length} markets · in-play prices</span>
                  <Link
                    href={game.shareUrl}
                    className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                  >
                    Slip {game.code}
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>

                {!viewer.userId ? (
                  <Link
                    href={`/sign-in?next=${encodeURIComponent('/bet/live')}`}
                    className="mt-2 inline-flex items-center justify-center rounded-xl border border-border px-3 py-2 text-[11px] font-bold text-main-text transition-colors hover:border-accent/40"
                  >
                    Sign in to bet
                  </Link>
                ) : null}
              </article>
            )
          })}
        </div>

        {error ? (
          <p className="mt-4 flex items-center gap-1.5 text-[11px] text-red-300">
            <CircleAlert className="h-3.5 w-3.5" />
            {error}
          </p>
        ) : null}
        <p className="mt-3 text-[10px] leading-relaxed text-muted-text">
          Tap any price to add it to your bet slip. Live prices fall as the match clock advances, and
          your stake must be at least the arena minimum. Tickets settle through the normal shared-slip
          system.
        </p>
      </div>
    </section>
  )
}
