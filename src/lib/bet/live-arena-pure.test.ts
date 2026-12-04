import { describe, expect, it } from 'vitest'
import { settleMarket } from './odds'
import {
  INACTIVE_LIVE_ARENA,
  buildArenaMarkets,
  buildHighOddsPicks,
  isLiveArenaSessionOpen,
  parseLiveArenaSession,
  shuffleLiveGames,
} from './live-arena-pure'
import {
  liveArenaActionSchema,
  liveArenaBetSchema,
  liveArenaPlaceSchema,
  liveArenaStartSchema,
} from './validation'

function sessionJson(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    ...INACTIVE_LIVE_ARENA,
    active: true,
    sessionCode: 'LA-ABC12',
    codes: ['ABC123', 'DEF456'],
    startedAt: '2026-01-01T12:00:00.000Z',
    ...overrides,
  })
}

describe('live arena helpers', () => {
  it('parses stored sessions and falls back on malformed values', () => {
    expect(parseLiveArenaSession(sessionJson()).active).toBe(true)
    expect(parseLiveArenaSession(sessionJson()).codes).toEqual(['ABC123', 'DEF456'])
    expect(parseLiveArenaSession('not-json')).toEqual(INACTIVE_LIVE_ARENA)
    expect(parseLiveArenaSession(null)).toEqual(INACTIVE_LIVE_ARENA)
  })

  it('builds only high-odds picks from the requested pool', () => {
    const picks = buildHighOddsPicks({
      count: 6,
      kickoffIso: '2026-01-01T12:00:00.000Z',
      leagueName: 'ANY',
      minOdds: 1.8,
      prefix: 'test-live-arena',
    })

    expect(picks).toHaveLength(6)
    expect(picks.every(pick => pick.odds >= 1.8)).toBe(true)
    expect(new Set(picks.map(pick => pick.fixtureId)).size).toBe(6)
  })

  it('shuffles deterministically without losing games', () => {
    const games = ['A', 'B', 'C', 'D', 'E', 'F']
    const first = shuffleLiveGames(games, 'LA-ABC12', 1)
    expect(shuffleLiveGames(games, 'LA-ABC12', 1)).toEqual(first)
    expect([...first].sort()).toEqual(games)
    expect(games).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
  })

  it('reports openness from the active flag and endsAt', () => {
    const session = parseLiveArenaSession(
      sessionJson({ endsAt: '2026-01-01T12:30:00.000Z' }),
    )
    const during = Date.parse('2026-01-01T12:10:00.000Z')
    const after = Date.parse('2026-01-01T12:30:00.000Z')

    expect(isLiveArenaSessionOpen(session, during)).toBe(true)
    expect(isLiveArenaSessionOpen(session, after)).toBe(false)
    expect(isLiveArenaSessionOpen({ ...session, active: false }, during)).toBe(false)
    expect(isLiveArenaSessionOpen({ ...session, endsAt: null }, during)).toBe(true)
  })

  it('builds every supported market for a live game', () => {
    const markets = buildArenaMarkets()
    expect(markets.length).toBeGreaterThan(4)
    expect(markets.some(market => market.marketId === '1x2')).toBe(true)
    expect(markets.some(market => market.marketId === 'btts')).toBe(true)
    expect(
      markets.every(market =>
        market.selections.every(selection => settleMarket(selection.selectionId, 2, 1) !== null),
      ),
    ).toBe(true)
  })

  it('reduces every live price by the in-play factor', () => {
    const full = buildArenaMarkets(1)
    const reduced = buildArenaMarkets(0.5)
    const find = (markets: ReturnType<typeof buildArenaMarkets>, id: string) =>
      markets.flatMap(market => market.selections).find(selection => selection.selectionId === id)

    const fullHome = find(full, 'HOME')
    const reducedHome = find(reduced, 'HOME')
    expect(fullHome).toBeDefined()
    expect(reducedHome).toBeDefined()
    expect(reducedHome!.odds).toBeLessThan(fullHome!.odds)
    expect(reducedHome!.baseOdds).toBe(fullHome!.baseOdds)
  })

  it('validates admin and bet inputs', () => {
    expect(liveArenaStartSchema.parse({}).gamesCount).toBe(6)
    expect(liveArenaStartSchema.safeParse({ gamesCount: 1 }).success).toBe(false)
    expect(liveArenaActionSchema.safeParse({ action: 'stop' }).success).toBe(true)
    expect(liveArenaActionSchema.safeParse({ action: 'pause' }).success).toBe(false)
    expect(liveArenaBetSchema.safeParse({ code: 'ABC123', stakeMinor: 30_000 }).success).toBe(true)
    expect(liveArenaBetSchema.safeParse({ code: 'ABC123', stakeMinor: 0 }).success).toBe(false)
    expect(
      liveArenaPlaceSchema.safeParse({
        stakeMinor: 30_000,
        selections: [{ code: 'ABC123', marketId: '1x2', selectionId: 'HOME' }],
      }).success,
    ).toBe(true)
    expect(
      liveArenaPlaceSchema.safeParse({
        stakeMinor: 30_000,
        selections: [
          { code: 'ABC123', marketId: '1x2', selectionId: 'HOME' },
          { code: 'ABC123', marketId: '1x2', selectionId: 'DRAW' },
        ],
      }).success,
    ).toBe(false)
  })
})
