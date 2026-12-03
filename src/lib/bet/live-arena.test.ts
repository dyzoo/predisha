import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  value: null as string | null,
  findSetting: vi.fn(),
  upsert: vi.fn(),
  audit: vi.fn(),
  transaction: vi.fn(),
  createSlip: vi.fn(),
  startSim: vi.fn(),
  getSlip: vi.fn(),
  closeSlip: vi.fn(),
  randomCode: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    platformSetting: { findUnique: state.findSetting },
    adminAuditLog: { create: state.audit },
    $transaction: state.transaction,
  },
}))

vi.mock('./random', () => ({ randomCode: state.randomCode }))

vi.mock('./slips', () => ({
  createAdminBetSlip: state.createSlip,
  startAdminSlipSimulation: state.startSim,
  getAdminBetSlipByCode: state.getSlip,
  closeAdminBetSlip: state.closeSlip,
}))

import { BetError } from './errors'
import { INACTIVE_LIVE_ARENA } from './live-arena-pure'
import {
  assertLiveArenaBetCode,
  getLiveArenaGames,
  startLiveArenaSession,
  stopLiveArenaSession,
} from './live-arena'

const now = new Date('2026-01-01T12:00:00.000Z')

function storedSession(codes = ['SLI001']) {
  return JSON.stringify({
    ...INACTIVE_LIVE_ARENA,
    active: true,
    sessionCode: 'LA-ABC12',
    codes,
    startedAt: now.toISOString(),
    endsAt: new Date(now.getTime() + 30 * 60_000).toISOString(),
  })
}

function slipView(code = 'SLI001') {
  return {
    id: `id-${code}`,
    code,
    title: `Live: Alpha vs Beta`,
    status: 'OPEN',
    clock: {
      liveStartedAt: now.toISOString(),
      durationMinutes: 30,
      seed: 'seed-1',
      kickoffIso: now.toISOString(),
    },
    inPlay: true,
    matchClock: null,
    selections: [
      {
        fixtureId: 'custom-live-1',
        fixtureLabel: 'Alpha vs Beta',
        competition: 'Live arena',
        kickoffIso: now.toISOString(),
        marketId: 'custom-goals',
        marketName: 'Goals',
        selectionId: 'GOALS_OVER_0_5',
        selectionLabel: 'Over 0.5 goals',
        odds: 2.2,
        baseOdds: 2.2,
        probability: 0.45,
        result: 'PENDING',
        finalScore: null,
        demoResult: true,
      },
    ],
  }
}

describe('live arena server state', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.value = null
    state.findSetting.mockImplementation(async () =>
      state.value === null ? null : { key: 'bet.liveArena', value: state.value },
    )
    state.transaction.mockImplementation(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({
        platformSetting: { upsert: state.upsert },
        adminAuditLog: { create: state.audit },
      }),
    )
    state.randomCode.mockReturnValue('ABC12')
    state.createSlip.mockImplementation(async ({ title }: { title?: string }) => ({
      id: `id-${state.createSlip.mock.calls.length}`,
      code: `SLI${String(state.createSlip.mock.calls.length).padStart(3, '0')}`,
      title,
    }))
    state.startSim.mockResolvedValue(undefined)
    state.getSlip.mockResolvedValue(slipView())
    state.closeSlip.mockResolvedValue(undefined)
  })

  it('starts every game and persists an active session', async () => {
    const session = await startLiveArenaSession({
      gamesCount: 3,
      leagueName: 'ANY',
      minOdds: 1.5,
      durationMinutes: 30,
      stakeMinor: 30_000,
      actorId: 'admin-1',
      now,
    })

    expect(state.createSlip).toHaveBeenCalledTimes(3)
    expect(state.startSim).toHaveBeenCalledTimes(3)
    expect(session.active).toBe(true)
    expect(session.codes).toHaveLength(3)
    expect(session.endsAt).toBe(new Date(now.getTime() + 33 * 60_000).toISOString())
    expect(state.upsert).toHaveBeenCalledTimes(1)
    expect(state.audit).toHaveBeenCalledTimes(1)
  })

  it('closes every slip and clears the codes when stopped', async () => {
    state.value = storedSession(['SLI001', 'SLI002'])
    const session = await stopLiveArenaSession({ actorId: 'admin-1', now })

    expect(state.closeSlip).toHaveBeenCalledTimes(2)
    expect(session.active).toBe(false)
    expect(session.codes).toEqual([])
    expect(session.stoppedAt).toBe(now.toISOString())
  })

  it('returns live games with clock-adjusted odds', async () => {
    state.value = storedSession()
    const at = new Date(now.getTime() + 10 * 60_000)
    const arena = await getLiveArenaGames(at)

    expect(arena.games).toHaveLength(1)
    expect(arena.games[0]?.live).toBe(true)
    expect(arena.games[0]?.odds).toBeLessThan(2.2)
    expect(arena.games[0]?.shareUrl).toBe('/bet/share/SLI001')
  })

  it('rejects bets for inactive sessions', async () => {
    await expect(assertLiveArenaBetCode('SLI001', now)).rejects.toMatchObject({
      code: 'LIVE_ARENA_CLOSED',
    } satisfies Partial<BetError>)
  })

  it('stops serving games and betting once the session ends', async () => {
    state.value = storedSession()
    const after = new Date(now.getTime() + 40 * 60_000)
    const arena = await getLiveArenaGames(after)

    expect(arena.games).toEqual([])
    await expect(assertLiveArenaBetCode('SLI001', after)).rejects.toMatchObject({
      code: 'LIVE_ARENA_CLOSED',
    } satisfies Partial<BetError>)
  })
})
