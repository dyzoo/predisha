import { prisma } from '@/lib/prisma'
import { placeBetFromSelections } from './bets'
import { BetError } from './errors'
import { applyInPlayOdds } from './in-play'
import {
  buildArenaMarkets,
  buildHighOddsPicks,
  INACTIVE_LIVE_ARENA,
  isLiveArenaSessionOpen,
  LIVE_ARENA_SETTING_KEY,
  parseLiveArenaSession,
  type LiveArenaGame,
  type LiveArenaSession,
} from './live-arena-pure'
import { matchClock, matchSegments } from './match-clock'
import { randomCode } from './random'
import {
  closeAdminBetSlip,
  createAdminBetSlip,
  getAdminBetSlipByCode,
  startAdminSlipSimulation,
  type AdminBetSlipView,
} from './slips'
import { getMinStakeMinor } from './stake-settings'
import { simulatedScore } from './simulation'
import type { BetTicketView, TicketSelection } from './types'

export type { LiveArenaGame, LiveArenaSession } from './live-arena-pure'
export { LIVE_ARENA_SETTING_KEY } from './live-arena-pure'

export interface LiveArenaStartInput {
  gamesCount: number
  leagueName: string
  minOdds: number
  durationMinutes: number
  stakeMinor: number
  actorId: string
  now?: Date
}

export interface LiveArenaStopInput {
  actorId: string
  now?: Date
}

export async function getLiveArenaSession(): Promise<LiveArenaSession> {
  try {
    const row = await prisma.platformSetting.findUnique({
      where: { key: LIVE_ARENA_SETTING_KEY },
    })
    return parseLiveArenaSession(row?.value)
  } catch {
    return INACTIVE_LIVE_ARENA
  }
}

async function persistSession(input: {
  session: LiveArenaSession
  actorId: string
  action: string
  now: Date
  ipAddress?: string | null
}): Promise<LiveArenaSession> {
  await prisma.$transaction(async tx => {
    await tx.platformSetting.upsert({
      where: { key: LIVE_ARENA_SETTING_KEY },
      update: { value: JSON.stringify(input.session), updatedBy: input.actorId },
      create: {
        key: LIVE_ARENA_SETTING_KEY,
        value: JSON.stringify(input.session),
        updatedBy: input.actorId,
      },
    })
    await tx.adminAuditLog.create({
      data: {
        actorId: input.actorId,
        action: input.action,
        target: LIVE_ARENA_SETTING_KEY,
        ipAddress: input.ipAddress ?? null,
        metadata: {
          sessionCode: input.session.sessionCode,
          codes: input.session.codes,
          active: input.session.active,
        },
      },
    })
  })
  return input.session
}

async function closeSessionSlips(session: LiveArenaSession, actorId: string, now: Date) {
  await Promise.all(
    session.codes.map(async code => {
      try {
        const slip = await getAdminBetSlipByCode(code, now)
        await closeAdminBetSlip({
          id: slip.id,
          actorId,
          now,
          reason: 'Live arena session ended.',
        })
      } catch {
        return
      }
    }),
  )
}

export async function startLiveArenaSession(
  input: LiveArenaStartInput,
): Promise<LiveArenaSession> {
  const now = input.now ?? new Date()
  const previous = await getLiveArenaSession()
  const prefix = `arena-${now.getTime()}-${randomCode(4)}`
  const picks = buildHighOddsPicks({
    count: input.gamesCount,
    kickoffIso: now.toISOString(),
    leagueName: input.leagueName,
    minOdds: input.minOdds,
    prefix,
  })
  if (picks.length < input.gamesCount) {
    throw new BetError(
      'No high-odds teams are available for this league. Try another pool or lower the minimum odds.',
      422,
      'LIVE_ARENA_NO_PICKS',
    )
  }

  if (previous.active) await closeSessionSlips(previous, input.actorId, now)

  const codes: string[] = []
  for (const pick of picks) {
    const slip = await createAdminBetSlip({
      createdBy: input.actorId,
      title: `Live: ${pick.fixtureLabel}`,
      stakeMinor: input.stakeMinor,
      timeMode: 'SIMULATED',
      selectionSource: 'RANDOM',
      manualKickoffAt: now.toISOString(),
      simulatedDurationMinutes: input.durationMinutes,
      now,
      selections: [
        {
          fixtureId: pick.fixtureId,
          fixtureLabel: pick.fixtureLabel,
          competition: pick.competition,
          kickoffIso: pick.kickoffIso,
          marketId: pick.marketId,
          marketName: pick.marketName,
          selectionId: pick.selectionId,
          selectionLabel: pick.selectionLabel,
          odds: pick.odds,
          probability: pick.probability,
          custom: true,
        },
      ],
    })
    await startAdminSlipSimulation({ id: slip.id, actorId: input.actorId, now, mode: 'FORCED' })
    codes.push(slip.code)
  }

  const session: LiveArenaSession = {
    active: true,
    sessionCode: `LA-${randomCode(5)}`,
    title: `Live arena ${new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(now)}`,
    codes,
    gamesCount: input.gamesCount,
    leagueName: input.leagueName,
    minOdds: input.minOdds,
    durationMinutes: input.durationMinutes,
    stakeMinor: input.stakeMinor,
    startedAt: now.toISOString(),
    endsAt: new Date(
      now.getTime() + matchSegments({ durationMinutes: input.durationMinutes }).fullTime * 60_000,
    ).toISOString(),
    stoppedAt: null,
  }
  return persistSession({
    session,
    actorId: input.actorId,
    action: 'admin.liveArena.start',
    now,
  })
}

