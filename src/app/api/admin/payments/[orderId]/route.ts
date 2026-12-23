import { z } from 'zod'
import { json } from '@/lib/api'
import { getSuperAdminAccess } from '@/lib/auth/admin'
import { isSameOrigin } from '@/lib/auth/origin'
import { BetError, handleBetError } from '@/lib/bet/errors'
import { readJson } from '@/lib/bet/security'
import { prisma } from '@/lib/prisma'

const reviewSchema = z.object({
  adminAllowed: z.boolean().optional(),
  adminStatus: z.string().trim().max(40).optional().nullable(),
  adminNote: z.string().trim().max(500).optional().nullable(),
})

function requestIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0]?.trim() || null
  return request.headers.get('x-real-ip')
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ orderId: string }> },
) {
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

    const { orderId } = await params
    const input = await readJson(request, reviewSchema)
    if (
      input.adminAllowed === undefined &&
      input.adminStatus === undefined &&
      input.adminNote === undefined
    ) {
      throw new BetError('Provide at least one field to update.', 422, 'EMPTY_UPDATE')
    }

    const order = await prisma.betPaymentOrder.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        orderId: true,
        status: true,
        adminAllowed: true,
        adminStatus: true,
        adminNote: true,
      },
    })
    if (!order) throw new BetError('Payment order not found.', 404, 'ORDER_NOT_FOUND')

    const updated = await prisma.betPaymentOrder.update({
      where: { id: order.id },
      data: {
        adminAllowed: input.adminAllowed ?? undefined,
        adminStatus:
          input.adminStatus === undefined ? undefined : input.adminStatus?.trim() || null,
        adminNote: input.adminNote === undefined ? undefined : input.adminNote?.trim() || null,
        adminReviewedAt: new Date(),
        adminReviewedById: access.viewer.userId,
      },
      select: {
        id: true,
        orderId: true,
        status: true,
        adminAllowed: true,
        adminStatus: true,
        adminNote: true,
        adminReviewedAt: true,
      },
    })

    await prisma.adminAuditLog.create({
      data: {
        actorId: access.viewer.userId,
        action: 'payment.order.review',
        target: order.orderId,
        ipAddress: requestIp(request),
        metadata: {
          orderRecordId: order.id,
          from: {
            adminAllowed: order.adminAllowed,
            adminStatus: order.adminStatus,
            adminNote: order.adminNote,
          },
          to: {
            adminAllowed: updated.adminAllowed,
            adminStatus: updated.adminStatus,
            adminNote: updated.adminNote,
          },
        },
      },
    })

    return json({ data: updated })
  } catch (error) {
    return handleBetError(error)
  }
}
