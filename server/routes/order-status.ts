import { Router } from 'express'
import { orders } from '../data/orders.js'
import type { Order, OrderStatus } from '../data/orders.js'
import { transitionOrderStatus } from '../services/order-status.js'

export type OrderUpdatedPublisher = (order: Order) => void

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    typeof value === 'string' &&
    ['new', 'in_progress', 'ready', 'completed', 'cancelled'].includes(value)
  )
}

export function createOrderStatusRouter(
  publishOrderUpdated?: OrderUpdatedPublisher,
) {
  const router = Router()

  router.patch('/:orderId/status', (request, response) => {
    const { orderId } = request.params
    const body: unknown = request.body

    if (!isRecord(body)) {
      response.status(400).json({
        error: 'Body must include a valid "to" status and positive integer "expectedVersion".',
      })
      return
    }

    const { to, expectedVersion } = body
    if (
      !isOrderStatus(to) ||
      typeof expectedVersion !== 'number' ||
      !Number.isInteger(expectedVersion) ||
      expectedVersion < 1
    ) {
      response.status(400).json({
        error: 'Body must include a valid "to" status and positive integer "expectedVersion".',
      })
      return
    }

    const order = orders.find((item) => item.id === orderId)
    if (!order) {
      response.status(404).json({ error: `Order "${orderId}" was not found.` })
      return
    }

    const result = transitionOrderStatus(order, to, expectedVersion)
    if (!result.success) {
      if (result.reason === 'stale-version') {
        response.status(409).json({
          error: 'Order was updated by another request.',
          currentVersion: result.currentVersion,
        })
        return
      }

      response.status(409).json({
        error: `Cannot move order from "${result.currentStatus}" to "${to}".`,
        currentStatus: result.currentStatus,
        currentVersion: result.currentVersion,
      })
      return
    }

    publishOrderUpdated?.(result.order)
    response.status(200).json(result.order)
  })

  return router
}
