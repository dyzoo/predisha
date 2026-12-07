'use client'

import { Fragment, useState } from 'react'
import { ChevronDown, ChevronUp, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { formatTzs } from '@/lib/bet/format'
import { maskTzPhone } from '@/lib/bet/phone'
import { AdminUserActions } from './admin-user-actions'

export type AdminUserRole = 'USER' | 'ADMIN' | 'SUPER_ADMIN'
export type AdminSubscriptionStatus =
  | 'INACTIVE'
  | 'TRIALING'
  | 'ACTIVE'
  | 'PAST_DUE'
  | 'CANCELED'
  | 'UNPAID'

export interface AdminUserRow {
  id: string
  name: string | null
  email: string
  phone: string | null
  role: AdminUserRole
  isSpecial: boolean
  emailVerified: boolean
  createdAtIso: string
  walletBalanceMinor: number
  subscriptionStatus: AdminSubscriptionStatus | null
  planId: string | null
  planName: string | null
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@')
  if (!domain) return '•••'
  const visible = local.slice(0, 1) || '•'
  return `${visible}${'•'.repeat(Math.max(3, local.length - 1))}@${domain}`
}

function statusClass(status: AdminSubscriptionStatus | null): string {
  if (status === 'ACTIVE' || status === 'TRIALING') {
    return 'border-accent/30 bg-accent/10 text-accent'
  }
  if (status === 'PAST_DUE' || status === 'UNPAID') {
    return 'border-amber-400/30 bg-amber-400/10 text-amber-200'
  }
  if (status === 'CANCELED') {
    return 'border-red-400/30 bg-red-400/10 text-red-200'
  }
  return 'border-border bg-background/40 text-muted-text'
}

function initialsOf(row: AdminUserRow): string {
  return (row.name ?? row.email)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function AdminUsersTable({
  users,
  viewerId,
  canManageRoles,
}: {
  users: AdminUserRow[]
  viewerId: string
  canManageRoles: boolean
}) {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  function toggle(map: Record<string, boolean>, id: string) {
    return { ...map, [id]: !map[id] }
  }

  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface/60">
      <table className="w-full min-w-[860px] border-collapse text-left text-xs">
        <thead>
          <tr className="text-[10px] uppercase tracking-[0.12em] text-muted-text">
            <th className="px-3 py-3 font-semibold">Account</th>
            <th className="px-3 py-3 font-semibold">Contact (hidden)</th>
            <th className="px-3 py-3 font-semibold">Wallet</th>
            <th className="px-3 py-3 font-semibold">Plan</th>
            <th className="px-3 py-3 font-semibold">Joined</th>
            <th className="px-3 py-3 text-right font-semibold">Manage</th>
          </tr>
        </thead>
        <tbody>
          {users.map(user => {
            const isRevealed = Boolean(revealed[user.id])
            const isOpen = Boolean(expanded[user.id])
            return (
              <Fragment key={user.id}>
                <tr className="border-t border-border/60 align-top">
                  <td className="px-3 py-3">
                    <div className="flex items-start gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-[11px] font-bold text-accent">
                        {initialsOf(user) || '?'}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-main-text">
                          {user.name ?? 'Unnamed account'}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                              user.role === 'SUPER_ADMIN'
                                ? 'border-violet-300/35 bg-violet-300/10 text-violet-200'
                                : 'border-border bg-background/40 text-muted-text'
                            }`}
                          >
                            {user.role}
                          </span>
                          {user.isSpecial ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/35 bg-amber-300/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                              <ShieldCheck className="h-3 w-3" />
                              Special
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <button
                      type="button"
                      onClick={() => setRevealed(map => toggle(map, user.id))}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/50 px-2 py-1 text-[10px] font-semibold text-muted-text transition-colors hover:border-accent/40 hover:text-accent"
                    >
                      {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                      {isRevealed ? 'Hide details' : 'Reveal details'}
                    </button>
                    <p className="mt-1.5 break-all font-medium text-main-text">
                      {isRevealed ? user.email : maskEmail(user.email)}
                    </p>
                    <p className="mt-0.5 break-all tabular-nums text-muted-text">
                      {user.phone
                        ? isRevealed
                          ? user.phone
                          : maskTzPhone(user.phone)
                        : 'No phone on file'}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <p className="font-semibold tabular-nums text-main-text">
                      {formatTzs(user.walletBalanceMinor)}
                    </p>
                  </td>
                  <td className="px-3 py-3">
                    <p className="font-semibold text-main-text">{user.planName ?? 'None'}</p>
                    <span
                      className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusClass(user.subscriptionStatus)}`}
                    >
                      {user.subscriptionStatus ?? 'NO PLAN'}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <p className="text-main-text">{user.createdAtIso.slice(0, 10)}</p>
                    <p className="mt-0.5 text-[10px] text-muted-text">
                      {user.emailVerified ? 'Verified' : 'Unverified'}
                    </p>
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setExpanded(map => toggle(map, user.id))}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-main-text transition-colors hover:border-accent/40 hover:text-accent"
                    >
                      {isOpen ? 'Close' : 'Manage'}
                      {isOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </td>
                </tr>
                {isOpen ? (
                  <tr className="border-t border-border/40 bg-background/30">
                    <td colSpan={6} className="px-3 py-3">
                      <AdminUserActions
                        userId={user.id}
                        role={user.role}
                        status={user.subscriptionStatus}
                        planId={user.planId}
                        walletBalanceMinor={user.walletBalanceMinor}
                        isSpecial={user.isSpecial}
                        isSelf={user.id === viewerId}
                        canManageRoles={canManageRoles}
                      />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
