import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import request from 'supertest'
import app, { createApp } from './app.js'
import { orders } from './data/orders.js'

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

describe('GET /health', () => {
  it('returns HTTP 200 and the expected JSON response', async () => {
    const response = await request(app).get('/health')

    assert.equal(response.status, 200)
    assert.deepEqual(response.body, { status: 'ok' })
  })
})

describe('GET /orders', () => {
  it('returns non-cancelled sample orders with the expected fields, newest first', async () => {
    const response = await request(app).get('/orders').query({ isCancelled: false })

    assert.equal(response.status, 200)
    assert.equal(response.body.orders.length, 6)
    assert.equal(response.body.nextCursor, null)
    assert.deepEqual(
      [
        ...new Set(
          response.body.orders.map((order: { source: string }) => order.source),
        ),
      ].sort(),
      ['doordash', 'ubereats', 'website'],
    )

    for (let index = 0; index < response.body.orders.length; index += 1) {
      const order = response.body.orders[index]
      assert.equal(typeof order.id, 'string')
      assert.equal(typeof order.externalId, 'string')
      assert.ok(['website', 'ubereats', 'doordash'].includes(order.source))
      assert.ok(['new', 'in_progress', 'ready'].includes(order.status))
      assert.equal(typeof order.version, 'number')
      assert.ok(Number.isFinite(Date.parse(order.createdAt)))
      if (index > 0) {
        assert.ok(
          Date.parse(response.body.orders[index - 1].createdAt) >=
            Date.parse(order.createdAt),
        )
      }
      assert.ok(Array.isArray(order.items))
      assert.ok(order.items.length > 0)

      for (const item of order.items) {
        assert.equal(typeof item.name, 'string')
        assert.equal(typeof item.quantity, 'number')
        assert.equal(typeof item.notes, 'string')
      }
    }
  })

  it('returns only cancelled orders when isCancelled is true', async () => {
    const response = await request(app).get('/orders').query({ isCancelled: true })

    assert.equal(response.status, 200)
    assert.equal(response.body.orders.length, 1)
    assert.ok(response.body.orders.every(
      (order: { status: string }) => order.status === 'cancelled',
    ))
  })

  it('paginates through orders using a cursor without duplicates', async () => {
    const firstPage = await request(app)
      .get('/orders')
      .query({ isCancelled: false, limit: 2 })

    assert.equal(firstPage.status, 200)
    assert.equal(firstPage.body.orders.length, 2)
    assert.equal(typeof firstPage.body.nextCursor, 'string')

    const secondPage = await request(app)
      .get('/orders')
      .query({
        isCancelled: false,
        limit: 2,
        cursor: firstPage.body.nextCursor,
      })
    const thirdPage = await request(app)
      .get('/orders')
      .query({
        isCancelled: false,
        limit: 2,
        cursor: secondPage.body.nextCursor,
      })

    assert.equal(secondPage.body.orders.length, 2)
    assert.equal(thirdPage.body.orders.length, 2)
    assert.equal(thirdPage.body.nextCursor, null)
    const ids = [
      ...firstPage.body.orders,
      ...secondPage.body.orders,
      ...thirdPage.body.orders,
    ].map((order: { id: string }) => order.id)
    assert.equal(new Set(ids).size, 6)
  })

  it('rejects invalid filters, limits, and cursors', async () => {
    const invalidFilter = await request(app).get('/orders?isCancelled=yes')
    const invalidLimit = await request(app).get('/orders?limit=0')
    const invalidCursor = await request(app).get('/orders?cursor=not-a-valid-cursor')

    assert.equal(invalidFilter.status, 400)
    assert.equal(invalidLimit.status, 400)
    assert.equal(invalidCursor.status, 400)
  })
})

