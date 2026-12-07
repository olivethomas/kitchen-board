import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAllOrders, updateOrderStatus } from './services/orders'
import type { Order, OrderStatus } from './services/orders'
import App from './App'

const socketMock = vi.hoisted(() => ({
  on: vi.fn(),
  off: vi.fn(),
  emit: vi.fn(),
  disconnect: vi.fn(),
}))

vi.mock('socket.io-client', () => ({
  io: vi.fn(() => socketMock),
}))

vi.mock('./services/orders', () => ({
  getAllOrders: vi.fn(),
  updateOrderStatus: vi.fn(),
}))

const sampleOrders: Order[] = [
  {
    id: 'ord-1042',
    source: 'website',
    externalId: 'web-1042',
    items: [{ name: 'Classic cheeseburger', quantity: 1, notes: 'No pickles' }],
    status: 'new',
    version: 1,
    createdAt: '2026-12-01T10:02:00.000Z',
  },
  {
    id: 'ord-1043',
    source: 'ubereats',
    externalId: 'ue-7821',
    items: [{ name: 'Margherita pizza', quantity: 1, notes: '' }],
    status: 'new',
    version: 1,
    createdAt: '2026-12-01T10:05:00.000Z',
  },
  {
    id: 'ord-1044',
    source: 'doordash',
    externalId: 'dd-4397',
    items: [{ name: 'Chicken noodle soup', quantity: 1, notes: '' }],
    status: 'new',
    version: 1,
    createdAt: '2026-12-01T10:07:00.000Z',
  },
  ...(['1039', '1040', '1041'] as const).map((id) => ({
    id: `ord-${id}`,
    source: 'website' as const,
    externalId: `web-${id}`,
    items: [{ name: 'Fish tacos', quantity: 2, notes: '' }],
    status: 'in_progress' as const,
    version: 2,
    createdAt: '2026-12-01T09:52:00.000Z',
  })),
  ...(['1036', '1037', '1038'] as const).map((id) => ({
    id: `ord-${id}`,
    source: 'doordash' as const,
    externalId: `dd-${id}`,
    items: [{ name: 'Avocado toast', quantity: 1, notes: '' }],
    status: 'ready' as const,
    version: 3,
    createdAt: '2026-12-01T09:43:00.000Z',
  })),
]

const cancelledOrders: Order[] = [
  {
    id: 'ord-1035',
    source: 'website',
    externalId: 'web-1035',
    items: [{ name: 'Tomato basil soup', quantity: 1, notes: '' }],
    status: 'cancelled',
    version: 2,
    createdAt: '2026-12-01T09:40:00.000Z',
  },
]

afterEach(cleanup)