export async function stopLiveArenaSession(input: LiveArenaStopInput): Promise<LiveArenaSession> {
  const now = input.now ?? new Date()
  const previous = await getLiveArenaSession()
  if (previous.active) await closeSessionSlips(previous, input.actorId, now)
  const session: LiveArenaSession = {
    ...previous,
    active: false,
    codes: [],
    startedAt: previous.startedAt || now.toISOString(),
    stoppedAt: now.toISOString(),
  }
  return persistSession({
    session,
    actorId: input.actorId,
    action: 'admin.liveArena.stop',
    now,
  })
}

function gameFromSlip(slip: AdminBetSlipView, now: Date): LiveArenaGame | null {
  const selection = slip.selections[0]
  if (!selection || slip.status === 'CLOSED') return null
  const clock = slip.clock
  const clockState = clock ? matchClock(clock, now.getTime()) : slip.matchClock
  const live = Boolean(clockState?.live || slip.inPlay)
  if (!live) return null
  const pricing = clock ? applyInPlayOdds(slip.selections, clock, now.getTime()) : null
  const adjusted = pricing?.selections[0] ?? selection
  const factor = pricing?.factor ?? 1
  const score =
    selection.liveScore ??
    (clock && clockState ? simulatedScore(adjusted, clock, clockState.minute) : null)
  const [home = 'Home', away = 'Away'] = selection.fixtureLabel.split(/\s+vs\.?\s+/i)

  return {
    code: slip.code,
    title: slip.title ?? `Live game ${slip.code}`,
    competition: selection.competition || slip.title || 'Live arena',
    fixtureId: selection.fixtureId,
    fixtureLabel: selection.fixtureLabel,
    kickoffIso: selection.kickoffIso,
    home,
    away,
    marketId: adjusted.marketId,
    marketName: adjusted.marketName,
    selectionId: adjusted.selectionId,
    selectionLabel: adjusted.selectionLabel,
    baseOdds: adjusted.baseOdds ?? adjusted.odds,
    odds: adjusted.odds,
    minute: clockState?.minute ?? selection.liveMinute ?? null,
    clockLabel: clockState?.label ?? null,
    score,
    live,
    finished: Boolean(clockState?.finished),
    shareUrl: `/bet/share/${slip.code}`,
    markets: buildArenaMarkets(factor),
  }
}

export async function getLiveArenaGames(now: Date = new Date()): Promise<{
  session: LiveArenaSession
  games: LiveArenaGame[]
}> {
  const session = await getLiveArenaSession()
  if (!isLiveArenaSessionOpen(session, now.getTime()) || session.codes.length === 0) {
    return { session, games: [] }
  }
  const slips = await Promise.all(
    session.codes.map(code => getAdminBetSlipByCode(code, now).catch(() => null)),
  )
  return {
    session,
    games: slips
      .map(slip => (slip ? gameFromSlip(slip, now) : null))
      .filter((game): game is LiveArenaGame => Boolean(game)),
  }
}

export async function assertLiveArenaBetCode(code: string, now = new Date()): Promise<void> {
  const session = await getLiveArenaSession()
  if (
    !isLiveArenaSessionOpen(session, now.getTime()) ||
    !session.codes.includes(code)
  ) {
    throw new BetError('This live game is no longer open for betting.', 409, 'LIVE_ARENA_CLOSED')
  }
  await getAdminBetSlipByCode(code, now)
}

