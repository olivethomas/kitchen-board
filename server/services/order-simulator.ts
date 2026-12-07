import { randomInt } from 'node:crypto'
import { orders } from '../data/orders.js'
import type { OrderItem, OrderSource } from '../data/orders.js'
import { createOrder } from './order-creation.js'
import type { OrderCreatedPublisher } from './order-creation.js'

const ORDER_TEMPLATES: {
  source: OrderSource
  items: OrderItem[]
}[] = [
  {
    source: 'website',
    items: [
      { name: 'Classic cheeseburger', quantity: 1, notes: 'No pickles' },
      { name: 'French fries', quantity: 1, notes: '' },
    ],
  },
  {
    source: 'ubereats',
    items: [
      { name: 'Margherita pizza', quantity: 1, notes: 'Well done' },
      { name: 'Side salad', quantity: 1, notes: 'Dressing on the side' },
    ],
  },
  {
    source: 'doordash',
    items: [
      { name: 'Chicken noodle soup', quantity: 1, notes: 'Extra crackers' },
      { name: 'Toasted sourdough sandwich', quantity: 1, notes: 'No onions' },
    ],
  },
  {
    source: 'website',
    items: [
      { name: 'Falafel wrap', quantity: 2, notes: 'Extra tahini' },
      { name: 'Roasted vegetables', quantity: 1, notes: '' },
    ],
  },
]

export type OrderSimulatorOptions = {
  intervalMs?: number
  duplicateProbability?: number
}

export function startOrderSimulator(
  publishOrderCreated: OrderCreatedPublisher,
  {
    intervalMs = 5_000,
    duplicateProbability = 0.1,
  }: OrderSimulatorOptions = {},
): () => void {
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1) {
    throw new RangeError('Simulator intervalMs must be a positive safe integer.')
  }
  if (
    !Number.isFinite(duplicateProbability) ||
    duplicateProbability < 0 ||
    duplicateProbability > 1
  ) {
    throw new RangeError('Simulator duplicateProbability must be between 0 and 1.')
  }

  let externalIdSequence = 0
  const interval = setInterval(() => {
    const shouldDuplicate =
      orders.length > 0 && Math.random() < duplicateProbability
    const existingOrder = shouldDuplicate
      ? orders[randomInt(0, orders.length)]
      : undefined
    const template =
      ORDER_TEMPLATES[randomInt(0, ORDER_TEMPLATES.length)]
    let externalId = `sim-${++externalIdSequence}`
    while (
      orders.some(
        (order) =>
          order.source === template.source && order.externalId === externalId,
      )
    ) {
      externalId = `sim-${++externalIdSequence}`
    }

    const result = createOrder(
      existingOrder
        ? {
            source: existingOrder.source,
            externalId: existingOrder.externalId,
            items: template.items,
          }
        : {
            source: template.source,
            externalId,
            items: template.items,
          },
      publishOrderCreated,
    )

    if (!result.success && result.reason !== 'duplicate') {
      console.error('Order simulator could not create an order: order IDs exhausted.')
    }
  }, intervalMs)

  return () => clearInterval(interval)
}
