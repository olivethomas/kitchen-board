import { randomInt } from 'node:crypto'
import { orders } from '../data/orders.js'
import type { Order, OrderItem, OrderSource } from '../data/orders.js'

export type OrderCreatedPublisher = (order: Order) => void

export type CreateOrderResult =
  | { success: true; order: Order }
  | { success: false; reason: 'duplicate' | 'id-unavailable' }

function generateOrderId(): string | undefined {
  const firstCandidate = randomInt(1000, 10000)

  for (let offset = 0; offset < 9000; offset += 1) {
    const number = 1000 + ((firstCandidate - 1000 + offset) % 9000)
    const id = `ord-${number}`
    if (!orders.some((order) => order.id === id)) return id
  }

  return undefined
}

export function createOrder(
  input: { source: OrderSource; externalId: string; items: OrderItem[] },
  publishOrderCreated?: OrderCreatedPublisher,
): CreateOrderResult {
  const duplicateOrder = orders.some(
    (order) =>
      order.source === input.source && order.externalId === input.externalId,
  )
  if (duplicateOrder) return { success: false, reason: 'duplicate' }

  const id = generateOrderId()
  if (!id) return { success: false, reason: 'id-unavailable' }

  const order: Order = {
    id,
    source: input.source,
    externalId: input.externalId,
    items: input.items,
    status: 'new',
    version: 1,
    createdAt: new Date().toISOString(),
  }
  orders.push(order)
  publishOrderCreated?.(order)
  return { success: true, order }
}
