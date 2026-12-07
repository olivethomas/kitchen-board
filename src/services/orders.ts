export type OrderSource = 'website' | 'ubereats' | 'doordash'
export type OrderStatus =
  | 'new'
  | 'in_progress'
  | 'ready'
  | 'completed'
  | 'cancelled'

export type OrderItem = {
  name: string
  quantity: number
  notes: string
}

export type Order = {
  id: string
  source: OrderSource
  externalId: string
  items: OrderItem[]
  status: OrderStatus
  version: number
  createdAt: string
}

export type OrderPage = {
  orders: Order[]
  nextCursor: string | null
}

export type GetOrdersOptions = {
  isCancelled?: boolean
  limit?: number
  cursor?: string
  signal?: AbortSignal
}

export type UpdateOrderStatus = {
  orderId: string
  to: OrderStatus
  expectedVersion: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isOrder(value: unknown): value is Order {
  if (!isRecord(value)) return false

  const order = value
  return (
    typeof order.id === 'string' &&
    ['website', 'ubereats', 'doordash'].includes(String(order.source)) &&
    typeof order.externalId === 'string' &&
    Array.isArray(order.items) &&
    order.items.every(
      (item: unknown) =>
        isRecord(item) &&
        typeof item.name === 'string' &&
        typeof item.quantity === 'number' &&
        typeof item.notes === 'string',
    ) &&
    ['new', 'in_progress', 'ready', 'completed', 'cancelled'].includes(
      String(order.status),
    ) &&
    typeof order.version === 'number' &&
    typeof order.createdAt === 'string' &&
    Number.isFinite(Date.parse(order.createdAt))
  )
}

function isOrderPage(value: unknown): value is OrderPage {
  if (!isRecord(value)) return false

  const page = value
  return (
    Array.isArray(page.orders) &&
    page.orders.every(isOrder) &&
    (typeof page.nextCursor === 'string' || page.nextCursor === null)
  )
}

async function getErrorMessage(
  response: Response,
  action: string,
): Promise<string> {
  let message = `Unable to ${action} (HTTP ${response.status}).`
  try {
    const body: unknown = await response.json()
    if (
      isRecord(body) &&
      typeof body.error === 'string'
    ) {
      message = body.error
    }
  } catch {
    // Keep the HTTP status message when the error response is not JSON.
  }
  return message
}

export async function getOrders({
  isCancelled = false,
  limit,
  cursor,
  signal,
}: GetOrdersOptions = {}): Promise<OrderPage> {
  const searchParams = new URLSearchParams({
    isCancelled: String(isCancelled),
  })
  if (limit !== undefined) searchParams.set('limit', String(limit))
  if (cursor !== undefined) searchParams.set('cursor', cursor)

  const response = await fetch(`/orders?${searchParams.toString()}`, { signal })
  if (!response.ok) {
    throw new Error(await getErrorMessage(response, 'load orders'))
  }

  const body: unknown = await response.json()
  if (!isOrderPage(body)) {
    throw new Error('The orders API returned an invalid response.')
  }
  return body
}

export async function updateOrderStatus({
  orderId,
  to,
  expectedVersion,
}: UpdateOrderStatus): Promise<Order> {
  const response = await fetch(
    `/orders/${encodeURIComponent(orderId)}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, expectedVersion }),
    },
  )

  if (!response.ok) {
    throw new Error(await getErrorMessage(response, 'update order'))
  }

  const body: unknown = await response.json()
  if (!isOrder(body)) {
    throw new Error('The orders API returned an invalid order response.')
  }
  return body
}

export async function getAllOrders(
  options: Omit<GetOrdersOptions, 'cursor'> = {},
): Promise<Order[]> {
  const allOrders: Order[] = []
  let cursor: string | undefined

  do {
    const page = await getOrders({ ...options, cursor })
    allOrders.push(...page.orders)
    cursor = page.nextCursor ?? undefined
  } while (cursor)

  return allOrders
}
