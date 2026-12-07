import { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'
import { getAllOrders, updateOrderStatus } from './services/orders'
import type { Order as ApiOrder, OrderSource, OrderStatus } from './services/orders'
import './App.css'

type BoardOrder = {
  id: string
  version: number
  title: string
  description: string
  label: string
  customer: string
  details: string
  createdAt: string
  time: string
}

type OrderColumn = {
  id: 'new' | 'in-progress' | 'ready'
  title: string
  description: string
  cards: BoardOrder[]
}

type OrderEvent = {
  sequence: number
  order: ApiOrder
}

const columnDefinitions: Omit<OrderColumn, 'cards'>[] = [
  {
    id: 'new',
    title: 'New orders',
    description: 'Just in · start cooking when ready',
  },
  {
    id: 'in-progress',
    title: 'In progress',
    description: 'On the line · being prepared now',
  },
  {
    id: 'ready',
    title: 'Ready',
    description: 'Fresh from the kitchen · ready to go',
  },
]

const sourceLabels: Record<OrderSource, string> = {
  website: 'Website',
  ubereats: 'Uber Eats',
  doordash: 'DoorDash',
}

const sourceInitials: Record<OrderSource, string> = {
  website: 'WB',
  ubereats: 'UE',
  doordash: 'DD',
}

const primaryActions = [
  { label: 'Start order', status: 'in_progress' },
  { label: 'Mark ready', status: 'ready' },
  { label: 'Picked up', status: 'completed' },
] satisfies { label: string; status: OrderStatus }[]
const secondaryActions = ['Reject', 'Cancel', 'Cancel']

function isBoardStatus(
  status: ApiOrder['status'],
): status is 'new' | 'in_progress' | 'ready' {
  return status === 'new' || status === 'in_progress' || status === 'ready'
}

function toBoardOrder(order: ApiOrder): BoardOrder {
  const orderNumber = order.id.replace(/^ord-/, '')
  const description = order.items
    .map(
      (item) =>
        `${item.quantity > 1 ? `${item.quantity} ` : ''}${item.name}${item.notes ? ` (${item.notes})` : ''}`,
    )
    .join(', ')

  return {
    id: order.id,
    version: order.version,
    title: `Order #${orderNumber}`,
    description,
    label: sourceLabels[order.source],
    customer: sourceInitials[order.source],
    details: `${order.items.length} ${order.items.length === 1 ? 'item' : 'items'}`,
    createdAt: order.createdAt,
    time: new Date(order.createdAt).toLocaleTimeString([], {
      hour: 'numeric',
      minute: '2-digit',
    }),
  }
}

function createColumns(orders: ApiOrder[]): OrderColumn[] {
  const columns = columnDefinitions.map((column) => ({ ...column, cards: [] as BoardOrder[] }))
  const columnByStatus: Record<'new' | 'in_progress' | 'ready', OrderColumn['id']> = {
    new: 'new',
    in_progress: 'in-progress',
    ready: 'ready',
  }

  for (const order of orders) {
    const status = order.status
    if (!isBoardStatus(status)) continue
    const column = columns.find((item) => item.id === columnByStatus[status])
    column?.cards.push(toBoardOrder(order))
  }

  return columns
}

function formatElapsedTime(createdAt: string, now: number): string {
  const elapsedSeconds = Math.max(
    0,
    Math.floor((now - Date.parse(createdAt)) / 1000),
  )
  const days = Math.floor(elapsedSeconds / 86_400)
  const hours = Math.floor((elapsedSeconds % 86_400) / 3_600)
  const minutes = Math.floor((elapsedSeconds % 3_600) / 60)
  const seconds = elapsedSeconds % 60
  return [
    days > 0 ? `${days}d` : null,
    hours > 0 ? `${hours}h` : null,
    minutes > 0 ? `${minutes}m` : null,
    `${seconds}s`,
  ]
    .filter((unit) => unit !== null)
    .join(' ')
}

function mergeOrdersIntoColumns(
  currentColumns: OrderColumn[],
  fetchedOrders: ApiOrder[],
  latestEventOrders: Map<string, Pick<ApiOrder, 'version' | 'status'>>,
): OrderColumn[] {
  const currentOrders = new Map<
    string,
    { columnId: OrderColumn['id']; card: BoardOrder }
  >()
  for (const column of currentColumns) {
    for (const card of column.cards) {
      currentOrders.set(card.id, { columnId: column.id, card })
    }
  }

  const fetchedOrdersById = new Map(fetchedOrders.map((order) => [order.id, order]))
  const mergedColumns = createColumns(
    fetchedOrders.filter((order) => {
      const latestEvent = latestEventOrders.get(order.id)
      if (
        latestEvent &&
        latestEvent.version > order.version &&
        !isBoardStatus(latestEvent.status)
      ) {
        return false
      }

      const current = currentOrders.get(order.id)
      return !current || current.card.version <= order.version
    }),
  )

  for (const [orderId, current] of currentOrders) {
    const fetched = fetchedOrdersById.get(orderId)
    if (fetched && fetched.version >= current.card.version) continue

    const column = mergedColumns.find((item) => item.id === current.columnId)
    column?.cards.unshift(current.card)
  }

  return mergedColumns
}

function updateOrderInColumns(
  currentColumns: OrderColumn[],
  order: ApiOrder,
): OrderColumn[] {
  const existingOrder = currentColumns
    .flatMap((column) => column.cards)
    .find((card) => card.id === order.id)

  if (!existingOrder || existingOrder.version > order.version) {
    return currentColumns
  }

  const columnsWithoutOrder = currentColumns.map((column) => ({
    ...column,
    cards: column.cards.filter((card) => card.id !== order.id),
  }))

  if (!isBoardStatus(order.status)) {
    return columnsWithoutOrder
  }

  const columnId = order.status === 'in_progress' ? 'in-progress' : order.status
  const targetColumn = columnsWithoutOrder.find((column) => column.id === columnId)
  if (!targetColumn) return columnsWithoutOrder

  return columnsWithoutOrder.map((column) =>
    column.id === columnId
      ? { ...column, cards: [toBoardOrder(order), ...column.cards] }
      : column,
  )
}

export default function App() {
  const [columns, setColumns] = useState<OrderColumn[]>(() => createColumns([]))
  const [now, setNow] = useState(() => Date.now())
  const [connectionStatus, setConnectionStatus] = useState<
    'connected' | 'disconnected'
  >('disconnected')
  const [announcement, setAnnouncement] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [pendingOrderIds, setPendingOrderIds] = useState<string[]>([])
  const [actionError, setActionError] = useState<string | null>(null)
  const [showCancelledOrders, setShowCancelledOrders] = useState(false)
  const [cancelledOrders, setCancelledOrders] = useState<BoardOrder[]>([])
  const [cancelledOrdersLoaded, setCancelledOrdersLoaded] = useState(false)
  const [loadingCancelledOrders, setLoadingCancelledOrders] = useState(false)
  const [cancelledOrdersError, setCancelledOrdersError] = useState<string | null>(null)
  const lastContiguousEventSequence = useRef(0)
  const bufferedEventSequences = useRef(new Set<number>())
  const latestEventOrders = useRef(
    new Map<string, Pick<ApiOrder, 'version' | 'status'>>(),
  )

  const recordLatestEventOrder = (order: ApiOrder) => {
    const previous = latestEventOrders.current.get(order.id)
    if (!previous || order.version >= previous.version) {
      latestEventOrders.current.set(order.id, {
        version: order.version,
        status: order.status,
      })
    }
  }

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const socket = io()
    const handleConnect = () => {
      setConnectionStatus('connected')
      console.log('Connected to Socket.IO server.')
      socket.emit('recover-events', lastContiguousEventSequence.current)
    }
    const handleDisconnect = (reason: string) => {
      setConnectionStatus('disconnected')
      console.log(`Disconnected from Socket.IO server: ${reason}`)
    }
    const recordEventSequence = (sequence: number) => {
      const expectedSequence = lastContiguousEventSequence.current + 1
      if (sequence > expectedSequence) {
        console.warn(
          `Socket.IO event sequence gap: expected ${expectedSequence}, received ${sequence}.`,
        )
        bufferedEventSequences.current.add(sequence)
      } else if (sequence === expectedSequence) {
        lastContiguousEventSequence.current = sequence
        while (
          bufferedEventSequences.current.delete(
            lastContiguousEventSequence.current + 1,
          )
        ) {
          lastContiguousEventSequence.current += 1
        }
      }
    }
    const handleOrderUpdated = ({ sequence, order }: OrderEvent) => {
      recordEventSequence(sequence)
      recordLatestEventOrder(order)
      setColumns((currentColumns) => updateOrderInColumns(currentColumns, order))
      setCancelledOrders((currentOrders) => {
        const existingOrder = currentOrders.find((item) => item.id === order.id)
        if (!existingOrder || existingOrder.version > order.version) {
          return currentOrders
        }
        if (order.status !== 'cancelled') {
          return currentOrders.filter((item) => item.id !== order.id)
        }
        return currentOrders.map((item) =>
          item.id === order.id ? toBoardOrder(order) : item,
        )
      })
    }
    const handleOrderCreated = ({ sequence, order }: OrderEvent) => {
      recordEventSequence(sequence)
      recordLatestEventOrder(order)
      if (order.status !== 'new') return

      setColumns((currentColumns) => {
        const alreadyExists = currentColumns.some((column) =>
          column.cards.some((card) => card.id === order.id),
        )
        if (alreadyExists) return currentColumns

        return currentColumns.map((column) =>
          column.id === 'new'
            ? { ...column, cards: [toBoardOrder(order), ...column.cards] }
            : column,
        )
      })
    }
    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    socket.on('order-updated', handleOrderUpdated)
    socket.on('order-created', handleOrderCreated)

    return () => {
      socket.disconnect()
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
      socket.off('order-updated', handleOrderUpdated)
      socket.off('order-created', handleOrderCreated)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setLoadError(null)

    getAllOrders({ isCancelled: false, signal: controller.signal })
      .then((orders) =>
        setColumns((currentColumns) =>
          mergeOrdersIntoColumns(
            currentColumns,
            orders,
            latestEventOrders.current,
          ),
        ),
      )
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(
            error instanceof Error ? error.message : 'Unable to load orders.',
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [loadAttempt])

  async function changeOrderStatus(
    order: BoardOrder,
    to: OrderStatus,
    action: string,
  ) {
    if (pendingOrderIds.includes(order.id)) return

    setPendingOrderIds((ids) => [...ids, order.id])
    setActionError(null)
    try {
      const updatedOrder = await updateOrderStatus({
        orderId: order.id,
        to,
        expectedVersion: order.version,
      })

      setColumns((currentColumns) => {
        const remainingColumns = currentColumns.map((column) => ({
          ...column,
          cards: column.cards.filter((item) => item.id !== order.id),
        }))
        if (updatedOrder.status === 'cancelled') return remainingColumns
        if (updatedOrder.status === 'completed') return remainingColumns

        const updatedBoardOrder = toBoardOrder(updatedOrder)
        const targetColumnId = updatedOrder.status === 'in_progress'
          ? 'in-progress'
          : updatedOrder.status
        return remainingColumns.map((column) =>
          column.id === targetColumnId
            ? { ...column, cards: [updatedBoardOrder, ...column.cards] }
            : column,
        )
      })

      if (updatedOrder.status === 'cancelled') {
        setCancelledOrders((currentOrders) => [
          toBoardOrder(updatedOrder),
          ...currentOrders.filter((item) => item.id !== updatedOrder.id),
        ])
      }
      setAnnouncement(`${order.title} ${action}.`)
    } catch (error: unknown) {
      setActionError(
        error instanceof Error ? error.message : 'Unable to update order status.',
      )
    } finally {
      setPendingOrderIds((ids) => ids.filter((id) => id !== order.id))
    }
  }

  async function loadCancelledOrders() {
    if (loadingCancelledOrders) return
    setLoadingCancelledOrders(true)
    setCancelledOrdersError(null)
    try {
      const orders = await getAllOrders({ isCancelled: true })
      setCancelledOrders(orders.map(toBoardOrder))
      setCancelledOrdersLoaded(true)
    } catch (error: unknown) {
      setCancelledOrdersError(
        error instanceof Error ? error.message : 'Unable to load cancelled orders.',
      )
    } finally {
      setLoadingCancelledOrders(false)
    }
  }

  async function toggleCancelledOrders() {
    if (showCancelledOrders) {
      setShowCancelledOrders(false)
      return
    }

    setShowCancelledOrders(true)
    if (!cancelledOrdersLoaded) await loadCancelledOrders()
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Forma home">
          <span className="brand-mark" aria-hidden="true">f</span>
          <span>forma</span>
        </a>
        <div className="topbar-meta">
          <span className="workspace-label">KITCHEN</span>
          <span className="workspace-name">Little Olive</span>
          <span
            className={`connection-status connection-status-${connectionStatus}`}
            aria-label={`Socket connection ${connectionStatus}`}
          >
            <span className="connection-status-dot" aria-hidden="true" />
            {connectionStatus === 'connected' ? 'Connected' : 'Disconnected'}
          </span>
          <span className="profile-avatar" aria-label="Your profile">OL</span>
        </div>
      </header>

      <section className="page-content" aria-labelledby="page-title">
        <div className="page-heading">
          <div>
            <p className="eyebrow">LITTLE OLIVE <span>/</span> KITCHEN DISPLAY</p>
            <h1 id="page-title">Orders, at a glance.</h1>
            <p className="page-subtitle">
              Keep every order moving from the kitchen to the table.
            </p>
          </div>
          <button
            className="review-summary review-summary-button"
            aria-label={showCancelledOrders ? 'Show kitchen board' : 'Show cancelled orders'}
            aria-expanded={showCancelledOrders}
            aria-controls={showCancelledOrders ? 'kitchen-board' : 'cancelled-orders'}
            onClick={toggleCancelledOrders}
            type="button"
          >
            <span className="summary-icon" aria-hidden="true">✳</span>
            <strong>{showCancelledOrders ? 'Kitchen board' : 'Cancelled orders'}</strong>
          </button>
        </div>

        {!showCancelledOrders ? (
          <>
            <div className="board-heading">
              <h2>Kitchen board</h2>
              <span className="board-date">Today · Lunch service</span>
            </div>

            {actionError && (
              <div className="action-error" role="alert">
                <span>{actionError}</span>
                <button
                  className="action-error-dismiss"
                  aria-label="Dismiss error"
                  onClick={() => setActionError(null)}
                  type="button"
                >
                  ×
                </button>
              </div>
            )}
            <div id="kitchen-board" className="board" aria-label="Kitchen order board" aria-busy={loading}>
              {loading ? (
                <p className="board-message" role="status">Loading orders…</p>
              ) : loadError ? (
                <div className="board-message board-error" role="alert">
                  <p>{loadError}</p>
                  <button
                    className="button button-accept"
                    onClick={() => setLoadAttempt((attempt) => attempt + 1)}
                    type="button"
                  >
                    Try again
                  </button>
                </div>
              ) : (
                columns.map((column, index) => (
              <section className="board-column" key={column.id} aria-labelledby={`${column.id}-title`}>
                <div className="column-heading">
                  <div className="column-title-wrap">
                    <span className={`column-dot dot-${column.id}`} aria-hidden="true" />
                    <h3 id={`${column.id}-title`}>{column.title}</h3>
                    <span className="column-count">{column.cards.length}</span>
                  </div>
                  <p>{column.description}</p>
                </div>

                <div className="card-list">
                  {column.cards.map((order) => (
                    <article className="review-card" key={order.id}>
                      <div className="card-topline">
                        <span className={`card-label label-${column.id}`}>{order.label}</span>
                        <span className="order-number">{order.id.replace(/^ord-/, '#')}</span>
                      </div>
                      <h4>{order.title}</h4>
                      <p className="card-description">{order.description}</p>
                      <div className="card-footer">
                        <span className="contributor">
                          <span className="contributor-avatar" aria-hidden="true">{order.customer}</span>
                          <span>{order.details}</span>
                        </span>
                        <span className="card-time">
                          {formatElapsedTime(order.createdAt, now)}
                        </span>
                      </div>
                      <div className="card-actions">
                        <button
                          className="button button-reject"
                          onClick={() =>
                            changeOrderStatus(
                              order,
                              'cancelled',
                              secondaryActions[index] === 'Reject'
                                ? 'rejected and cancelled'
                                : 'cancelled',
                            )
                          }
                          disabled={pendingOrderIds.includes(order.id)}
                          type="button"
                        >
                          {secondaryActions[index]}
                        </button>
                        <button
                          className="button button-accept"
                          onClick={() =>
                            changeOrderStatus(
                              order,
                              primaryActions[index].status,
                              primaryActions[index].status === 'completed'
                                ? 'picked up and completed'
                                : `moved to ${columns[index + 1].title}`,
                            )
                          }
                          disabled={pendingOrderIds.includes(order.id)}
                          type="button"
                        >
                          {pendingOrderIds.includes(order.id)
                            ? 'Updating…'
                            : primaryActions[index].label}
                        </button>
                      </div>
                    </article>
                  ))}
                  {column.cards.length === 0 && (
                    <div className="empty-column">
                      <span aria-hidden="true">✓</span>
                      <p>All clear</p>
                      <small>No orders in this stage.</small>
                    </div>
                  )}
                </div>
              </section>
                ))
              )}
            </div>
          </>
        ) : (
          <section className="cancelled-orders" id="cancelled-orders" aria-labelledby="cancelled-orders-title">
            <div className="board-heading">
              <h2 id="cancelled-orders-title">Cancelled orders</h2>
            </div>
            {loadingCancelledOrders ? (
              <p className="board-message" role="status">Loading cancelled orders…</p>
            ) : cancelledOrdersError ? (
              <div className="board-message board-error" role="alert">
                <p>{cancelledOrdersError}</p>
                <button
                  className="button button-accept"
                  onClick={() => void loadCancelledOrders()}
                  type="button"
                >
                  Try again
                </button>
              </div>
            ) : cancelledOrders.length === 0 ? (
              <p className="cancelled-empty">No cancelled orders.</p>
            ) : (
              <div className="cancelled-list">
                {cancelledOrders.map((order) => (
                  <article className="review-card cancelled-card" key={order.id}>
                    <div className="card-topline">
                      <span className="card-label label-cancelled">{order.label}</span>
                      <span className="order-number">{order.id.replace(/^ord-/, '#')}</span>
                    </div>
                    <h4>{order.title}</h4>
                    <p className="card-description">{order.description}</p>
                    <div className="card-footer">
                      <span className="contributor">
                        <span className="contributor-avatar" aria-hidden="true">{order.customer}</span>
                        <span>{order.details}</span>
                      </span>
                      <span className="card-time">{order.time}</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
        <p className="sr-only" role="status">{announcement}</p>
      </section>
    </main>
  )
}
