import { json } from '@/lib/api'
import { handleBetError } from '@/lib/bet/errors'
import { getLiveArenaGames } from '@/lib/bet/live-arena'

export async function GET() {
  try {
    const arena = await getLiveArenaGames()
    return json({
      active: arena.session.active,
      session: {
        sessionCode: arena.session.sessionCode,
        title: arena.session.title,
        startedAt: arena.session.startedAt,
        endsAt: arena.session.endsAt,
        gamesCount: arena.session.gamesCount,
        leagueName: arena.session.leagueName,
      },
      games: arena.games,
      generatedAt: new Date().toISOString(),
    })
  } catch (error) {
    return handleBetError(error)
  }
}
