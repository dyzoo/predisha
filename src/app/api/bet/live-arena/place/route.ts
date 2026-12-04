import { json } from '@/lib/api'
import { handleBetError } from '@/lib/bet/errors'
import { placeLiveArenaBet } from '@/lib/bet/live-arena'
import { getBetMode } from '@/lib/bet/mode'
import { guardMutation, readJson, requireViewer } from '@/lib/bet/security'
import { getWalletView } from '@/lib/bet/wallet'
import { liveArenaPlaceSchema } from '@/lib/bet/validation'

export async function POST(request: Request) {
  try {
    guardMutation(request, 'live-arena-place', 20, 60_000)
    const viewer = await requireViewer()
    const input = await readJson(request, liveArenaPlaceSchema)
    const ticket = await placeLiveArenaBet({
      userId: viewer.userId,
      stakeMinor: input.stakeMinor,
      selections: input.selections,
    })
    return json(
      {
        ticket,
        wallet: await getWalletView(viewer.userId),
        mode: await getBetMode(),
      },
      { status: 201 },
    )
  } catch (error) {
    return handleBetError(error)
  }
}
