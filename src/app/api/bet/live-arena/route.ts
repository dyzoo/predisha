import { json } from '@/lib/api'
import { handleBetError } from '@/lib/bet/errors'
import { getLiveArenaGames } from '@/lib/bet/live-arena'

export async function GET() {
  try {
    const arena = await getLiveArenaGames()
    return json({
      active: arena.session.active,
      session: arena.session,
      games: arena.games,
      generatedAt: new Date().toISOString(),
    })
  } catch (error) {
    return handleBetError(error)
  }
}
