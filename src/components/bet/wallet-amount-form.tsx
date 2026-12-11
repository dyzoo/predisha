'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { Check, CircleAlert, Loader2, ShieldCheck, Smartphone } from 'lucide-react'
import { formatTzs } from '@/lib/bet/format'
import { MAX_DEPOSIT_MINOR, type BetWalletView } from '@/lib/bet/types'
import { useBetSlip } from './bet-slip-provider'
import { useBetMode } from './bet-mode-context'
import { buildWithdrawalMessage, WithdrawalNotification } from './withdrawal-notification'

const WITHDRAWAL_QUICK_AMOUNTS = [1_000, 5_000, 10_000, 50_000]
const DEPOSIT_AMOUNT_MULTIPLIERS = [1, 2, 5, 10]
const DEPOSIT_POLL_INTERVAL_MS = 3_000
const DEPOSIT_POLL_ATTEMPTS = 40

function depositQuickAmounts(minimumMinor: number): number[] {
  const amounts = DEPOSIT_AMOUNT_MULTIPLIERS.map(multiplier => minimumMinor * multiplier).filter(
    amount => amount <= MAX_DEPOSIT_MINOR,
  )
  return amounts.length > 0 ? amounts : [minimumMinor]
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

type DepositPhase = 'idle' | 'starting' | 'pending' | 'paid' | 'failed'

interface DepositStatusPayload {
  order?: { paid: boolean; status: string; message?: string } | null
}

export function WalletAmountForm({
  mode,
  wallet,
  showWithdrawalMessage = false,
}: {
  mode: 'deposit' | 'withdraw'
  wallet: BetWalletView
  showWithdrawalMessage?: boolean
}) {
  const router = useRouter()
  const { refreshWallet } = useBetSlip()
  const { depositMinMinor } = useBetMode()
  const isDeposit = mode === 'deposit'

  const [amountMinor, setAmountMinor] = useState(() => depositMinMinor)
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [withdrawal, setWithdrawal] = useState<{ amountMinor: number; phoneMasked: string } | null>(
    null,
  )
  const [withdrawalMessage, setWithdrawalMessage] = useState<string | null>(null)
  const [depositPhase, setDepositPhase] = useState<DepositPhase>('idle')
  const [depositPaidMinor, setDepositPaidMinor] = useState(0)

  const minAmountMinor = isDeposit ? depositMinMinor : 1
  const quickAmounts = isDeposit
    ? depositQuickAmounts(minAmountMinor)
    : WITHDRAWAL_QUICK_AMOUNTS
  const depositBusy = depositPhase === 'starting' || depositPhase === 'pending'
  const depositDone = depositPhase === 'paid'
  const formLocked = isDeposit && (depositBusy || depositDone)

  function resetDeposit() {
    setDepositPhase('idle')
    setDepositPaidMinor(0)
    setError(null)
  }

  async function pollDepositStatus(orderId: string, paidMinor: number) {
    for (let attempt = 0; attempt < DEPOSIT_POLL_ATTEMPTS; attempt += 1) {
      await sleep(DEPOSIT_POLL_INTERVAL_MS)
      try {
        const response = await fetch(
          `/api/bet/wallet/deposit/status?orderId=${encodeURIComponent(orderId)}`,
          { cache: 'no-store' },
        )
        if (!response.ok) continue
        const payload = (await response.json().catch(() => null)) as DepositStatusPayload | null
        const order = payload?.order
        if (!order) continue
        if (order.paid) {
          setDepositPaidMinor(paidMinor)
          setDepositPhase('paid')
          await refreshWallet()
          router.refresh()
          return
        }
        if (order.status === 'FAILED') {
          setDepositPhase('failed')
          setError(order.message ?? 'The payment was not completed. You can try again.')
          return
        }
      } catch {
        // Ignore transient polling errors and keep checking.
      }
    }
  }

  async function startDeposit() {
    setDepositPhase('starting')
    const response = await fetch('/api/bet/wallet/deposit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountMinor, phone }),
    })
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string
      order?: { orderId: string; paid: boolean; status: string; message?: string }
    }
    if (!response.ok || !payload.order?.orderId) {
      setDepositPhase('failed')
      setError(payload.error ?? 'The deposit could not be started. Please try again.')
      return
    }

    const orderId = payload.order.orderId
    setDepositPhase('pending')
    setLoading(false)
    void pollDepositStatus(orderId, amountMinor)
  }

  async function submitWithdrawal() {
    const response = await fetch('/api/bet/wallet/withdraw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountMinor, phone }),
    })
    const payload = (await response.json().catch(() => ({}))) as {
      error?: string
      duplicate?: boolean
      transfer?: { phoneMasked: string; amountMinor: number; status: string }
    }
    if (!response.ok) {
      setError(payload.error ?? 'The wallet could not be updated.')
      return
    }
    setWithdrawal({
      amountMinor: payload.transfer?.amountMinor ?? amountMinor,
      phoneMasked: payload.transfer?.phoneMasked ?? phone,
    })
    if (showWithdrawalMessage) {
      setWithdrawalMessage(buildWithdrawalMessage(payload.transfer?.amountMinor ?? amountMinor))
    }
    setPhone('')
    await refreshWallet()
    router.refresh()
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setWithdrawal(null)
    setWithdrawalMessage(null)

    if (phone.trim().length < 7) {
      setError(
        isDeposit
          ? 'Enter the mobile-money number that will approve the deposit.'
          : 'Enter the mobile-money number that should receive the transfer.',
      )
      return
    }

    setLoading(true)
    try {
      if (isDeposit) {
        await startDeposit()
      } else {
        await submitWithdrawal()
      }
    } catch {
      setError('Network error. Please try again.')
      if (isDeposit) setDepositPhase('failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="rounded-3xl border border-border bg-surface/80 p-5 sm:p-6">
      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-accent">
        <ShieldCheck className="h-4 w-4" />
        {isDeposit ? 'Mobile-money deposit' : 'Mobile-money withdrawal'}
      </div>
      <h2 className="mt-2 font-display text-2xl font-semibold">
        {isDeposit ? 'Add funds' : 'Withdraw to mobile money'}
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-text">
        {isDeposit
          ? 'Enter an amount and your mobile-money number. We send a prompt to your phone to approve the deposit.'
          : 'Enter the amount and the mobile-money number. Withdrawals are approved instantly and sent to this number without a payment prompt.'}
      </p>

      <div className="mt-5 rounded-2xl border border-border bg-background/60 p-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-text">Current balance</p>
        <p className="mt-1 font-mono text-2xl font-black tabular-nums text-main-text">
          {formatTzs(wallet.balanceMinor)}
        </p>
      </div>

      {isDeposit && depositDone ? (
        <div
          role="status"
          className="relative mt-5 overflow-hidden rounded-3xl border border-emerald-400/40 bg-gradient-to-br from-emerald-400/20 via-surface to-background p-6 text-center"
        >
          <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-emerald-400/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-12 -left-12 h-40 w-40 rounded-full bg-accent/15 blur-3xl" />
          <div className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-emerald-400 text-background shadow-xl ring-4 ring-emerald-400/30">
            <Check className="h-10 w-10" strokeWidth={3} />
          </div>
          <p className="relative mt-4 text-[11px] font-bold uppercase tracking-[0.25em] text-emerald-300">
            Deposit successful
          </p>
          <p className="relative mt-1 font-display text-4xl font-black tabular-nums text-main-text">
            {formatTzs(depositPaidMinor)}
          </p>
          <p className="relative mt-1 text-sm text-muted-text">added to your betting wallet</p>
          <button
            type="button"
            onClick={resetDeposit}
            className="relative mt-5 w-full rounded-xl bg-emerald-400 px-3 py-2.5 text-xs font-bold text-background transition-opacity hover:opacity-90"
          >
            Make another deposit
          </button>
        </div>
      ) : null}

      {isDeposit && depositBusy ? (
        <div
          role="status"
          className="relative mt-5 overflow-hidden rounded-3xl border border-accent/40 bg-gradient-to-br from-accent/20 via-surface to-background p-6 text-center"
        >
          <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-accent/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-12 -left-12 h-40 w-40 rounded-full bg-accent/15 blur-3xl" />
          {depositPhase === 'starting' ? (
            <>
              <div className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-accent/30 bg-accent/10">
                <Loader2 className="h-9 w-9 animate-spin text-accent" />
              </div>
              <p className="relative mt-4 text-[11px] font-bold uppercase tracking-[0.25em] text-accent">
                Sending request
              </p>
              <p className="relative mt-1 font-display text-3xl font-black tabular-nums text-main-text">
                {formatTzs(amountMinor)}
              </p>
              <p className="relative mt-2 text-sm text-muted-text">
                Contacting {phone.trim() || 'your phone'}…
              </p>
            </>
          ) : (
            <>
              <div className="relative mx-auto flex h-24 w-24 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-accent/25" />
                <span className="absolute inset-3 rounded-full border border-accent/30" />
                <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-accent text-background shadow-xl">
                  <Smartphone className="h-8 w-8" />
                </span>
              </div>
              <p className="relative mt-4 text-[11px] font-bold uppercase tracking-[0.25em] text-accent">
                USSD prompt sent
              </p>
              <p className="relative mt-1 font-display text-4xl font-black tabular-nums text-main-text">
                {formatTzs(amountMinor)}
              </p>
              <p className="relative mx-auto mt-2 max-w-xs text-sm leading-relaxed text-main-text">
                Check{' '}
                <span className="font-semibold tabular-nums text-accent">{phone.trim()}</span> and
                enter your mobile-money PIN to approve the deposit.
              </p>
              <ol className="relative mx-auto mt-5 flex max-w-xs items-center justify-between text-[10px] font-semibold uppercase tracking-wide">
                <li className="flex items-center gap-1 text-accent">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-background">
                    <Check className="h-3 w-3" />
                  </span>
                  Amount
                </li>
                <span className="mx-1 h-px flex-1 bg-accent/30" />
                <li className="flex items-center gap-1 text-accent">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-background">
                    <Smartphone className="h-3 w-3" />
                  </span>
                  Approve
                </li>
                <span className="mx-1 h-px flex-1 bg-border" />
                <li className="flex items-center gap-1 text-muted-text">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full border border-border text-[9px]">
                    3
                  </span>
                  Credited
                </li>
              </ol>
              <div className="relative mt-5 flex items-center justify-center gap-2 rounded-full border border-accent/30 bg-background/50 px-3 py-1.5 text-[11px] font-semibold text-accent">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Waiting for confirmation<span className="animate-pulse">…</span>
              </div>
              <p className="relative mt-3 text-[11px] text-muted-text">
                Keep this page open — your wallet updates automatically.
              </p>
            </>
          )}
        </div>
      ) : null}

      {!formLocked ? (
        <>
          <label htmlFor="wallet-amount" className="mt-5 block text-xs font-medium text-muted-text">
            Amount (TZS)
          </label>
          <div className="mt-1.5 flex items-center rounded-xl border border-border bg-background/50 px-3 focus-within:border-accent/60">
            <input
              id="wallet-amount"
              type="number"
              min={minAmountMinor}
              max={isDeposit ? MAX_DEPOSIT_MINOR : undefined}
              step={1}
              value={amountMinor}
              onChange={event => setAmountMinor(Number(event.target.value))}
              className="w-full bg-transparent py-3 text-lg font-bold tabular-nums outline-none"
            />
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {quickAmounts.map(amount => (
              <button
                key={amount}
                type="button"
                onClick={() => setAmountMinor(amount)}
                className="rounded-lg border border-border px-2 py-1.5 text-[11px] font-semibold text-muted-text transition-colors hover:border-accent/40 hover:text-accent"
              >
                {formatTzs(amount)}
              </button>
            ))}
          </div>
          {isDeposit ? (
            <p className="mt-2 text-[11px] text-muted-text">
              Limits: {formatTzs(minAmountMinor)} to {formatTzs(MAX_DEPOSIT_MINOR)} per request.
            </p>
          ) : (
            <>
              <p className="mt-2 text-[11px] text-muted-text">
                No withdrawal cap. You can withdraw your full balance of {formatTzs(wallet.balanceMinor)}.
              </p>
              <button
                type="button"
                onClick={() => setAmountMinor(wallet.balanceMinor)}
                disabled={wallet.balanceMinor < 1}
                className="mt-2 w-full rounded-lg border border-accent/40 bg-accent/10 px-2 py-2 text-[11px] font-bold text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Withdraw all ({formatTzs(wallet.balanceMinor)})
              </button>
            </>
          )}

          <label htmlFor="wallet-phone" className="mt-5 block text-xs font-medium text-muted-text">
            {isDeposit ? 'Mobile-money number' : 'Receiving mobile number'}
          </label>
          <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-border bg-background/50 px-3 focus-within:border-accent/60">
            <Smartphone className="h-4 w-4 shrink-0 text-muted-text" />
            <input
              id="wallet-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="0712 345 678"
              value={phone}
              onChange={event => setPhone(event.target.value)}
              className="w-full bg-transparent py-3 text-sm font-semibold tabular-nums outline-none"
            />
          </div>
          <p className="mt-2 text-[11px] text-muted-text">
            {isDeposit
              ? 'Approve the prompt on your phone to credit your wallet instantly.'
              : 'The withdrawal is sent to this number instantly.'}
          </p>
        </>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-400/10 px-3 py-2 text-xs text-red-200"
        >
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      ) : null}

      {withdrawal ? (
        <div
          role="status"
          className="mt-4 rounded-2xl border border-accent/30 bg-accent/10 p-5 text-center"
        >
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent/20 text-accent">
            <Check className="h-6 w-6" />
          </span>
          <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.2em] text-accent">
            Withdrawal complete
          </p>
          <p className="mt-1 font-display text-3xl font-black tabular-nums text-main-text">
            {formatTzs(withdrawal.amountMinor)}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-muted-text">
            Sent to {withdrawal.phoneMasked}.
          </p>
        </div>
      ) : null}

      {!formLocked ? (
        <button
          type="submit"
          disabled={loading}
          className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-bold text-background transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {loading
            ? 'Working'
            : isDeposit
              ? `Deposit ${formatTzs(amountMinor)}`
              : `Withdraw ${formatTzs(amountMinor)}`}
        </button>
      ) : null}

      <div className="mt-3 flex items-center justify-between text-[11px] text-muted-text">
        <span>{isDeposit ? 'Mobile-money deposits' : 'Instant mobile-money withdrawals'}</span>
        <Link href="/bet/account" className="font-semibold text-accent hover:underline">
          Wallet
        </Link>
      </div>

      {showWithdrawalMessage ? (
        <WithdrawalNotification
          message={withdrawalMessage}
          onDismiss={() => setWithdrawalMessage(null)}
        />
      ) : null}
    </form>
  )
}
