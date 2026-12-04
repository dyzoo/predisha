import { describe, expect, it } from 'vitest'
import { hasSlipLimitRemaining, resolveSlipLimit } from './slip-limits'

describe('slip limits', () => {
  it('leaves premium accounts unlimited regardless of plan', () => {
    expect(resolveSlipLimit({ entitlement: 'PREMIUM', plan: { slipLimit: 5 } })).toBeNull()
    expect(resolveSlipLimit({ entitlement: 'PREMIUM', plan: { slipLimit: 15 } })).toBeNull()
    expect(resolveSlipLimit({ entitlement: 'PREMIUM', plan: { slipLimit: 25 } })).toBeNull()
  })

  it('leaves admins unlimited and free users on the free preview', () => {
    expect(resolveSlipLimit({ entitlement: 'ADMIN', plan: { slipLimit: 25 } })).toBeNull()
    expect(resolveSlipLimit({ entitlement: 'FREE', plan: null })).toBeNull()
  })

  it('blocks overages only when a finite limit is supplied', () => {
    expect(hasSlipLimitRemaining(5, 4)).toBe(true)
    expect(hasSlipLimitRemaining(5, 5)).toBe(false)
    expect(hasSlipLimitRemaining(null, 100)).toBe(true)
  })
})
