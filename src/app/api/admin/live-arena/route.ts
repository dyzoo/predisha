import { json } from '@/lib/api'
import { getAdminAccess } from '@/lib/auth/admin'
import { isSameOrigin } from '@/lib/auth/origin'
import { handleBetError } from '@/lib/bet/errors'
import {
  getLiveArenaGames,
  getLiveArenaSession,
  startLiveArenaSession,
  stopLiveArenaSession,
} from '@/lib/bet/live-arena'
import { readJson } from '@/lib/bet/security'
import { liveArenaActionSchema, liveArenaStartSchema } from '@/lib/bet/validation'

async function requireAdmin() {
  const access = await getAdminAccess()
  if (access.status === 'unconfigured') {
    return {
      error: json({ error: 'Admin is not configured on this deployment yet.' }, { status: 503 }),
    }
  }
  if (access.status !== 'ok' || !access.viewer.userId) {
    return { error: json({ error: 'Admin access required.' }, { status: 403 }) }
  }
  return { actorId: access.viewer.userId }
}

export async function GET() {
  try {
    const guard = await requireAdmin()
    if ('error' in guard) return guard.error
    const [session, arena] = await Promise.all([getLiveArenaSession(), getLiveArenaGames()])
    return json({ session, games: arena.games })
  } catch (error) {
    return handleBetError(error)
  }
}

export async function POST(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      return json({ error: 'Invalid origin.' }, { status: 403 })
    }
    const guard = await requireAdmin()
    if ('error' in guard) return guard.error
    const input = await readJson(request, liveArenaActionSchema)
    const now = new Date()

    if (input.action === 'stop') {
      const session = await stopLiveArenaSession({ actorId: guard.actorId, now })
      return json({ session })
    }

    const current = await getLiveArenaSession()
    const parsed = liveArenaStartSchema.safeParse({
      gamesCount: current.gamesCount,
      leagueName: current.leagueName,
      minOdds: current.minOdds,
      durationMinutes: current.durationMinutes,
      stakeMinor: current.stakeMinor,
      ...input.settings,
    })
    if (!parsed.success) {
      return json(
        { error: parsed.error.issues[0]?.message ?? 'Check the live arena settings.' },
        { status: 422 },
      )
    }
    const session = await startLiveArenaSession({
      ...parsed.data,
      actorId: guard.actorId,
      now,
    })
    return json({ session })
  } catch (error) {
    return handleBetError(error)
  }
}
