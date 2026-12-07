import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { orders } from './data/orders.js'
import { startOrderSimulator } from './services/order-simulator.js'

const originalOrders = orders.map((order) => ({
  ...order,
  items: order.items.map((item) => ({ ...item })),
}))

afterEach(() => {
  orders.splice(
    0,
    orders.length,
    ...originalOrders.map((order) => ({
      ...order,
      items: order.items.map((item) => ({ ...item })),
    })),
  )
})

describe('order simulator', () => {
  it('creates and publishes a realistic order on its configured interval', (context) => {
    context.mock.timers.enable({ apis: ['setInterval'] })
    const publishedOrders: typeof orders = []
    const initialOrderCount = orders.length
    const stop = startOrderSimulator(
      (order) => publishedOrders.push(order),
      { intervalMs: 1_000, duplicateProbability: 0 },
    )

    context.mock.timers.tick(1_000)

    assert.equal(orders.length, initialOrderCount + 1)
    assert.equal(publishedOrders.length, 1)
    assert.deepEqual(publishedOrders[0], orders.at(-1))
    assert.equal(publishedOrders[0].status, 'new')
    assert.ok(publishedOrders[0].items.length > 0)
    assert.match(publishedOrders[0].externalId, /^sim-\d+$/)

    stop()
    context.mock.timers.tick(2_000)
    assert.equal(orders.length, initialOrderCount + 1)
  })

  it('submits existing source/externalId pairs at the configured duplicate probability', (context) => {
    context.mock.timers.enable({ apis: ['setInterval'] })
    const initialOrderCount = orders.length
    const publishedOrders: typeof orders = []
    const stop = startOrderSimulator(
      (order) => publishedOrders.push(order),
      { intervalMs: 1_000, duplicateProbability: 1 },
    )

    context.mock.timers.tick(1_000)

    assert.equal(orders.length, initialOrderCount)
    assert.equal(publishedOrders.length, 0)
    stop()
  })

  it('rejects invalid interval and duplicate probability options', () => {
    assert.throws(
      () => startOrderSimulator(() => {}, { intervalMs: 0 }),
      /intervalMs must be a positive safe integer/,
    )
    assert.throws(
      () => startOrderSimulator(() => {}, { duplicateProbability: 1.1 }),
      /duplicateProbability must be between 0 and 1/,
    )
  })
})
