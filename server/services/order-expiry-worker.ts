import { orders } from '../data/orders.js'
import type { Order } from '../data/orders.js'
import { transitionOrderStatus } from './order-status.js'

const CHECK_INTERVAL_MS = 50_000
const ORDER_EXPIRY_MS = 10 * 60 * 1000

export function startOrderExpiryWorker(
  publishOrderUpdated: (order: Order) => void,
): () => void {
  const interval = setInterval(() => {
    const now = Date.now()

    for (const order of orders) {
      const createdAt = Date.parse(order.createdAt)
      if (
        order.status !== 'new' ||
        !Number.isFinite(createdAt) ||
        createdAt > now - ORDER_EXPIRY_MS
      ) {
        continue
      }

      const result = transitionOrderStatus(order, 'cancelled', order.version)
      if (result.success) {
        publishOrderUpdated(result.order)
      }
    }
  }, CHECK_INTERVAL_MS)

  return () => clearInterval(interval)
}
