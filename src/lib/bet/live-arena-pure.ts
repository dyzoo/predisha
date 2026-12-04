import { marketNameForId, oddsForProbability } from './odds'
import {
  buildRandomSelections,
  RANDOM_MARKET_SPECS,
  type RandomSelectionDraft,
} from './random-teams'
import { hashString, mulberry32 } from './random-pure'
import { z } from 'zod'

export const LIVE_ARENA_SETTING_KEY = 'bet.liveArena'

export const liveArenaSessionSchema = z.object({
  active: z.boolean(),
  sessionCode: z.string().trim().min(1).max(40),
  title: z.string().trim().max(120),
  codes: z.array(z.string().regex(/^[A-Z0-9]{6}$/)).max(12),
  gamesCount: z.number().int().min(2).max(12),
  leagueName: z.string().trim().min(1).max(120),
  minOdds: z.number().min(1.2).max(10),
  durationMinutes: z.number().int().min(5).max(180),
  stakeMinor: z.number().int().min(500),
  startedAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable(),
  stoppedAt: z.string().datetime().nullable(),
})

export type LiveArenaSession = z.infer<typeof liveArenaSessionSchema>

export const INACTIVE_LIVE_ARENA: LiveArenaSession = {
  active: false,
  sessionCode: '',
  title: 'Live arena',
  codes: [],
  gamesCount: 6,
  leagueName: 'ANY',
  minOdds: 1.8,
  durationMinutes: 30,
  stakeMinor: 1000,
  startedAt: '',
  endsAt: null,
  stoppedAt: null,
}

export interface LiveArenaMarketSelection {
  selectionId: string
  label: string
  probability: number
  baseOdds: number
  odds: number
}

export interface LiveArenaMarket {
  marketId: string
  marketName: string
  selections: LiveArenaMarketSelection[]
}

export interface LiveArenaGame {
  code: string
  title: string
  competition: string
  fixtureId: string
  fixtureLabel: string
  kickoffIso: string
  home: string
  away: string
  marketId: string
  marketName: string
  selectionId: string
  selectionLabel: string
  baseOdds: number
  odds: number
  minute: number | null
  clockLabel: string | null
  score: { home: number; away: number } | null
  live: boolean
  finished: boolean
  shareUrl: string
  markets: LiveArenaMarket[]
}

function roundArenaOdds(value: number): number {
  return Math.max(1.01, Math.round(value * 100) / 100)
}

export function buildArenaMarkets(inPlayFactor = 1): LiveArenaMarket[] {
  const factor = Number.isFinite(inPlayFactor) ? Math.max(0, inPlayFactor) : 1
  const groups = new Map<string, LiveArenaMarket>()
  for (const spec of RANDOM_MARKET_SPECS) {
    const baseOdds = oddsForProbability(spec.probability)
    const market = groups.get(spec.marketId) ?? {
      marketId: spec.marketId,
      marketName: marketNameForId(spec.marketId),
      selections: [],
    }
    market.selections.push({
      selectionId: spec.selectionId,
      label: spec.selectionLabel,
      probability: spec.probability,
      baseOdds,
      odds: roundArenaOdds(baseOdds * factor),
    })
    groups.set(spec.marketId, market)
  }
  return [...groups.values()]
}

export function parseLiveArenaSession(value: string | null | undefined): LiveArenaSession {
  if (!value) return { ...INACTIVE_LIVE_ARENA }
  try {
    const parsed = liveArenaSessionSchema.safeParse(JSON.parse(value))
    return parsed.success ? parsed.data : { ...INACTIVE_LIVE_ARENA }
  } catch {
    return { ...INACTIVE_LIVE_ARENA }
  }
}

export function isLiveArenaSessionOpen(
  session: LiveArenaSession,
  now: number = Date.now(),
): boolean {
  if (!session.active) return false
  if (!session.endsAt) return true
  const endsAt = new Date(session.endsAt).getTime()
  return Number.isNaN(endsAt) ? true : endsAt > now
}

export function buildHighOddsPicks({
  count,
  kickoffIso,
  leagueName,
  minOdds,
  prefix,
}: {
  count: number
  kickoffIso: string
  leagueName: string
  minOdds: number
  prefix: string
}): RandomSelectionDraft[] {
  const pool = buildRandomSelections({
    count: Math.min(80, count * 8),
    kickoffIso,
    leagueName,
    prefix,
  })
  return pool
    .filter(pick => oddsForProbability(pick.probability) >= minOdds && pick.odds >= minOdds)
    .slice(0, count)
}

export function shuffleLiveGames<T>(games: T[], seed: string, bucket: number): T[] {
  const random = mulberry32(hashString(`${seed}:${bucket}`))
  const shuffled = [...games]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    const current = shuffled[index]!
    shuffled[index] = shuffled[swap]!
    shuffled[swap] = current
  }
  return shuffled
}
