'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { CircleAlert, CircleCheck, Loader2, Save } from 'lucide-react'

const STATUS_OPTIONS = ['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REVIEWED'] as const

interface AdminPaymentReviewProps {
  kind: string
  refId: string
  initialAllowed: boolean
  initialStatus: string | null
  initialNote: string | null
}

export function AdminPaymentReview({
  kind,
  refId,
  initialAllowed,
  initialStatus,
  initialNote,
}: AdminPaymentReviewProps) {
  const router = useRouter()
  const [allowed, setAllowed] = useState(initialAllowed)
  const [status, setStatus] = useState(initialStatus ?? '')
  const [note, setNote] = useState(initialNote ?? '')
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setSaved(false)
    setError(null)
    try {
      const response = await fetch('/api/admin/payments/review', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          refId,
          adminAllowed: allowed,
          adminStatus: status || null,
          adminNote: note || null,
        }),
      })
      const payload = (await response.json().catch(() => ({}))) as { error?: string }
      if (!response.ok) {
        setError(payload.error ?? 'Could not update this payment.')
        return
      }
      setSaved(true)
      router.refresh()
    } catch {
      setError('Network error. Please try again.')
    } finally {
      setPending(false)
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-2 rounded-xl border border-border bg-background/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-semibold text-main-text">Super admin review</p>
        <label className="inline-flex items-center gap-2 text-[11px] text-muted-text">
          <input
            type="checkbox"
            checked={allowed}
            onChange={e => {
              setAllowed(e.target.checked)
              setSaved(false)
            }}
            className="h-4 w-4 accent-emerald-400"
          />
          <span className={allowed ? 'text-emerald-200' : ''}>
            {allowed ? 'Allowed for transactions' : 'Not allowed'}
          </span>
        </label>
      </div>

      <div className="grid gap-2 sm:grid-cols-[180px_1fr]">
        <label className="block">
          <span className="mb-1 block text-[10px] font-medium text-muted-text">Payment status</span>
          <select
            value={status}
            onChange={e => {
              setStatus(e.target.value)
              setSaved(false)
            }}
            className="w-full rounded-lg border border-border bg-background/50 px-2.5 py-2 text-xs text-main-text outline-none focus:border-accent/60"
          >
            <option value="">Keep / custom</option>
            {STATUS_OPTIONS.map(option => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[10px] font-medium text-muted-text">Note (optional)</span>
          <input
            type="text"
            value={note}
            onChange={e => {
              setNote(e.target.value)
              setSaved(false)
            }}
            maxLength={500}
            placeholder="Reason, reference check, etc."
            className="w-full rounded-lg border border-border bg-background/50 px-2.5 py-2 text-xs text-main-text outline-none placeholder:text-muted-text/60 focus:border-accent/60"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-[11px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          {pending ? 'Saving...' : 'Save review'}
        </button>
        {saved ? (
          <span className="flex items-center gap-1 text-[11px] text-accent">
            <CircleCheck className="h-3.5 w-3.5" />
            Saved
          </span>
        ) : null}
        {error ? (
          <span className="flex items-center gap-1 text-[11px] text-red-300">
            <CircleAlert className="h-3.5 w-3.5" />
            {error}
          </span>
        ) : null}
      </div>
    </form>
  )
}
