import type { Metadata } from 'next'
import { connection } from 'next/server'
import { AuthRequired } from '@/components/bet/auth-required'
import { WalletAmountForm } from '@/components/bet/wallet-amount-form'
import { SectionHeading } from '@/components/bet/section-heading'
import { getViewer } from '@/lib/auth/session'
import { getWalletView } from '@/lib/bet/wallet'
import { getBetMode, type BetMode } from '@/lib/bet/mode'

export const metadata: Metadata = {
  title: 'Add funds',
  description: 'Deposit funds into your betting wallet with mobile money.',
}

export default async function BetDepositPage() {
  await connection()
  const viewer = await getViewer()
  const mode: BetMode = await getBetMode()
  if (!viewer.userId) {
    return (
      <AuthRequired
        mode={mode}
        title="Add funds"
        description="Enter an amount and your mobile-money number. We send a prompt to your phone to approve the deposit."
        nextPath="/bet/deposit"
      />
    )
  }

  const wallet = await getWalletView(viewer.userId)

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <SectionHeading
        eyebrow="Wallet"
        title="Add funds"
        description="Enter an amount and your mobile-money number. We send a prompt to your phone to approve the deposit."
      />
      <WalletAmountForm mode="deposit" wallet={wallet} />
    </div>
  )
}

export const instant = false