export async function assertLiveArenaStakeMinor(
  stakeMinor: number,
  now = new Date(),
): Promise<number> {
  const session = await getLiveArenaSession()
  if (!isLiveArenaSessionOpen(session, now.getTime())) {
    throw new BetError('This live arena is no longer open for betting.', 409, 'LIVE_ARENA_CLOSED')
  }
  const floor = Math.max(await getMinStakeMinor(), session.stakeMinor)
  if (stakeMinor < floor) {
    throw new BetError(
      `Minimum stake for this live arena is ${floor} TZS.`,
      422,
      'BAD_STAKE',
      { minimum: floor },
    )
  }
  return floor
}

export interface LiveArenaBetSelectionInput {
  code: string
  marketId: string
  selectionId: string
}

export async function placeLiveArenaBet(input: {
  userId: string
  stakeMinor: number
  selections: LiveArenaBetSelectionInput[]
  now?: Date
}): Promise<BetTicketView> {
  const now = input.now ?? new Date()
  const session = await getLiveArenaSession()
  if (!isLiveArenaSessionOpen(session, now.getTime())) {
    throw new BetError('This live arena is no longer open for betting.', 409, 'LIVE_ARENA_CLOSED')
  }

  const floor = Math.max(await getMinStakeMinor(), session.stakeMinor)
  if (input.stakeMinor < floor) {
    throw new BetError(
      `Minimum stake for this live arena is ${floor} TZS.`,
      422,
      'BAD_STAKE',
      { minimum: floor },
    )
  }

  const seen = new Set<string>()
  const codes: string[] = []
  for (const selection of input.selections) {
    const code = selection.code.trim().toUpperCase()
    const key = `${code}:${selection.marketId}`
    if (seen.has(key)) {
      throw new BetError('Choose only one selection per market.', 422, 'DUPLICATE_MARKET')
    }
    seen.add(key)
    if (!session.codes.includes(code)) {
      throw new BetError('This live game is no longer open for betting.', 409, 'LIVE_ARENA_CLOSED')
    }
    if (!codes.includes(code)) codes.push(code)
  }

  const slipByCode = new Map(
    await Promise.all(
      codes.map(async code => {
        const slip = await getAdminBetSlipByCode(code, now)
        return [code, slip] as const
      }),
    ),
  )

  const ticketSelections: TicketSelection[] = []
  for (const requested of input.selections) {
    const code = requested.code.trim().toUpperCase()
    const slip = slipByCode.get(code)
    const base = slip?.selections[0]
    if (!slip || !base || slip.status === 'CLOSED' || slip.frozen) {
      throw new BetError('This live game is no longer open for betting.', 409, 'LIVE_ARENA_CLOSED')
    }
    const clock = slip.clock
    if (!clock) {
      throw new BetError('This live game has not started yet.', 409, 'LIVE_ARENA_NOT_STARTED')
    }
    const clockState = matchClock(clock, now.getTime())
    if (!clockState.live) {
      throw new BetError('This live game is no longer open for betting.', 409, 'LIVE_ARENA_CLOSED')
    }

    const factor = applyInPlayOdds([base], clock, now.getTime()).factor
    const market = buildArenaMarkets(factor).find(item => item.marketId === requested.marketId)
    const option = market?.selections.find(item => item.selectionId === requested.selectionId)
    if (!market || !option) {
      throw new BetError('That live market selection is not available.', 422, 'UNKNOWN_SELECTION')
    }

    ticketSelections.push({
      fixtureId: base.fixtureId,
      fixtureLabel: base.fixtureLabel,
      competition: base.competition,
      kickoffIso: base.kickoffIso,
      marketId: market.marketId,
      marketName: market.marketName,
      selectionId: option.selectionId,
      selectionLabel: option.label,
      odds: option.odds,
      baseOdds: option.baseOdds,
      inPlayFactor: factor,
      probability: option.probability,
      result: 'PENDING',
      finalScore: null,
      demoResult: false,
      simulation: { ...clock, scoreSelectionId: base.selectionId },
    })
  }

  return placeBetFromSelections(input.userId, {
    stakeMinor: input.stakeMinor,
    selections: ticketSelections,
    reference: `live-arena:${session.sessionCode}:${now.getTime()}`,
    note: `Live arena ${session.sessionCode}`,
  })
}
