import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { createApp } from './app.js'
import type { Order } from './data/orders.js'
import { startOrderExpiryWorker } from './services/order-expiry-worker.js'
import { startOrderSimulator } from './services/order-simulator.js'
import type { OrderSimulatorOptions } from './services/order-simulator.js'

const port = Number(process.env.PORT ?? 3000)
const io = new Server()
const simulatorEnabled = process.env.ORDER_SIMULATOR_ENABLED ?? 'false'
if (simulatorEnabled !== 'true' && simulatorEnabled !== 'false') {
  throw new Error('ORDER_SIMULATOR_ENABLED must be "true" or "false".')
}

function getOrderSimulatorOptions(): OrderSimulatorOptions | undefined {
  if (simulatorEnabled !== 'true') return undefined

  const intervalMs = Number(process.env.ORDER_SIMULATOR_INTERVAL_MS ?? 5_000)
  const duplicateProbability = Number(
    process.env.ORDER_SIMULATOR_DUPLICATE_PROBABILITY ?? 0.1,
  )
  if (!Number.isSafeInteger(intervalMs) || intervalMs < 1) {
    throw new Error('ORDER_SIMULATOR_INTERVAL_MS must be a positive safe integer.')
  }
  if (
    !Number.isFinite(duplicateProbability) ||
    duplicateProbability < 0 ||
    duplicateProbability > 1
  ) {
    throw new Error(
      'ORDER_SIMULATOR_DUPLICATE_PROBABILITY must be between 0 and 1.',
    )
  }
  return { intervalMs, duplicateProbability }
}

const orderSimulatorOptions = getOrderSimulatorOptions()
let eventSequence = 0
type OrderEventName = 'order-created' | 'order-updated'
type OrderEvent = {
  sequence: number
  eventName: OrderEventName
  order: Order
}
const eventHistory: OrderEvent[] = []

function publishOrderEvent(eventName: OrderEventName, order: Order) {
  eventSequence += 1
  const event = { sequence: eventSequence, eventName, order }
  eventHistory.push(event)
  io.emit(eventName, { sequence: event.sequence, order: event.order })
}

const publishOrderUpdated = (order: Order) =>
  publishOrderEvent('order-updated', order)
const publishOrderCreated = (order: Order) =>
  publishOrderEvent('order-created', order)
const app = createApp(publishOrderUpdated, publishOrderCreated)
const httpServer = createServer(app)

io.attach(httpServer)

io.on('connection', (socket) => {
  socket.on('recover-events', (lastContiguousSequence: unknown) => {
    if (
      typeof lastContiguousSequence !== 'number' ||
      !Number.isSafeInteger(lastContiguousSequence) ||
      lastContiguousSequence < 0
    ) {
      console.warn('Ignoring recover-events request with an invalid sequence.')
      return
    }

    for (const event of eventHistory) {
      if (event.sequence > lastContiguousSequence) {
        socket.emit(event.eventName, {
          sequence: event.sequence,
          order: event.order,
        })
      }
    }
  })
})

let stopOrderExpiryWorker = () => {}
let stopOrderSimulator = () => {}
let isShuttingDown = false
const shutdown = () => {
  if (isShuttingDown) return
  isShuttingDown = true
  stopOrderExpiryWorker()
  stopOrderSimulator()
  io.close(() => {
    console.log('Server shut down.')
  })
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)

httpServer.listen(port, () => {
  if (!isShuttingDown) {
    stopOrderExpiryWorker = startOrderExpiryWorker(publishOrderUpdated)
    if (orderSimulatorOptions) {
      stopOrderSimulator = startOrderSimulator(
        publishOrderCreated,
        orderSimulatorOptions,
      )
      console.log(
        `Order simulator enabled (interval ${orderSimulatorOptions.intervalMs}ms, duplicate probability ${orderSimulatorOptions.duplicateProbability}).`,
      )
    }
  }
  console.log(`Server listening on port ${port}`)
})
