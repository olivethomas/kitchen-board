import cors from 'cors'
import express from 'express'
import { createOrderStatusRouter } from './routes/order-status.js'
import type { OrderUpdatedPublisher } from './routes/order-status.js'
import { createOrdersRouter } from './routes/orders.js'
import type { OrderCreatedPublisher } from './routes/orders.js'

export function createApp(
  publishOrderUpdated?: OrderUpdatedPublisher,
  publishOrderCreated?: OrderCreatedPublisher,
) {
  const app = express()

  app.use(cors())
  app.use(express.json())

  app.get('/health', (_request, response) => {
    response.status(200).json({ status: 'ok' })
  })

  app.use(
    '/orders',
    createOrderStatusRouter(publishOrderUpdated),
    createOrdersRouter(publishOrderCreated),
  )

  return app
}

const app = createApp()
export default app
