'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Loader2,
  Radio,
  RotateCcw,
  Wallet,
} from 'lucide-react'
import { useBetSlip } from '@/components/bet/bet-slip-provider'
import { formatOdds, formatTzs } from '@/lib/bet/format'
import {
  shuffleLiveGames,
  type LiveArenaGame,
  type LiveArenaSession,
} from '@/lib/bet/live-arena-pure'
import { MIN_STAKE_MINOR } from '@/lib/bet/types'

interface ArenaResponse {
  error?: string
  active?: boolean
  session?: LiveArenaSession
  games?: LiveArenaGame[]
  generatedAt?: string
}

interface BetResponse {
  error?: string
  ticketCode?: string | null
  odds?: number
}

const DEFAULT_STAKE_MINOR = 30_000
const REFRESH_MS = 10_000
const ROTATE_MS = 20_000

export function LiveArena() {
  const router = useRouter()
  const { viewer, wallet, walletLoading, refreshWallet } = useBetSlip()
  const [session, setSession] = useState<LiveArenaSession | null>(null)
  const [games, setGames] = useState<LiveArenaGame[]>([])
  const [generatedAt, setGeneratedAt] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [bucket, setBucket] = useState(0)
  const [stakes, setStakes] = useState<Record<string, number>>({})
  const [busyCode, setBusyCode] = useState<string | null>(null)
  const [placed, setPlaced] = useState<string | null>(null)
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

  const suggestedStakeMinor = session?.stakeMinor ?? DEFAULT_STAKE_MINOR
  const shuffled = useMemo(() => {
    if (games.length < 2) return games
    return shuffleLiveGames(games, session?.sessionCode ?? 'live', bucket)
  }, [bucket, games, session?.sessionCode])

  async function place(game: LiveArenaGame) {
    if (busyCode) return
    if (!viewer.userId) return
    const stakeMinor = stakes[game.code] ?? suggestedStakeMinor
    if (!Number.isFinite(stakeMinor) || stakeMinor < MIN_STAKE_MINOR) {
      setError(`Minimum stake is ${formatTzs(MIN_STAKE_MINOR)}.`)
      return
    }
    setBusyCode(game.code)
    setError(null)
    setPlaced(null)
    try {
      const response = await fetch('/api/bet/live-arena/bet', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: game.code, stakeMinor }),
      })
      const payload = (await response.json().catch(() => ({}))) as BetResponse
      if (!response.ok) {
        setError(payload.error ?? 'Could not place this bet.')
        return
      }
      setPlaced(
        payload.ticketCode
          ? `Ticket ${payload.ticketCode} placed at ${formatOdds(payload.odds ?? game.odds)}.`
          : 'Bet placed.',
      )
      await refreshWallet()
      router.refresh()
      void load()
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setBusyCode(null)
    }
  }

  if (!session?.active || shuffled.length === 0) {
    if (loading) {
      return (
        <section className="rounded-2xl border border-border bg-surface/60 p-5 text-xs text-muted-text">
          Checking live games…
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
            Random high-odds games started by the admin · {shuffled.length} in play · positions reshuffle automatically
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
          <span className="inline-flex items-center gap-1.5">
            <Wallet className="h-3.5 w-3.5" />
            Wallet: {walletLoading && !wallet ? '…' : formatTzs(wallet?.balanceMinor ?? 0)}
          </span>
          {generatedAt ? <span>Updated {new Date(generatedAt).toLocaleTimeString()}</span> : null}
        </div>

        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shuffled.map(game => {
    const stakeMinor = stakes[game.code] ?? suggestedStakeMinor
            const insufficient = Boolean(viewer.userId && wallet && wallet.balanceMinor < stakeMinor)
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

                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-border bg-background/40 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] text-muted-text">{game.marketName}</p>
                    <p className="truncate text-xs font-bold text-accent">{game.selectionLabel}</p>
                  </div>
                  <span className="shrink-0 font-mono text-base font-black tabular-nums text-main-text">
                    {formatOdds(game.odds)}
                  </span>
                </div>

                <label className="mt-3 block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-text">
                    Your stake (TZS)
                  </span>
                  <input
                    type="number"
                    min={MIN_STAKE_MINOR}
                    max={500000}
                    step={500}
                    value={stakeMinor}
                    onChange={event => {
                      const value = Number(event.target.value)
                      setStakes(current => ({ ...current, [game.code]: value }))
                    }}
                    className="w-full rounded-xl border border-border bg-background/50 px-3 py-2 text-xs font-semibold tabular-nums outline-none focus:border-accent/60"
                  />
                </label>

                <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-text">
                  <span>Possible return {formatTzs(Math.floor(stakeMinor * game.odds))}</span>
                  <Link
                    href={game.shareUrl}
                    className="inline-flex items-center gap-1 font-semibold text-accent hover:underline"
                  >
                    Slip {game.code}
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>

                {viewer.userId ? (
                  insufficient ? (
                    <Link
                      href="/bet/deposit"
                      className="mt-3 inline-flex items-center justify-center rounded-xl border border-accent/40 bg-accent/10 px-3 py-2.5 text-xs font-bold text-accent transition-colors hover:bg-accent/20"
                    >
                      Deposit to bet
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void place(game)}
                      disabled={busyCode !== null || game.finished}
                      className="mt-3 inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2.5 text-xs font-bold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {busyCode === game.code ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      {game.finished
                        ? 'Match finished'
                        : busyCode === game.code
                          ? 'Placing bet'
                          : `Bet ${formatTzs(stakeMinor)}`}
                    </button>
                  )
                ) : (
                  <Link
                    href={`/sign-in?next=${encodeURIComponent('/bet/live')}`}
                    className="mt-3 inline-flex items-center justify-center rounded-xl border border-border px-3 py-2.5 text-xs font-bold text-main-text transition-colors hover:border-accent/40"
                  >
                    Sign in to bet
                  </Link>
                )}
              </article>
            )
          })}
        </div>

        {placed ? (
          <p className="mt-4 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
            <CircleCheck className="h-3.5 w-3.5" />
            {placed}
          </p>
        ) : null}
        {error ? (
          <p className="mt-4 flex items-center gap-1.5 text-[11px] text-red-300">
            <CircleAlert className="h-3.5 w-3.5" />
            {error}
          </p>
        ) : null}
        <p className="mt-3 text-[10px] leading-relaxed text-muted-text">
          Live prices fall as the match clock advances. Your stake is charged once and the ticket settles
          through the normal shared-slip system.
        </p>
      </div>
    </section>
  )
}
