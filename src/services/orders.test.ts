import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAllOrders, getOrders, updateOrderStatus } from './orders'

const sampleOrder = {
  id: 'ord-1042',
  source: 'website',
  externalId: 'web-1042',
  items: [{ name: 'Burger', quantity: 1, notes: '' }],
  status: 'new',
  version: 1,
  createdAt: '2026-12-01T10:02:00.000Z',
}

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('orders service', () => {
  it('requests a page with the filters and pagination parameters', async () => {
    fetchMock.mockResolvedValue(
      response({ orders: [sampleOrder], nextCursor: 'next-page' }),
    )

    const result = await getOrders({
      isCancelled: true,
      limit: 5,
      cursor: 'previous-page',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      '/orders?isCancelled=true&limit=5&cursor=previous-page',
      { signal: undefined },
    )
    expect(result.orders).toHaveLength(1)
    expect(result.nextCursor).toBe('next-page')
  })

  it('throws an API-provided error for unsuccessful responses', async () => {
    fetchMock.mockResolvedValue(response({ error: 'Invalid cursor.' }, 400))

    await expect(getOrders()).rejects.toThrow('Invalid cursor.')
  })

  it('rejects malformed success responses', async () => {
    fetchMock.mockResolvedValue(response({ orders: 'not-an-array', nextCursor: null }))

    await expect(getOrders()).rejects.toThrow(
      'The orders API returned an invalid response.',
    )
  })

  it('fetches all pages until the cursor is exhausted', async () => {
    fetchMock
      .mockResolvedValueOnce(
        response({ orders: [sampleOrder], nextCursor: 'next-page' }),
      )
      .mockResolvedValueOnce(
        response({ orders: [{ ...sampleOrder, id: 'ord-1043' }], nextCursor: null }),
      )

    const result = await getAllOrders({ isCancelled: false, limit: 1 })

    expect(result.map((order) => order.id)).toEqual(['ord-1042', 'ord-1043'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toBe(
      '/orders?isCancelled=false&limit=1&cursor=next-page',
    )
  })

  it('patches an order status with the expected version', async () => {
    fetchMock.mockResolvedValue(
      response({ ...sampleOrder, status: 'in_progress', version: 2 }),
    )

    const result = await updateOrderStatus({
      orderId: 'ord-1042',
      to: 'in_progress',
      expectedVersion: 1,
    })

    expect(fetchMock).toHaveBeenCalledWith('/orders/ord-1042/status', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: 'in_progress', expectedVersion: 1 }),
    })
    expect(result.status).toBe('in_progress')
    expect(result.version).toBe(2)
  })

  it('reports version conflicts from the status endpoint', async () => {
    fetchMock.mockResolvedValue(
      response({ error: 'Order was updated by another request.' }, 409),
    )

    await expect(
      updateOrderStatus({
        orderId: 'ord-1042',
        to: 'in_progress',
        expectedVersion: 1,
      }),
    ).rejects.toThrow('Order was updated by another request.')
  })
})