describe('POST /orders', () => {
  it('creates an order and publishes it after creation succeeds', async () => {
    const publishedOrders: typeof orders = []
    const appWithPublisher = createApp(undefined, (order) => {
      publishedOrders.push({ ...order, items: [...order.items] })
    })

    const response = await request(appWithPublisher)
      .post('/orders')
      .send({
        source: 'website',
        externalId: 'web-new-order',
        items: [{ name: 'Veggie burger', quantity: 2, notes: 'No onions' }],
      })

    assert.equal(response.status, 201)
    assert.equal(response.body.source, 'website')
    assert.equal(response.body.externalId, 'web-new-order')
    assert.match(response.body.id, /^ord-\d{4}$/)
    assert.equal(orders.filter((order) => order.id === response.body.id).length, 1)
    assert.deepEqual(response.body.items, [
      { name: 'Veggie burger', quantity: 2, notes: 'No onions' },
    ])
    assert.equal(response.body.status, 'new')
    assert.equal(response.body.version, 1)
    assert.ok(Number.isFinite(Date.parse(response.body.createdAt)))
    assert.equal(publishedOrders.length, 1)
    assert.deepEqual(publishedOrders[0], response.body)
    assert.ok(orders.some((order) => order.id === publishedOrders[0].id))
  })

  it('does not publish or store invalid orders', async () => {
    const publishedOrders: typeof orders = []
    const appWithPublisher = createApp(undefined, (order) => {
      publishedOrders.push(order)
    })
    const orderCount = orders.length

    const response = await request(appWithPublisher)
      .post('/orders')
      .send({
        source: 'unknown',
        externalId: '',
        items: [],
      })

    assert.equal(response.status, 400)
    assert.equal(publishedOrders.length, 0)
    assert.equal(orders.length, orderCount)
  })

  it('rejects duplicate source and externalId pairs without publishing or storing', async () => {
    const publishedOrders: typeof orders = []
    const appWithPublisher = createApp(undefined, (order) => {
      publishedOrders.push(order)
    })
    const orderCount = orders.length

    const response = await request(appWithPublisher)
      .post('/orders')
      .send({
        source: 'website',
        externalId: 'web-1042',
        items: [{ name: 'Veggie burger', quantity: 1, notes: '' }],
      })

    assert.equal(response.status, 409)
    assert.deepEqual(response.body, {
      error: 'An order with source "website" and externalId "web-1042" already exists.',
    })
    assert.equal(publishedOrders.length, 0)
    assert.equal(orders.length, orderCount)
  })
})

describe('DELETE /orders/:orderId', () => {
  it('deletes an order', async () => {
    const response = await request(app).delete('/orders/ord-1042')

    assert.equal(response.status, 204)
    assert.equal(response.text, '')
    assert.equal(orders.some((order) => order.id === 'ord-1042'), false)
  })

  it('preserves the not-found response', async () => {
    const response = await request(app).delete('/orders/missing-order')

    assert.equal(response.status, 404)
    assert.deepEqual(response.body, {
      error: 'Order "missing-order" was not found.',
    })
  })
})

