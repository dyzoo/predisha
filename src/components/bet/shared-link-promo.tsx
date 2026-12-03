'use client'

import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Gift, X } from 'lucide-react'
import { useEffect, useState } from 'react'

const PROMO_DURATION_MS = 5_000

export function SharedLinkDepositPromo() {
  const [open, setOpen] = useState(true)
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(false), PROMO_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-background/75 p-4 backdrop-blur-sm sm:items-center">
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shared-link-deposit-promo-title"
        initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22 }}
        className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-accent/35 bg-surface shadow-2xl shadow-black/50"
      >
        <div className="relative overflow-hidden border-b border-accent/20 bg-gradient-to-br from-accent/25 via-surface to-surface px-5 pb-4 pt-5">
          <div className="absolute -right-10 -top-12 h-36 w-36 rounded-full bg-accent/15 blur-2xl" />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Cancel deposit bonus offer"
            className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full border border-border bg-background/60 text-muted-text transition-colors hover:text-main-text"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-background">
              <Gift className="h-5 w-5" />
            </span>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-accent">
              Limited deposit bonus
            </p>
          </div>
          <h2
            id="shared-link-deposit-promo-title"
            className="relative mt-4 font-display text-xl font-bold leading-snug text-main-text"
          >
            Deposit from 30,000/= Tzs now to get up to 60,000 Tzs
          </h2>
          <p className="relative mt-2 text-sm font-semibold text-accent">Bonus to your wallet</p>
        </div>

        <div className="p-5">
          <Link
            href="/bet/deposit"
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-bold text-background transition-opacity hover:opacity-90"
          >
            Deposit now
            <ArrowRight className="h-4 w-4" />
          </Link>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-2 w-full rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted-text transition-colors hover:border-accent/40 hover:text-main-text"
          >
            Cancel
          </button>
          <p className="mt-3 text-center text-[10px] text-muted-text">
            This offer closes automatically in 5 seconds.
          </p>
        </div>

        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-border/40">
          <motion.div
            className="h-full bg-accent"
            initial={reduceMotion ? false : { width: '100%' }}
            animate={{ width: '0%' }}
            transition={{ duration: PROMO_DURATION_MS / 1000, ease: 'linear' }}
          />
        </div>
      </motion.div>
    </div>
  )
}