describe('App', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getAllOrders).mockImplementation(({ isCancelled } = {}) =>
      Promise.resolve(isCancelled ? cancelledOrders : sampleOrders),
    )
    vi.mocked(updateOrderStatus).mockImplementation(
      async ({ orderId, to, expectedVersion }) => {
        const order = sampleOrders.find((item) => item.id === orderId)
        if (!order) throw new Error('Order not found')
        return {
          ...order,
          status: to as OrderStatus,
          version: expectedVersion + 1,
        }
      },
    )
  })

  it('loads API orders into the new, in-progress, and ready columns', async () => {
    render(<App />)

    expect(screen.getByText('Loading orders…')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Order #1042' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'New orders' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'In progress' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Ready' })).toBeInTheDocument()
    expect(screen.getAllByText('Website').length).toBeGreaterThan(0)
    expect(screen.getByText('Classic cheeseburger (No pickles)')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Start order' })).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: 'Mark ready' })).toHaveLength(3)
    expect(screen.getAllByRole('button', { name: 'Picked up' })).toHaveLength(3)
    const elapsedTimes = document.querySelectorAll('.board .card-time')
    expect(elapsedTimes).toHaveLength(9)
    elapsedTimes.forEach((time) =>
      expect(time.textContent).toMatch(/^(?:\d+d )?(?:\d+h )?(?:\d+m )?\d+s$/),
    )
    expect(getAllOrders).toHaveBeenCalledWith(
      expect.objectContaining({ isCancelled: false, signal: expect.any(AbortSignal) }),
    )
    expect(getAllOrders).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Show cancelled orders' })).toHaveTextContent(
      'Cancelled orders',
    )
  })

  it('logs Socket.IO connection events and disconnects on unmount', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { unmount } = render(<App />)

    const connectHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'connect',
    )?.[1]
    const disconnectHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'disconnect',
    )?.[1]
    const handleOrderCreated = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-created',
    )?.[1] as (event: { sequence: number; order: Order }) => void

    expect(screen.getByText('Disconnected')).toBeInTheDocument()
    act(() => connectHandler?.())
    expect(screen.getByText('Connected')).toBeInTheDocument()
    act(() => {
      handleOrderCreated({ sequence: 1, order: sampleOrders[0] })
    })
    act(() => connectHandler?.())
    act(() => disconnectHandler?.('transport close'))

    expect(screen.getByText('Disconnected')).toBeInTheDocument()
    expect(logSpy).toHaveBeenCalledWith('Connected to Socket.IO server.')
    expect(socketMock.emit).toHaveBeenNthCalledWith(1, 'recover-events', 0)
    expect(socketMock.emit).toHaveBeenNthCalledWith(2, 'recover-events', 1)
    expect(logSpy).toHaveBeenCalledWith(
      'Disconnected from Socket.IO server: transport close',
    )

    unmount()
    expect(socketMock.disconnect).toHaveBeenCalledOnce()
    expect(socketMock.off).toHaveBeenCalledWith('connect', connectHandler)
    expect(socketMock.off).toHaveBeenCalledWith('disconnect', disconnectHandler)
    const orderUpdatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-updated',
    )?.[1]
    expect(socketMock.off).toHaveBeenCalledWith('order-updated', orderUpdatedHandler)
    const orderCreatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-created',
    )?.[1]
    expect(socketMock.off).toHaveBeenCalledWith('order-created', orderCreatedHandler)
    logSpy.mockRestore()
  })

  it('adds a created order to New orders without duplicates', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Order #1042' })

    const orderCreatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-created',
    )?.[1] as (event: { sequence: number; order: Order }) => void
    const createdOrder: Order = {
      id: 'ord-1050',
      source: 'doordash',
      externalId: 'dd-1050',
      items: [{ name: 'Falafel wrap', quantity: 1, notes: 'Extra tahini' }],
      status: 'new',
      version: 1,
      createdAt: '2026-12-07T06:42:00.000Z',
    }

    orderCreatedHandler({ sequence: 1, order: createdOrder })
    orderCreatedHandler({ sequence: 2, order: createdOrder })

    const newOrdersColumn = screen.getByRole('region', { name: 'New orders' })
    await waitFor(() => {
      expect(
        within(newOrdersColumn).getAllByRole('heading', { name: 'Order #1050' }),
      ).toHaveLength(1)
    })
    expect(within(newOrdersColumn).getByText('Falafel wrap (Extra tahini)')).toBeInTheDocument()
    expect(
      within(newOrdersColumn).getAllByRole('heading', { name: /^Order #/ }),
    ).toHaveLength(4)
  })

  it('warns about sequence gaps across created and updated events', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    render(<App />)
    await screen.findByRole('heading', { name: 'Order #1042' })

    const orderCreatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-created',
    )?.[1] as (event: { sequence: number; order: Order }) => void
    const orderUpdatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-updated',
    )?.[1] as (event: { sequence: number; order: Order }) => void
    const createdOrder: Order = {
      id: 'ord-1050',
      source: 'doordash',
      externalId: 'dd-1050',
      items: [{ name: 'Falafel wrap', quantity: 1, notes: 'Extra tahini' }],
      status: 'new',
      version: 1,
      createdAt: '2026-12-07T06:42:00.000Z',
    }

    orderUpdatedHandler({ sequence: 1, order: sampleOrders[0] })
    orderCreatedHandler({ sequence: 3, order: createdOrder })
    orderUpdatedHandler({ sequence: 4, order: sampleOrders[0] })
    orderCreatedHandler({ sequence: 2, order: createdOrder })
    orderUpdatedHandler({ sequence: 5, order: sampleOrders[0] })

    expect(warnSpy).toHaveBeenNthCalledWith(
      1,
      'Socket.IO event sequence gap: expected 2, received 3.',
    )
    expect(warnSpy).toHaveBeenNthCalledWith(
      2,
      'Socket.IO event sequence gap: expected 2, received 4.',
    )
    expect(warnSpy).toHaveBeenCalledTimes(2)
    warnSpy.mockRestore()
  })

  it('keeps newer Socket.IO order versions when the initial GET resolves stale data', async () => {
    let resolveOrders!: (orders: Order[]) => void
    vi.mocked(getAllOrders).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOrders = resolve
        }),
    )
    render(<App />)

    const orderCreatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-created',
    )?.[1] as (event: { sequence: number; order: Order }) => void
    const orderUpdatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-updated',
    )?.[1] as (event: { sequence: number; order: Order }) => void
    const initialOrder = sampleOrders[0]
    const updatedOrder: Order = {
      ...initialOrder,
      status: 'in_progress',
      version: 2,
    }

    orderCreatedHandler({ sequence: 1, order: initialOrder })
    orderUpdatedHandler({ sequence: 2, order: updatedOrder })
    resolveOrders([initialOrder])

    const inProgressColumn = await screen.findByRole('region', { name: 'In progress' })
    await waitFor(() =>
      expect(
        within(inProgressColumn).getByRole('heading', { name: 'Order #1042' }),
      ).toBeInTheDocument(),
    )
    fireEvent.click(within(inProgressColumn).getByRole('button', { name: 'Mark ready' }))
    await waitFor(() =>
      expect(updateOrderStatus).toHaveBeenCalledWith({
        orderId: 'ord-1042',
        to: 'ready',
        expectedVersion: 2,
      }),
    )
  })

  it('does not reintroduce cancelled or completed orders from a stale GET response', async () => {
    let resolveOrders!: (orders: Order[]) => void
    vi.mocked(getAllOrders).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOrders = resolve
        }),
    )
    render(<App />)

    const orderCreatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-created',
    )?.[1] as (event: { sequence: number; order: Order }) => void
    const orderUpdatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-updated',
    )?.[1] as (event: { sequence: number; order: Order }) => void

    orderCreatedHandler({ sequence: 1, order: sampleOrders[0] })
    orderUpdatedHandler({
      sequence: 2,
      order: { ...sampleOrders[0], status: 'cancelled', version: 2 },
    })
    orderCreatedHandler({ sequence: 3, order: sampleOrders[1] })
    orderUpdatedHandler({
      sequence: 4,
      order: { ...sampleOrders[1], status: 'completed', version: 2 },
    })
    resolveOrders(sampleOrders)

    await screen.findByRole('region', { name: 'New orders' })
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Order #1042' })).not.toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Order #1043' })).not.toBeInTheDocument()
    })
  })

  it('updates an existing order from Socket.IO without creating duplicates', async () => {
    render(<App />)
    await screen.findByRole('heading', { name: 'Order #1042' })

    const orderUpdatedHandler = socketMock.on.mock.calls.find(
      ([event]) => event === 'order-updated',
    )?.[1] as (event: { sequence: number; order: Order }) => void
    const updatedOrder: Order = {
      ...sampleOrders[0],
      status: 'in_progress',
      version: 2,
    }

    orderUpdatedHandler({ sequence: 1, order: updatedOrder })
    orderUpdatedHandler({ sequence: 2, order: updatedOrder })

    const inProgressColumn = screen.getByRole('region', { name: 'In progress' })
    await waitFor(() =>
      expect(
        within(inProgressColumn).getAllByRole('heading', { name: 'Order #1042' }),
      ).toHaveLength(1),
    )

    fireEvent.click(within(inProgressColumn).getAllByRole('button', { name: 'Mark ready' })[0])
    await waitFor(() =>
      expect(updateOrderStatus).toHaveBeenCalledWith({
        orderId: 'ord-1042',
        to: 'ready',
        expectedVersion: 2,
      }),
    )
  })

  it('loads cancelled orders below the kitchen board when the summary button is clicked', async () => {
    render(<App />)

    await screen.findByRole('heading', { name: 'Order #1042' })
    fireEvent.click(screen.getByRole('button', { name: 'Show cancelled orders' }))

    const cancelledSection = await screen.findByRole('region', { name: 'Cancelled orders' })
    expect(screen.queryByRole('heading', { name: 'Kitchen board' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'New orders' })).not.toBeInTheDocument()
    expect(within(cancelledSection).getByRole('heading', { name: 'Order #1035' })).toBeInTheDocument()
    expect(within(cancelledSection).getByText('Tomato basil soup')).toBeInTheDocument()
    expect(within(cancelledSection).queryByRole('button')).not.toBeInTheDocument()
    expect(getAllOrders).toHaveBeenCalledWith(
      expect.objectContaining({ isCancelled: true }),
    )

    fireEvent.click(screen.getByRole('button', { name: 'Show kitchen board' }))
    expect(screen.getByRole('heading', { name: 'Kitchen board' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'New orders' })).toBeInTheDocument()
  })

  it('moves an order from new to in progress and then to ready', async () => {
    render(<App />)

    await screen.findByRole('heading', { name: 'Order #1042' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Start order' })[0])

    await waitFor(() =>
      expect(updateOrderStatus).toHaveBeenNthCalledWith(1, {
        orderId: 'ord-1042',
        to: 'in_progress',
        expectedVersion: 1,
      }),
    )
    expect(screen.getByRole('status')).toHaveTextContent('Order #1042 moved to In progress.')
    const inProgressColumn = screen.getByRole('region', { name: 'In progress' })
    expect(within(inProgressColumn).getByRole('heading', { name: 'Order #1042' })).toBeInTheDocument()
    expect(within(inProgressColumn).getAllByRole('button', { name: 'Mark ready' })).toHaveLength(4)

    fireEvent.click(within(inProgressColumn).getAllByRole('button', { name: 'Mark ready' })[0])

    await waitFor(() =>
      expect(updateOrderStatus).toHaveBeenNthCalledWith(2, {
        orderId: 'ord-1042',
        to: 'ready',
        expectedVersion: 2,
      }),
    )
    const readyColumn = screen.getByRole('region', { name: 'Ready' })
    expect(within(readyColumn).getByRole('heading', { name: 'Order #1042' })).toBeInTheDocument()
    expect(within(readyColumn).getAllByRole('button', { name: 'Picked up' })).toHaveLength(4)
  })

  it('removes a ready order when it is picked up and updates the shift count', async () => {
    render(<App />)

    await screen.findByRole('heading', { name: 'Order #1036' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Picked up' })[0])

    await waitFor(() =>
      expect(updateOrderStatus).toHaveBeenCalledWith({
        orderId: 'ord-1036',
        to: 'completed',
        expectedVersion: 3,
      }),
    )
    expect(screen.queryByRole('heading', { name: 'Order #1036' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Order #1036 picked up and completed.')
  })

  it('cancels a new order through the API and removes it after confirmation', async () => {
    render(<App />)

    await screen.findByRole('heading', { name: 'Order #1042' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Reject' })[0])

    await waitFor(() =>
      expect(updateOrderStatus).toHaveBeenCalledWith({
        orderId: 'ord-1042',
        to: 'cancelled',
        expectedVersion: 1,
      }),
    )
    expect(screen.queryByRole('heading', { name: 'Order #1042' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Order #1042 rejected and cancelled.',
    )
  })

  it('keeps the order visible and reports an error when the API update fails', async () => {
    vi.mocked(updateOrderStatus).mockRejectedValueOnce(
      new Error('Order was updated by another request.'),
    )
    render(<App />)

    await screen.findByRole('heading', { name: 'Order #1042' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Start order' })[0])

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Order was updated by another request.',
    )
    expect(screen.getByRole('heading', { name: 'Order #1042' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Start order' })).toHaveLength(3)

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Order #1042' })).toBeInTheDocument()
  })

  it('shows an API error and lets the user retry loading', async () => {
    vi.mocked(getAllOrders)
      .mockRejectedValueOnce(new Error('Orders service unavailable.'))
      .mockResolvedValueOnce(sampleOrders)

    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Orders service unavailable.')
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Order #1042' })).toBeInTheDocument()
    await waitFor(() => expect(getAllOrders).toHaveBeenCalledTimes(2))
  })
})
