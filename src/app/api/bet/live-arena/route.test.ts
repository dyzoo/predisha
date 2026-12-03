import { beforeEach, describe, expect, it, vi } from 'vitest'
import { INACTIVE_LIVE_ARENA, type LiveArenaSession } from '@/lib/bet/live-arena-pure'

const getLiveArenaGames = vi.hoisted(() => vi.fn())

vi.mock('@/lib/bet/live-arena', () => ({ getLiveArenaGames }))

import { GET } from './route'

const activeSession: LiveArenaSession = {
  ...INACTIVE_LIVE_ARENA,
  active: true,
  sessionCode: 'LA-3G7H9',
  codes: ['ABC123'],
  minOdds: 1.8,
  stakeMinor: 30_000,
  startedAt: '2026-01-01T12:00:00.000Z',
  endsAt: '2026-01-01T12:33:00.000Z',
}

describe('GET /api/bet/live-arena', () => {
  beforeEach(() => {
    getLiveArenaGames.mockReset()
  })

  it('returns the full session the live arena client reads', async () => {
    getLiveArenaGames.mockResolvedValue({ session: activeSession, games: [] })

    const response = await GET()
    const payload = (await response.json()) as {
      active: boolean
      session: LiveArenaSession
    }

    expect(payload.active).toBe(true)
    expect(payload.session).toMatchObject({
      active: true,
      sessionCode: 'LA-3G7H9',
      codes: ['ABC123'],
      minOdds: 1.8,
      stakeMinor: 30_000,
      endsAt: '2026-01-01T12:33:00.000Z',
    })
  })
})
