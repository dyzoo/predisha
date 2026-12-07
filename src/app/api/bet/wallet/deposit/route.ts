import { json } from '@/lib/api'
import { getDepositMinMinor } from '@/lib/bet/deposit-settings'
import { startWalletDeposit } from '@/lib/bet/deposits'
import { BetError, handleBetError } from '@/lib/bet/errors'
import { guardMutation, readJson, requireViewer } from '@/lib/bet/security'
import { depositSchema } from '@/lib/bet/validation'
import { getWalletView } from '@/lib/bet/wallet'

export async function POST(request: Request) {
  try {
    guardMutation(request, 'deposit', 10, 60_000)
    const viewer = await requireViewer()
    const input = await readJson(request, depositSchema)
    const minDepositMinor = await getDepositMinMinor()
    if (input.amountMinor < minDepositMinor) {
      throw new BetError(
        `Deposit must be at least ${minDepositMinor} TZS.`,
        422,
        'BAD_AMOUNT',
      )
    }
    if (!input.phone) {
      throw new BetError(
        'Enter the mobile-money number that will approve the deposit.',
        422,
        'PHONE_REQUIRED',
      )
    }

    const order = await startWalletDeposit({
      userId: viewer.userId,
      amountMinor: input.amountMinor,
      phone: input.phone,
    })

    return json(
      {
        wallet: await getWalletView(viewer.userId),
        order,
      },
      { status: 202 },
    )
  } catch (error) {
    return handleBetError(error)
  }
}
