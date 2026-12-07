import { Router } from 'express'
import { orders } from '../data/orders.js'
import type { Order, OrderItem, OrderSource } from '../data/orders.js'
import { createOrder } from '../services/order-creation.js'
import type { OrderCreatedPublisher } from '../services/order-creation.js'

type OrderCursor = {
  createdAt: string
  id: string
}

const DEFAULT_PAGE_SIZE = 10
const MAX_PAGE_SIZE = 100

export type { OrderCreatedPublisher } from '../services/order-creation.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isOrderSource(value: unknown): value is OrderSource {
  return (
    typeof value === 'string' &&
    ['website', 'ubereats', 'doordash'].includes(value)
  )
}

function isOrderItems(value: unknown): value is OrderItem[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item.name === 'string' &&
        item.name.trim().length > 0 &&
        typeof item.quantity === 'number' &&
        Number.isInteger(item.quantity) &&
        item.quantity > 0 &&
        typeof item.notes === 'string',
    )
  )
}

export function createOrdersRouter(
  publishOrderCreated?: OrderCreatedPublisher,
) {
  const ordersRouter = Router()

  ordersRouter.delete('/:orderId', (request, response) => {
    const { orderId } = request.params
    const orderIndex = orders.findIndex((order) => order.id === orderId)

    if (orderIndex === -1) {
      response.status(404).json({ error: `Order "${orderId}" was not found.` })
      return
    }

    orders.splice(orderIndex, 1)
    response.status(204).end()
  })

  ordersRouter.post('/', (request, response) => {
    const body: unknown = request.body
    if (
      !isRecord(body) ||
      !isOrderSource(body.source) ||
      typeof body.externalId !== 'string' ||
      body.externalId.trim().length === 0 ||
      !isOrderItems(body.items)
    ) {
      response.status(400).json({
        error: 'Body must include a valid source, externalId, and non-empty items array.',
      })
      return
    }

    const result = createOrder(
      {
        source: body.source,
        externalId: body.externalId,
        items: body.items,
      },
      publishOrderCreated,
    )
    if (!result.success && result.reason === 'duplicate') {
      response.status(409).json({
        error: `An order with source "${body.source}" and externalId "${body.externalId}" already exists.`,
      })
      return
    }
    if (!result.success) {
      response.status(503).json({ error: 'No four-digit order IDs are available.' })
      return
    }

    response.status(201).json(result.order)
  })

  ordersRouter.get('/', (request, response) => {
    const { isCancelled: rawIsCancelled, limit: rawLimit, cursor: rawCursor } =
      request.query

    if (
      rawIsCancelled !== undefined &&
      rawIsCancelled !== 'true' &&
      rawIsCancelled !== 'false'
    ) {
      response.status(400).json({ error: 'isCancelled must be true or false.' })
      return
    }

    const isCancelled = rawIsCancelled === 'true'
    let limit = DEFAULT_PAGE_SIZE

    if (rawLimit !== undefined) {
      if (
        typeof rawLimit !== 'string' ||
        !/^\d+$/.test(rawLimit) ||
        Number(rawLimit) < 1 ||
        Number(rawLimit) > MAX_PAGE_SIZE
      ) {
        response.status(400).json({
          error: `limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
        })
        return
      }
      limit = Number(rawLimit)
    }

    let cursor: OrderCursor | undefined
    if (rawCursor !== undefined) {
      if (typeof rawCursor !== 'string' || !/^[A-Za-z0-9_-]+$/.test(rawCursor)) {
        response.status(400).json({ error: 'cursor is invalid.' })
        return
      }

      try {
        const decoded: unknown = JSON.parse(
          Buffer.from(rawCursor, 'base64url').toString('utf8'),
        )
        if (
          typeof decoded !== 'object' ||
          decoded === null ||
          !('createdAt' in decoded) ||
          typeof decoded.createdAt !== 'string' ||
          !Number.isFinite(Date.parse(decoded.createdAt)) ||
          !('id' in decoded) ||
          typeof decoded.id !== 'string'
        ) {
          response.status(400).json({ error: 'cursor is invalid.' })
          return
        }
        cursor = { createdAt: decoded.createdAt, id: decoded.id }
      } catch {
        response.status(400).json({ error: 'cursor is invalid.' })
        return
      }
    }

    const sortedOrders = orders
      .filter((order) => (order.status === 'cancelled') === isCancelled)
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      )
      .filter(
        (order) =>
          !cursor ||
          order.createdAt < cursor.createdAt ||
          (order.createdAt === cursor.createdAt && order.id < cursor.id),
      )
    const page = sortedOrders.slice(0, limit + 1)
    const hasMore = page.length > limit
    const pageOrders = page.slice(0, limit)
    const lastOrder = pageOrders.at(-1)
    const nextCursor =
      hasMore && lastOrder
        ? Buffer.from(
            JSON.stringify({ createdAt: lastOrder.createdAt, id: lastOrder.id }),
          ).toString('base64url')
        : null

    response.status(200).json({ orders: pageOrders, nextCursor })
  })

  return ordersRouter
}
