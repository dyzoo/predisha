'use client'

import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

export function AdminReveal({
  value,
  masked,
  className = '',
}: {
  value: string
  masked: string
  className?: string
}) {
  const [shown, setShown] = useState(false)
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className={className}>{shown ? value : masked}</span>
      <button
        type="button"
        onClick={() => setShown(current => !current)}
        aria-label={shown ? 'Hide details' : 'Reveal details'}
        className="inline-flex items-center gap-1 rounded-md border border-border bg-background/50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-muted-text transition-colors hover:border-accent/40 hover:text-accent"
      >
        {shown ? <EyeOff className="h-2.5 w-2.5" /> : <Eye className="h-2.5 w-2.5" />}
        {shown ? 'Hide' : 'Reveal'}
      </button>
    </span>
  )
}
