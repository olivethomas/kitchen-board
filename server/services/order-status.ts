import type { Order, OrderStatus } from '../data/orders.js'

const nextStatus: Partial<Record<OrderStatus, OrderStatus>> = {
  new: 'in_progress',
  in_progress: 'ready',
  ready: 'completed',
}

export type OrderStatusTransitionResult =
  | { success: true; order: Order }
  | { success: false; reason: 'stale-version'; currentVersion: number }
  | {
      success: false
      reason: 'invalid-transition'
      currentStatus: OrderStatus
      currentVersion: number
    }

export function transitionOrderStatus(
  order: Order,
  to: OrderStatus,
  expectedVersion: number,
): OrderStatusTransitionResult {
  if (order.version !== expectedVersion) {
    return {
      success: false,
      reason: 'stale-version',
      currentVersion: order.version,
    }
  }

  const canCancel =
    to === 'cancelled' &&
    order.status !== 'completed' &&
    order.status !== 'cancelled'
  const canAdvance = nextStatus[order.status] === to
  if (!canCancel && !canAdvance) {
    return {
      success: false,
      reason: 'invalid-transition',
      currentStatus: order.status,
      currentVersion: order.version,
    }
  }

  order.status = to
  order.version += 1
  return { success: true, order }
}
