import { z } from 'zod'
import { json } from '@/lib/api'
import { getSuperAdminAccess } from '@/lib/auth/admin'
import { isSameOrigin } from '@/lib/auth/origin'
import { BetError, handleBetError } from '@/lib/bet/errors'
import { readJson } from '@/lib/bet/security'
import { prisma } from '@/lib/prisma'

const reviewSchema = z.object({
  kind: z.enum(['DEPOSIT', 'SHARED_SLIP', 'SUBSCRIPTION', 'DEPOSIT_LEDGER']),
  refId: z.string().trim().min(1).max(120),
  adminAllowed: z.boolean().optional(),
  adminStatus: z.string().trim().max(40).optional().nullable(),
  adminNote: z.string().trim().max(500).optional().nullable(),
})

function requestIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0]?.trim() || null
  return request.headers.get('x-real-ip')
}

export async function PATCH(request: Request) {
  try {
    if (!isSameOrigin(request)) {
      throw new BetError('Invalid request origin.', 403, 'BAD_ORIGIN')
    }

    const access = await getSuperAdminAccess()
    if (access.status === 'unconfigured') {
      return json({ error: 'Admin is not configured on this deployment yet.' }, { status: 503 })
    }
    if (access.status === 'unauthenticated') {
      return json({ error: 'Sign in to continue.' }, { status: 401 })
    }
    if (access.status !== 'ok' || !access.viewer.userId) {
      return json({ error: 'Super admin access required.' }, { status: 403 })
    }

    const input = await readJson(request, reviewSchema)
    if (
      input.adminAllowed === undefined &&
      input.adminStatus === undefined &&
      input.adminNote === undefined
    ) {
      throw new BetError('Provide at least one field to update.', 422, 'EMPTY_UPDATE')
    }

    const existing = await prisma.adminPaymentVisibility.findUnique({
      where: { kind_refId: { kind: input.kind, refId: input.refId } },
      select: { id: true, adminAllowed: true, adminStatus: true, adminNote: true },
    })

    const updated = await prisma.adminPaymentVisibility.upsert({
      where: { kind_refId: { kind: input.kind, refId: input.refId } },
      update: {
        adminAllowed: input.adminAllowed ?? undefined,
        adminStatus:
          input.adminStatus === undefined ? undefined : input.adminStatus?.trim() || null,
        adminNote: input.adminNote === undefined ? undefined : input.adminNote?.trim() || null,
        reviewedAt: new Date(),
        reviewedById: access.viewer.userId,
      },
      create: {
        kind: input.kind,
        refId: input.refId,
        adminAllowed: input.adminAllowed ?? false,
        adminStatus: input.adminStatus?.trim() || null,
        adminNote: input.adminNote?.trim() || null,
        reviewedAt: new Date(),
        reviewedById: access.viewer.userId,
      },
      select: {
        kind: true,
        refId: true,
        adminAllowed: true,
        adminStatus: true,
        adminNote: true,
        reviewedAt: true,
      },
    })

    await prisma.adminAuditLog.create({
      data: {
        actorId: access.viewer.userId,
        action: 'payment.visibility.review',
        target: `${input.kind}:${input.refId}`,
        ipAddress: requestIp(request),
        metadata: {
          from: existing
            ? { adminAllowed: existing.adminAllowed, adminStatus: existing.adminStatus, adminNote: existing.adminNote }
            : null,
          to: { adminAllowed: updated.adminAllowed, adminStatus: updated.adminStatus, adminNote: updated.adminNote },
        },
      },
    })

    return json({ data: updated })
  } catch (error) {
    return handleBetError(error)
  }
}
