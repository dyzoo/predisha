import { json } from '@/lib/api'
import { getViewer } from '@/lib/auth/session'
import { handleBetError } from '@/lib/bet/errors'
import { assertLiveArenaBetCode, assertLiveArenaStakeMinor } from '@/lib/bet/live-arena'
import { guardMutation } from '@/lib/bet/security'
import { startSlipPayment } from '@/lib/bet/slip-payments'
import { liveArenaBetSchema } from '@/lib/bet/validation'

export async function POST(request: Request) {
  try {
    guardMutation(request, 'live-arena-bet', 12, 60_000)
    const viewer = await getViewer()
    if (!viewer.userId) {
      return json({ error: 'Sign in before placing a live game bet.' }, { status: 401 })
    }
    const body = await request.json().catch(() => null)
    const parsed = liveArenaBetSchema.safeParse(body)
    if (!parsed.success) {
      return json(
        { error: parsed.error.issues[0]?.message ?? 'Enter a valid stake.' },
        { status: 422 },
      )
    }
    await assertLiveArenaBetCode(parsed.data.code)
    await assertLiveArenaStakeMinor(parsed.data.stakeMinor)
    const result = await startSlipPayment({
      code: parsed.data.code,
      phone: '',
      source: 'wallet',
      userId: viewer.userId,
      stakeMinor: parsed.data.stakeMinor,
      now: new Date(),
    })
    return json({
      entry: result.entry,
      ticketCode: result.entry.ticketCode,
      odds: result.slip.totalOdds,
      mode: result.mode,
    })
  } catch (error) {
    return handleBetError(error)
  }
}
