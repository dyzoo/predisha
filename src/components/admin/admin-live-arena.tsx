'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import {
  CircleAlert,
  CircleCheck,
  ExternalLink,
  Loader2,
  Radio,
  Shuffle,
  Square,
} from 'lucide-react'
import { formatDateTimeLabel, formatOdds, formatTzs } from '@/lib/bet/format'
import type { LiveArenaSession } from '@/lib/bet/live-arena-pure'
import { RANDOM_TEAM_GROUPS } from '@/lib/bet/random-teams'

interface ArenaResponse {
  error?: string
  session?: LiveArenaSession
}

export function AdminLiveArena({ session: initial }: { session: LiveArenaSession }) {
  const router = useRouter()
  const [session, setSession] = useState(initial)
  const [gamesCount, setGamesCount] = useState(initial.gamesCount)
  const [leagueName, setLeagueName] = useState(initial.leagueName)
  const [minOdds, setMinOdds] = useState(initial.minOdds)
  const [durationMinutes, setDurationMinutes] = useState(initial.durationMinutes)
  const [stakeMinor, setStakeMinor] = useState(initial.stakeMinor)
  const [busy, setBusy] = useState<'start' | 'stop' | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function act(action: 'start' | 'stop') {
    if (busy) return
    setBusy(action)
    setError(null)
    setMessage(null)
    try {
      const response = await fetch('/api/admin/live-arena', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'start'
            ? {
                settings: {
                  gamesCount,
                  leagueName,
                  minOdds,
                  durationMinutes,
                  stakeMinor,
                },
              }
            : {}),
        }),
      })
      const payload = (await response.json().catch(() => ({}))) as ArenaResponse
      if (!response.ok || !payload.session) {
        setError(payload.error ?? `Could not ${action} the live arena.`)
        return
      }
      setSession(payload.session)
      setMessage(
        action === 'start'
          ? `Live arena started with ${payload.session.codes.length} random games.`
          : 'Live arena stopped and all games were closed.',
      )
      router.refresh()
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-main-text">
            <Radio className="h-4 w-4 text-emerald-300" />
            Live arena
          </h2>
          <p className="mt-2 max-w-2xl text-xs leading-relaxed text-muted-text">
            Generate high-odds games from the random team pools and start every match instantly.
            Nothing appears on /bet/live until you press start. Stopping the arena closes every game
            and freezes new stakes.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${
            session.active
              ? 'border-red-700/30 bg-red-700/15 text-red-300'
              : 'border-border bg-background/40 text-muted-text'
          }`}
        >
          {session.active ? 'Live now' : 'Off air'}
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-text">
            Games
          </span>
          <input
            type="number"
            min={2}
            max={12}
            value={gamesCount}
            onChange={event => setGamesCount(Number(event.target.value))}
            className="w-full rounded-xl border border-border bg-background/50 px-3 py-2 text-xs font-semibold tabular-nums outline-none focus:border-emerald-400/60"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-text">
            Team pool
          </span>
          <select
            value={leagueName}
            onChange={event => setLeagueName(event.target.value)}
            className="w-full rounded-xl border border-border bg-background/50 px-3 py-2 text-xs font-semibold outline-none focus:border-emerald-400/60"
          >
            <option value="ANY">Any league</option>
            {RANDOM_TEAM_GROUPS.map(group => (
              <option key={group.name} value={group.name}>
                {group.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-text">
            Minimum odds
          </span>
          <input
            type="number"
            min={1.2}
            max={10}
            step={0.1}
            value={minOdds}
            onChange={event => setMinOdds(Number(event.target.value))}
            className="w-full rounded-xl border border-border bg-background/50 px-3 py-2 text-xs font-semibold tabular-nums outline-none focus:border-emerald-400/60"
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-text">
            Match length (min)
          </span>
          <input
            type="number"
            min={5}
            max={180}
            value={durationMinutes}
            onChange={event => setDurationMinutes(Number(event.target.value))}
            className="w-full rounded-xl border border-border bg-background/50 px-3 py-2 text-xs font-semibold tabular-nums outline-none focus:border-emerald-400/60"
          />
        </label>
      </div>

      <label className="mt-3 block max-w-xs">
        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-muted-text">
          Suggested stake (TZS)
        </span>
        <input
          type="number"
          min={500}
          max={500000}
          step={100}
          value={stakeMinor}
          onChange={event => setStakeMinor(Number(event.target.value))}
          className="w-full rounded-xl border border-border bg-background/50 px-3 py-2 text-xs font-semibold tabular-nums outline-none focus:border-emerald-400/60"
        />
      </label>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void act('start')}
          disabled={busy !== null}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy === 'start' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Shuffle className="h-3.5 w-3.5" />}
          {session.active ? 'Restart live games' : 'Start live games'}
        </button>
        {session.active ? (
          <button
            type="button"
            onClick={() => void act('stop')}
            disabled={busy !== null}
            className="inline-flex items-center gap-2 rounded-xl border border-red-700/30 bg-red-700/10 px-4 py-2.5 text-xs font-bold text-red-300 transition-colors hover:bg-red-700/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === 'stop' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />}
            Stop live games
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-red-300">
          <CircleAlert className="h-3.5 w-3.5" />
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-emerald-300">
          <CircleCheck className="h-3.5 w-3.5" />
          {message}
        </p>
      ) : null}

      {session.active ? (
        <div className="mt-4 rounded-xl border border-emerald-500/20 bg-background/40 p-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-muted-text">
            <span className="font-bold text-emerald-300">{session.sessionCode}</span>
            <span>Started {formatDateTimeLabel(session.startedAt)}</span>
            <span>Ends {session.endsAt ? formatDateTimeLabel(session.endsAt) : '—'}</span>
            <span>Min odds {formatOdds(session.minOdds)}</span>
            <span>Suggested stake {formatTzs(session.stakeMinor)}</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {session.codes.map(code => (
              <Link
                key={code}
                href={`/bet/share/${code}`}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface/60 px-2 py-1 font-mono text-[10px] font-bold text-main-text transition-colors hover:border-emerald-400/50"
              >
                {code}
                <ExternalLink className="h-3 w-3" />
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  )
}