describe('PATCH /orders/:orderId/status', () => {
  it('updates status and increments the version when the expected version matches', async () => {
    const response = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'in_progress', expectedVersion: 1 })

    assert.equal(response.status, 200)
    assert.equal(response.body.id, 'ord-1042')
    assert.equal(response.body.status, 'in_progress')
    assert.equal(response.body.version, 2)
  })

  it('publishes the updated order only after a successful status change', async () => {
    const publishedOrders: typeof orders = []
    const appWithPublisher = createApp((order) => {
      publishedOrders.push({ ...order, items: [...order.items] })
    })

    const response = await request(appWithPublisher)
      .patch('/orders/ord-1042/status')
      .send({ to: 'in_progress', expectedVersion: 1 })

    assert.equal(response.status, 200)
    assert.equal(publishedOrders.length, 1)
    assert.deepEqual(publishedOrders[0], response.body)
  })

  it('allows only the next forward status', async () => {
    const preparing = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'in_progress', expectedVersion: 1 })
    const ready = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'ready', expectedVersion: 2 })
    const completed = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'completed', expectedVersion: 3 })

    assert.equal(preparing.status, 200)
    assert.equal(ready.status, 200)
    assert.equal(completed.status, 200)
    assert.equal(completed.body.status, 'completed')
    assert.equal(completed.body.version, 4)
  })

  it('allows cancellation from any pre-completion status', async () => {
    for (const [id, status, version] of [
      ['ord-1042', 'new', 1],
      ['ord-1039', 'in_progress', 2],
      ['ord-1036', 'ready', 3],
    ] as const) {
      const order = orders.find((item) => item.id === id)!
      assert.equal(order.status, status)
      const response = await request(app)
        .patch(`/orders/${id}/status`)
        .send({ to: 'cancelled', expectedVersion: version })

      assert.equal(response.status, 200)
      assert.equal(response.body.status, 'cancelled')
      assert.equal(response.body.version, version + 1)
    }
  })

  it('rejects backward or skipped status transitions', async () => {
    const backward = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'new', expectedVersion: 1 })
    const skipped = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'ready', expectedVersion: 1 })

    assert.equal(backward.status, 409)
    assert.equal(skipped.status, 409)
    assert.equal(orders[0].status, 'new')
    assert.equal(orders[0].version, 1)
  })

  it('treats cancelled and completed orders as final', async () => {
    const cancelled = await request(app)
      .patch('/orders/ord-1035/status')
      .send({ to: 'new', expectedVersion: 2 })

    const completedOrder = orders.find((item) => item.id === 'ord-1036')!
    completedOrder.status = 'completed'
    const completed = await request(app)
      .patch(`/orders/${completedOrder.id}/status`)
      .send({ to: 'cancelled', expectedVersion: completedOrder.version })

    assert.equal(cancelled.status, 409)
    assert.equal(completed.status, 409)
    assert.equal(orders.find((item) => item.id === 'ord-1035')?.status, 'cancelled')
    assert.equal(completedOrder.status, 'completed')
    assert.equal(completedOrder.version, 3)
  })

  it('rejects duplicate or stale updates without overwriting the latest status', async () => {
    const update = () =>
      request(app)
        .patch('/orders/ord-1042/status')
        .send({ to: 'in_progress', expectedVersion: 1 })

    const firstResponse = await update()
    const duplicateResponse = await update()

    assert.equal(firstResponse.status, 200)
    assert.equal(duplicateResponse.status, 409)
    assert.deepEqual(duplicateResponse.body, {
      error: 'Order was updated by another request.',
      currentVersion: 2,
    })
    assert.equal(orders[0].status, 'in_progress')
    assert.equal(orders[0].version, 2)
  })

  it('allows only one of two simultaneous updates with the same expected version', async () => {
    const [firstResponse, secondResponse] = await Promise.all([
      request(app)
        .patch('/orders/ord-1042/status')
        .send({ to: 'in_progress', expectedVersion: 1 }),
      request(app)
        .patch('/orders/ord-1042/status')
        .send({ to: 'cancelled', expectedVersion: 1 }),
    ])
    const responses = [firstResponse, secondResponse]
    const successfulResponses = responses.filter(
      (response) => response.status === 200,
    )
    const conflictResponses = responses.filter(
      (response) => response.status === 409,
    )
    const finalOrder = orders.find((order) => order.id === 'ord-1042')

    assert.equal(successfulResponses.length, 1)
    assert.equal(conflictResponses.length, 1)
    assert.ok(finalOrder)
    assert.equal(finalOrder.version, 2)
    assert.equal(finalOrder.status, successfulResponses[0].body.status)
  })

  it('returns 404 for an unknown order', async () => {
    const response = await request(app)
      .patch('/orders/missing-order/status')
      .send({ to: 'ready', expectedVersion: 1 })

    assert.equal(response.status, 404)
  })

  it('rejects invalid status or expected version values', async () => {
    const invalidStatus = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'cooking', expectedVersion: 1 })
    const invalidVersion = await request(app)
      .patch('/orders/ord-1042/status')
      .send({ to: 'ready', expectedVersion: 0 })

    assert.equal(invalidStatus.status, 400)
    assert.equal(invalidVersion.status, 400)
  })
})
