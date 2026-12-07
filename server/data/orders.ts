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

export const orders: Order[] = [
  {
    id: 'ord-1042',
    source: 'website',
    externalId: 'web-1042',
    items: [
      { name: 'Classic cheeseburger', quantity: 1, notes: 'No pickles' },
      { name: 'French fries', quantity: 1, notes: '' },
      { name: 'Vanilla shake', quantity: 1, notes: 'Large' },
    ],
    status: 'new',
    version: 1,
    createdAt: '2026-12-01T10:02:00.000Z',
  },
  {
    id: 'ord-1043',
    source: 'ubereats',
    externalId: 'ue-7821',
    items: [
      { name: 'Margherita pizza', quantity: 1, notes: 'Well done' },
      { name: 'Side salad', quantity: 1, notes: 'Dressing on the side' },
    ],
    status: 'new',
    version: 1,
    createdAt: '2026-12-01T10:05:00.000Z',
  },
  {
    id: 'ord-1044',
    source: 'doordash',
    externalId: 'dd-4397',
    items: [
      { name: 'Chicken noodle soup', quantity: 1, notes: 'Extra crackers' },
      { name: 'Toasted sourdough sandwich', quantity: 1, notes: 'No onions' },
    ],
    status: 'new',
    version: 1,
    createdAt: '2026-12-01T10:07:00.000Z',
  },
  {
    id: 'ord-1039',
    source: 'website',
    externalId: 'web-1039',
    items: [
      { name: 'Fish tacos', quantity: 2, notes: 'Salsa on the side' },
      { name: 'Chips and guacamole', quantity: 1, notes: '' },
    ],
    status: 'in_progress',
    version: 2,
    createdAt: '2026-12-01T09:52:00.000Z',
  },
  {
    id: 'ord-1040',
    source: 'ubereats',
    externalId: 'ue-7818',
    items: [
      { name: 'Mushroom risotto', quantity: 1, notes: 'Extra parmesan' },
      { name: 'Roasted vegetables', quantity: 1, notes: '' },
    ],
    status: 'in_progress',
    version: 2,
    createdAt: '2026-12-01T09:50:00.000Z',
  },
  {
    id: 'ord-1036',
    source: 'doordash',
    externalId: 'dd-4389',
    items: [
      { name: 'Avocado toast', quantity: 1, notes: 'Whole grain' },
      { name: 'Poached egg', quantity: 1, notes: 'Medium' },
      { name: 'Oat latte', quantity: 1, notes: 'Iced' },
    ],
    status: 'ready',
    version: 3,
    createdAt: '2026-12-01T09:43:00.000Z',
  },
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
