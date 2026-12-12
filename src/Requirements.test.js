// Automated requirement tests for Catcow.
// Each test name starts with the requirement ID it checks (e.g. "PI13 …").
// These cover the app's logic (stock math, tasks, validation, orders, cart totals, navigation,
// product content). Screen-only requirements (layout, clicks, maps) are listed as to-dos in
// requirements.todo.test.js so the whole list stays visible.
//
// Run with: npm test   (or: npx vitest run src/requirements.test.js)

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Supabase is replaced with a fake so these tests never touch the real database.
// ---------------------------------------------------------------------------
const db = vi.hoisted(() => ({ orders: [], cut_stock: [], rpcCalls: [] }))

vi.mock('./lib/supabase', () => {
  const query = (table) => {
    const q = {
      select: () => q, eq: () => q, neq: () => q, in: () => q, order: () => q, limit: () => q,
      maybeSingle: () => q, single: () => q,
      then: (resolve, reject) => Promise.resolve({ data: db[table] ?? [], error: null }).then(resolve, reject),
    }
    return q
  }
  const channel = { on: () => channel, subscribe: () => channel }
  return {
    supabase: {
      from: query,
      rpc: async (name, args) => {
        db.rpcCalls.push({ name, args })
        return { data: null, error: null }
      },
      channel: () => channel,
      removeChannel: () => {},
      auth: { getSession: async () => ({ data: { session: null }, error: null }) },
    },
  }
})

import {
  CHIPS, COOKING_METHODS, availableOf, availableByPart, chipCounts, filterCuts, groupCuts,
  headerTotals, isDirty, rowStatus, validateCut,
} from './inventory/inventory'
import {
  FILTERS, attentionLine, buildTasks, filterTasks, formatAge, greeting, nextProcessing,
  orderShortages, processingProgress, splitTasks, taskCounts, weekStats,
} from './today/today'
import { fromRow, readPhoto, splitList, toRow, validate } from './profile/profile'
import { isValidZip, producerLinks, producerTitle, readZip, saveZip, visibleCount } from './navigation/navigation'
import * as orders from './lib/OrdersStore'
import { formatMoney, itemEstimate } from './cart/CartContext'
import { contentFor } from './lib/products'
import { CUTS } from './lib/cuts'
import { coordinates, distanceMiles, normalizeZip } from './lib/zipLocation'

// ---------------------------------------------------------------------------
// Sample data
// ---------------------------------------------------------------------------
const cut = (over = {}) => ({
  id: 1, name: 'Chuck roast', part: 'Chuck', batchCode: 'LF-0912', pricePerPound: 9.5,
  poundsPerPackage: 3, onHand: 10, held: 0, isLive: true, isFeatured: false, description: '',
  photoPath: '', cookingTags: [], ...over,
})

const inventoryCuts = [
  cut({ id: 1, name: 'Chuck roast', part: 'Chuck', onHand: 10, held: 2 }),               // 8 available
  cut({ id: 2, name: 'Denver steak', part: 'Chuck', onHand: 3, held: 0 }),               // 3 → running low
  cut({ id: 3, name: 'Skirt steak', part: 'Plate', onHand: 2, held: 2 }),                // 0 → sold out
  cut({ id: 4, name: 'Flank steak', part: 'Flank', onHand: 6, held: 0, isLive: false }), // draft
  cut({ id: 5, name: 'Ribeye steak', part: 'Rib', onHand: 1, held: 4 }),                 // held > on hand
]

const validProfile = (over = {}) => ({
  id: 8, version: 0, name: "Hannah's Farm", location: 'Ellensburg, WA', story: 'Our cows.',
  practices: ['Rotational grazing'], cover_photo: '', logo: '', photos: [],
  delivery_enabled: true, pickup_enabled: true, delivery_minimum: 15, delivery_lead_time_days: 2,
  contact_email: 'farm@example.com', contact_phone: '(509) 555-0100',
  zones: [{ id: 1, name: 'Kittitas', fee: 12, delivery_days: ['Mon'], zips: '98926, 98922' }],
  pickups: [{ id: 1, name: 'Farm Stand', days: ['Mon', 'Tue'], address: '2 Ranch Rd', times: '12PM-3PM', photo: '' }],
  ...over,
})

// ===========================================================================
// Inventory (Screen 10)
// ===========================================================================
describe('Inventory', () => {
  it('PI3 header shows the total available packages across all cuts', () => {
    expect(headerTotals(inventoryCuts).available).toBe(8 + 3 + 0 + 6 + 0)
  })

  it('PI4 header shows the total number of cuts', () => {
    expect(headerTotals(inventoryCuts).cuts).toBe(5)
  })

  it('PI7 search shows only cuts whose name contains the text, ignoring case', () => {
    const names = filterCuts(inventoryCuts, { search: 'STEAK' }).map((c) => c.name)
    expect(names).toEqual(['Denver steak', 'Skirt steak', 'Flank steak', 'Ribeye steak'])
  })

  it('PI8 a search with no matches returns no cuts (page shows "No cuts match your search.")', () => {
    expect(filterCuts(inventoryCuts, { search: 'oxtail' })).toEqual([])
  })

  it('PI9 the chips are All, Live, Drafts, Running low and Sold out', () => {
    expect(CHIPS.map((c) => c.label)).toEqual(['All', 'Live', 'Drafts', 'Running low', 'Sold out'])
  })

  it('PI10 the All chip shows every cut', () => {
    expect(filterCuts(inventoryCuts, { chip: 'all' })).toHaveLength(5)
  })

  it('PI11 Live shows only live cuts', () => {
    expect(filterCuts(inventoryCuts, { chip: 'live' }).every((c) => c.isLive)).toBe(true)
    expect(chipCounts(inventoryCuts).live).toBe(4)
  })

  it('PI12 Drafts shows only draft cuts', () => {
    expect(filterCuts(inventoryCuts, { chip: 'drafts' }).map((c) => c.name)).toEqual(['Flank steak'])
  })

  it('PI13 Running low shows cuts with 3 or fewer available, including sold out', () => {
    const names = filterCuts(inventoryCuts, { chip: 'low' }).map((c) => c.name)
    expect(names).toEqual(['Denver steak', 'Skirt steak', 'Ribeye steak'])
  })

  it('PI14 Sold out shows only cuts with 0 available', () => {
    expect(filterCuts(inventoryCuts, { chip: 'soldout' }).map((c) => c.name)).toEqual(['Skirt steak', 'Ribeye steak'])
  })

  it('PI15 one bar per part of the cow that has at least one cut', () => {
    expect(availableByPart(inventoryCuts).map((b) => b.part)).toEqual(['Chuck', 'Rib', 'Plate', 'Flank'])
  })

  it('PI16 each bar shows the packages left across all cuts from that part', () => {
    const chuck = availableByPart(inventoryCuts).find((b) => b.part === 'Chuck')
    expect(chuck.available).toBe(8 + 3)
  })

  it('PI17/PI18 choosing a part shows only cuts from that part', () => {
    expect(filterCuts(inventoryCuts, { part: 'Chuck' }).map((c) => c.id)).toEqual([1, 2])
  })

  it('PI23 cuts are grouped under related-part headings (Plate & Flank share one)', () => {
    const groups = groupCuts(inventoryCuts)
    expect(groups.map((g) => g.name)).toEqual(['Chuck', 'Rib', 'Plate & Flank'])
    expect(groups.find((g) => g.name === 'Plate & Flank').cuts).toHaveLength(2)
  })

  it('PI27 available packages = on hand − held', () => {
    expect(availableOf(cut({ onHand: 10, held: 2 }))).toBe(8)
  })

  it('PI34 held greater than on hand shows 0 available', () => {
    expect(availableOf(cut({ onHand: 1, held: 4 }))).toBe(0)
  })

  it('PI35 0 available is marked sold out (shown in red)', () => {
    expect(rowStatus(cut({ onHand: 2, held: 2 }))).toBe('sold-out')
  })

  it('PI36 1 to 3 available shows the Running low indicator', () => {
    for (const onHand of [1, 2, 3]) expect(rowStatus(cut({ onHand, held: 0 }))).toBe('low')
    expect(rowStatus(cut({ onHand: 4, held: 0 }))).toBe('ok')
  })

  it('PI45 any changed field counts as an unsaved change', () => {
    const saved = cut()
    const draft = { description: '', onHand: '10', pricePerPound: '9.5', poundsPerPackage: '3', isLive: true, isFeatured: false, photo: '', cookingTags: [] }
    expect(isDirty(saved, draft)).toBe(false)
    expect(isDirty(saved, { ...draft, pricePerPound: '11' })).toBe(true)
    expect(isDirty(saved, { ...draft, photo: 'data:image/jpeg;base64,x' })).toBe(true)
    expect(isDirty(saved, { ...draft, cookingTags: ['Grill'] })).toBe(true)
  })

  it('PI49 price per pound that is empty, 0, negative or not a number is rejected', () => {
    for (const pricePerPound of ['', '0', '-2', 'abc']) {
      expect(validateCut({ pricePerPound, poundsPerPackage: '1', onHand: '1' }).pricePerPound).toBeTruthy()
    }
  })

  it('PI50 pounds per package that is empty, 0, negative or not a number is rejected', () => {
    for (const poundsPerPackage of ['', '0', '-1', 'x']) {
      expect(validateCut({ pricePerPound: '10', poundsPerPackage, onHand: '1' }).poundsPerPackage).toBeTruthy()
    }
  })

  it('PI51 on hand cannot be changed to less than the held count', () => {
    const errors = validateCut({ pricePerPound: '10', poundsPerPackage: '1', onHand: '1' }, { held: 3, savedOnHand: 5 })
    expect(errors.onHand).toMatch(/held/)
  })

  it('PI51 an unchanged on-hand count is never rejected, even below held', () => {
    expect(validateCut({ pricePerPound: '10', poundsPerPackage: '1', onHand: '1' }, { held: 3, savedOnHand: 1 }).onHand).toBeUndefined()
  })

  it('PI52 on hand that is empty or not a whole non-negative number is rejected', () => {
    for (const onHand of ['', '-1', '2.5', 'ten']) {
      expect(validateCut({ pricePerPound: '10', poundsPerPackage: '1', onHand }).onHand).toBeTruthy()
    }
  })

  it('PI55 a new cut with an empty name is not created', () => {
    expect(validateCut({ name: '  ', pricePerPound: '10', poundsPerPackage: '1', onHand: '1' }, { isNew: true }).name).toBeTruthy()
  })

  it('PI43 valid values produce no errors', () => {
    expect(validateCut({ pricePerPound: '10', poundsPerPackage: '1', onHand: '4' })).toEqual({})
  })

  it('Cooking methods offered in the edit panel match the product page recipes', () => {
    expect(COOKING_METHODS).toEqual(['Grill', 'Pan-sear', 'Braise', 'Roast', 'Smoke', 'Stew'])
  })
})

// ===========================================================================
// Today (tasks, filters, This week, processing date)
// ===========================================================================
describe('Today', () => {
  const todayCuts = [
    { id: 1, name: 'Brisket', batchCode: 'LF-1010', onHand: 3, held: 0, isLive: true },     // 3 left → low
    { id: 2, name: 'Ribeye', batchCode: 'LF-1010', onHand: 10, held: 2, isLive: true },     // 8 left
    { id: 3, name: 'Skirt steak', batchCode: 'LF-1010', onHand: 2, held: 2, isLive: true }, // sold out → low
    { id: 4, name: 'Oxtail', batchCode: 'HP-9999', onHand: 0, held: 0, isLive: false },     // draft
    { id: 5, name: 'Cheeks', batchCode: 'HP-9999', onHand: 4, held: 0, isLive: false },     // draft
  ]
  const item = (cutId, quantity, allocated, pricePerPound = 20, poundsPerPackage = 1) =>
    ({ cutId, quantity, allocated, pricePerPound, poundsPerPackage })
  const todayOrders = [
    { id: 'a', number: 'CC-1', status: 'new', createdAt: '2026-12-01T10:00:00Z', items: [item(2, 2, 2)] },
    { id: 'b', number: 'CC-2', status: 'new', createdAt: '2026-12-02T10:00:00Z', items: [item(1, 5, 3, 10, 3)] },
    { id: 'c', number: 'CC-3', status: 'confirmed', createdAt: '2026-11-30T10:00:00Z', items: [item(2, 1, 1)] },
  ]
  const tasks = buildTasks(todayOrders, todayCuts)

  it('TT1 a "Confirm N order requests" task counts the waiting requests', () => {
    expect(tasks.find((t) => t.type === 'order-requests').title).toBe('Confirm 2 order requests')
  })

  it('TT2 the order request task has the "Orders" tag and a "Review" button', () => {
    const task = tasks.find((t) => t.type === 'order-requests')
    expect(task.tag).toBe('Orders')
    expect(task.action).toBe('Review')
  })

  it('TT4 an order asking for more than is available gets a "requests more than you have" task', () => {
    const conflict = tasks.find((t) => t.type === 'conflict')
    expect(conflict.title).toBe('CC-2 requests more than you have')
    expect(orderShortages(todayOrders, todayCuts).get('b')).toBe(2)
  })

  it('TT5 the conflict task has a "Conflict" tag and a "Resolve" button', () => {
    const conflict = tasks.find((t) => t.type === 'conflict')
    expect(conflict.tag).toBe('Conflict')
    expect(conflict.action).toBe('Resolve')
  })

  it('TL4 conflict tasks are listed above all other tasks', () => {
    expect(tasks[0].type).toBe('conflict')
  })

  it('TT6/TT7 one "[Cut] is running low" task per live cut with 3 or fewer left', () => {
    const low = tasks.filter((t) => t.type === 'low-stock').map((t) => t.title)
    expect(low).toEqual(['Brisket is running low', 'Skirt steak is running low'])
  })

  it('TT8 the low-stock task has the "Stock" tag and an "Update" button', () => {
    const task = tasks.find((t) => t.type === 'low-stock')
    expect(task.tag).toBe('Stock')
    expect(task.action).toBe('Update')
  })

  it('TT9 a batch with unpublished cuts gets "Publish N drafts from batch [ID]"', () => {
    expect(tasks.find((t) => t.type === 'publish').title).toBe('Publish 2 drafts from batch HP-9999')
  })

  it('TT10 the publish task has the "Listings" tag and a "Publish" button', () => {
    const task = tasks.find((t) => t.type === 'publish')
    expect(task.tag).toBe('Listings')
    expect(task.action).toBe('Publish')
  })

  it('TT11 a task only exists while its condition is true', () => {
    const calm = buildTasks([], [{ id: 1, name: 'Ribeye', batchCode: 'X', onHand: 20, held: 0, isLive: true }])
    expect(calm).toEqual([])
  })

  it('TL5a/TL5c/TL5d task buttons lead to Orders and Inventory', () => {
    expect(tasks.find((t) => t.type === 'order-requests').to).toBe('/producer/orders')
    expect(tasks.find((t) => t.type === 'low-stock').to).toBe('/producer/inventory')
    expect(tasks.find((t) => t.type === 'publish').to).toBe('/producer/inventory')
  })

  it('F1 filters are All, Orders, Stock and Listings, each with a count', () => {
    expect(FILTERS.map((f) => f.label)).toEqual(['All', 'Orders', 'Stock', 'Listings'])
    expect(taskCounts(tasks)).toEqual({ all: 5, orders: 2, stock: 2, listings: 1 })
  })

  it('F2 the All filter shows every open task', () => {
    expect(filterTasks(tasks, 'all')).toHaveLength(tasks.length)
  })

  it('F3 a filter shows only tasks in that category', () => {
    expect(filterTasks(tasks, 'stock').every((t) => t.category === 'Stock')).toBe(true)
  })

  it('F4 a category with no tasks returns nothing (page shows "Nothing Needs Attention")', () => {
    expect(filterTasks(buildTasks([], todayCuts.slice(3)), 'orders')).toEqual([])
  })

  it('CX1 a checked-off task moves from the open list to Completed', () => {
    const { open, completed } = splitTasks(tasks, [tasks[0].key])
    expect(open).toHaveLength(tasks.length - 1)
    expect(completed.map((t) => t.key)).toEqual([tasks[0].key])
  })

  it('T1 the greeting includes the producer\'s first name', () => {
    expect(greeting('Hannah', new Date(2026, 11, 11, 19))).toBe('Good evening, Hannah.')
    expect(greeting('Hannah', new Date(2026, 11, 11, 9))).toBe('Good morning, Hannah.')
  })

  it('T2 the number of tasks to do is shown', () => {
    expect(attentionLine(3)).toBe('3 items need attention.')
    expect(attentionLine(1)).toBe('1 item needs attention.')
  })

  it('TL6 no open tasks shows "You\'re all caught up."', () => {
    expect(attentionLine(0)).toBe("You're all caught up.")
  })

  it('TL2e each task shows the time since it was created', () => {
    const now = new Date('2026-12-11T12:00:00Z')
    expect(formatAge('2026-12-11T11:48:00Z', now)).toMatch(/12/)
    expect(formatAge('2026-12-09T12:00:00Z', now)).toMatch(/2\s*d/i)
    expect(formatAge(null, now)).toBe('')
  })

  it('W1 Packages available is the total of packages available for sale', () => {
    expect(weekStats(todayOrders, todayCuts).packagesAvailable).toBe(3 + 8 + 0 + 0 + 4)
  })

  it('W2 Pending value is the estimated value of new order requests', () => {
    // CC-1: 2 × $20 × 1 lb = $40; CC-2: 5 × $10 × 3 lb = $150
    expect(weekStats(todayOrders, todayCuts).pendingValue).toBe(190)
  })

  it('W3 Confirmed orders is the number of confirmed orders', () => {
    expect(weekStats(todayOrders, todayCuts).confirmedOrders).toBe(1)
  })

  it('PD2 the next processing date is the earliest one today or later, with its processor', () => {
    const batches = [
      { batchCode: 'A', processingDate: '2026-12-01', processorName: 'Old Co.' },
      { batchCode: 'B', processingDate: '2026-12-20', processorName: 'Later Co.' },
      { batchCode: 'C', processingDate: '2026-12-15', processorName: 'Lorem Processing Co.' },
    ]
    expect(nextProcessing(batches, '2026-12-11').processorName).toBe('Lorem Processing Co.')
  })

  it('PD3 the progress bar value is between 0 and 1', () => {
    const p = processingProgress({ processingDate: '2026-12-21', createdAt: '2026-12-01T00:00:00Z' }, '2026-12-11')
    expect(p).toBeGreaterThan(0)
    expect(p).toBeLessThan(1)
  })

  it('PD4 with nothing scheduled there is no next processing date', () => {
    expect(nextProcessing([], '2026-12-11')).toBeNull()
  })
})

// ===========================================================================
// Farm Profile (validation and saving)
// ===========================================================================
describe('Farm Profile', () => {
  it('FP47 a complete, valid profile has no errors', () => {
    expect(validate(validProfile())).toEqual({})
  })

  it('FP49 saving without a farm name shows an error', () => {
    expect(validate(validProfile({ name: '  ' })).name).toBeTruthy()
  })

  it('FP50 saving without a farm location shows an error', () => {
    expect(validate(validProfile({ location: '' })).location).toBeTruthy()
  })

  it('FP51 an invalid email shows an error', () => {
    expect(validate(validProfile({ contact_email: 'not-an-email' })).contact_email).toBeTruthy()
  })

  it('FP52 a phone number that is not 10 digits shows an error', () => {
    expect(validate(validProfile({ contact_phone: '555-0100' })).contact_phone).toBeTruthy()
    expect(validate(validProfile({ contact_phone: '5095550100' })).contact_phone).toBeUndefined()
  })

  it('FP53 a delivery ZIP that is not 5 digits shows an error', () => {
    const zones = [{ id: 1, name: 'Zone', fee: 5, delivery_days: ['Mon'], zips: '9892' }]
    expect(validate(validProfile({ zones })).zones0).toBeTruthy()
  })

  it('FP56 turning off both delivery and pickup shows "Turn on delivery or pickup so shoppers can get their order"', () => {
    const errors = validate(validProfile({ delivery_enabled: false, pickup_enabled: false }))
    expect(errors.methods).toMatch(/Turn on delivery or pickup so shoppers can get their order/)
  })

  it('FP57 invalid information blocks saving (errors are returned)', () => {
    expect(Object.keys(validate(validProfile({ name: '', contact_email: 'x' }))).length).toBeGreaterThan(0)
  })

  it('FP17 more than four gallery photos is not allowed', () => {
    expect(validate(validProfile({ photos: ['1', '2', '3', '4', '5'] })).photos).toBeTruthy()
    expect(validate(validProfile({ photos: ['1', '2', '3', '4'] })).photos).toBeUndefined()
  })

  it('FP-reach7 a delivery fee below 0 shows an error', () => {
    const zones = [{ id: 1, name: 'Zone', fee: -1, delivery_days: ['Mon'], zips: '98926' }]
    expect(validate(validProfile({ zones })).zones0).toBeTruthy()
  })

  it('FP-reach8 a minimum order below 0 shows an error', () => {
    expect(validate(validProfile({ delivery_minimum: -5 })).delivery_minimum).toBeTruthy()
  })

  it('FP38/FP26 pickup and delivery days must be chosen', () => {
    const pickups = [{ id: 1, name: 'Stand', days: [], address: '1 Rd', times: '9-12' }]
    expect(validate(validProfile({ pickups })).pickups0).toBeTruthy()
  })

  it('FP54 a file that is not JPG or PNG shows an error', async () => {
    const gif = new File(['GIF89a'], 'cow.gif', { type: 'image/gif' })
    await expect(readPhoto(gif)).rejects.toThrow('Choose a JPG or PNG photo.')
  })

  it('FP55 a photo larger than 5 MB shows an error', async () => {
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' })
    await expect(readPhoto(big)).rejects.toThrow('Choose a photo of 5 MB or less.')
  })

  it('FP48 what is saved is what the public page reads back (save → load keeps the values)', () => {
    const row = toRow(validProfile({ logo: 'data:image/jpeg;base64,logo', photos: ['p1', 'p2'] }))
    expect(row).toMatchObject({ name: "Hannah's Farm", town: 'Ellensburg', state: 'WA', logo: 'data:image/jpeg;base64,logo' })
    expect(row.delivery_zones[0].zip_codes).toEqual(['98926', '98922'])
    expect(row.farm_photos).toEqual([{ image: 'p1', position: 0 }, { image: 'p2', position: 1 }])

    const back = fromRow({ ...row, profile_version: 3 })
    expect(back.location).toBe('Ellensburg, WA')
    expect(back.photos).toEqual(['p1', 'p2'])
    expect(back.logo).toBe('data:image/jpeg;base64,logo')
    expect(back.zones[0].zips).toBe('98926, 98922')
    expect(back.version).toBe(3)
  })

  it('FP19/FP20/FP32/FP33 delivery and pickup on/off are saved', () => {
    const row = toRow(validProfile({ delivery_enabled: false, pickup_enabled: true }))
    expect(row.delivery_enabled).toBe(false)
    expect(row.pickup_enabled).toBe(true)
  })

  it('FP27 ZIP codes can be entered separated by commas or spaces, without duplicates', () => {
    expect(splitList('98926, 98922 98926')).toEqual(['98926', '98922', '98926'])
    expect(toRow(validProfile({ zones: [{ id: 1, name: 'Z', fee: 0, delivery_days: ['Mon'], zips: '98926, 98922 98926' }] }))
      .delivery_zones[0].zip_codes).toEqual(['98926', '98922'])
  })
})

// ===========================================================================
// Orders (board rules, shortages, weights, final price, emails)
// ===========================================================================
describe('Orders', () => {
  const orderRow = (over = {}) => ({
    id: 1, order_number: 'CC-1', shopper_name: 'Test Shopper', shopper_email: 'test@example.com',
    status: 'new', delivery_date: null, delivered_at: null, created_at: '2026-12-11T10:00:00Z',
    items: [{ id: 11, cut_id: 2, quantity: 2, reserved_quantity: 2, price_per_pound: '13', pounds_per_package: '1', actual_weights: null, cut: { name: 'Chuck eye steak' } }],
    ...over,
  })

  beforeEach(async () => {
    // The store logs fake emails and expected errors; keep the test output clean.
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    db.rpcCalls.length = 0
    db.orders = [
      orderRow(),
      orderRow({
        id: 2, order_number: 'CC-2', items: [{ id: 21, cut_id: 2, quantity: 5, reserved_quantity: 3, price_per_pound: '13', pounds_per_package: '1', actual_weights: null, cut: { name: 'Chuck eye steak' } }],
      }),
      orderRow({
        id: 3, order_number: 'CC-3', status: 'confirmed', items: [{ id: 31, cut_id: 2, quantity: 2, reserved_quantity: 2, price_per_pound: '10', pounds_per_package: '1', actual_weights: null, cut: { name: 'Chuck eye steak' } }],
      }),
    ]
    db.cut_stock = [{ id: 2, name: 'Chuck eye steak', on_hand: 8, reserved: 4 }]
    await orders.loadData()
  })

  it('PO10 the board has four columns: New, Confirmed, Packed, Delivered', () => {
    expect(orders.STATUSES).toEqual(['new', 'confirmed', 'packed', 'delivered'])
  })

  it('PO11 each order is in exactly one column', () => {
    for (const o of orders.getState().orders) expect(orders.STATUSES).toContain(o.status)
  })

  it('OC1/OC2 each order has its number and shopper name', () => {
    const o = orders.getState().orders.find((x) => x.id === 'CC-1')
    expect(o.shopper).toBe('Test Shopper')
  })

  it('OC5 an order with a shortage reports how many packages are missing ("Short N")', () => {
    const o = orders.getState().orders.find((x) => x.id === 'CC-2')
    expect(orders.shortageOf(o)).toBe(2)
  })

  it('OC5a/OC5b an order with a shortage cannot be confirmed or moved', async () => {
    const result = await orders.confirmOrder('CC-2')
    expect(result.ok).toBe(false)
    expect(result.error).toMatch(/shortage/i)
    expect(db.rpcCalls).toHaveLength(0)
  })

  it('NO2 confirming an order with no shortage moves it to Confirmed', async () => {
    const result = await orders.confirmOrder('CC-1')
    expect(result.ok).toBe(true)
    expect(db.rpcCalls[0]).toMatchObject({ name: 'advance_order', args: { p_to: 'confirmed' } })
  })

  it('PO15a a card cannot be moved to an earlier column', async () => {
    const result = await orders.moveOrder('CC-3', 'new')
    expect(result.ok).toBe(false)
  })

  it('PO15b a card cannot be moved past the next column', async () => {
    const result = await orders.moveOrder('CC-1', 'packed')
    expect(result).toEqual({ ok: false, error: 'Orders can only move to the next column.' })
  })

  it('OC5c/OC5d lowering a short cut is allowed and emails the shopper', async () => {
    const before = orders.getState().emails.length
    const result = await orders.lowerQuantity('CC-2', 0, 3)
    expect(result.ok).toBe(true)
    expect(db.rpcCalls[0].name).toBe('lower_item_quantity')
    expect(orders.getState().emails.length).toBe(before + 1)
  })

  it('OC5c the new quantity must be a whole number below the current one', async () => {
    expect((await orders.lowerQuantity('CC-2', 0, 5)).ok).toBe(false)
    expect((await orders.lowerQuantity('CC-2', 0, 1.5)).ok).toBe(false)
  })

  it('NO3a rejecting with no reason shows an error and does not reject', async () => {
    const result = await orders.rejectOrder('CC-1', '   ')
    expect(result).toEqual({ ok: false, error: 'Enter a reason so the shopper knows why.' })
    expect(db.rpcCalls).toHaveLength(0)
  })

  it('NO4/NO4b rejecting with a reason removes the order and emails the reason', async () => {
    const result = await orders.rejectOrder('CC-1', 'Out of season')
    expect(result.ok).toBe(true)
    expect(db.rpcCalls[0].name).toBe('reject_order')
    const email = orders.getState().emails.at(-1)
    expect(email.to).toBe('test@example.com')
    expect(email.body).toMatch(/Out of season/)
  })

  it('CF1 a confirmed order with no weights has no final price yet ("Weigh & send final price")', () => {
    const o = orders.getState().orders.find((x) => x.id === 'CC-3')
    expect(orders.finalPriceOf(o)).toBeNull()
  })

  it('CF3/CF4 each weight must be a number greater than 0, or nothing is saved', async () => {
    const result = await orders.saveWeights('CC-3', [['1.2', '0']])
    expect(result.ok).toBe(false)
    expect(result.invalid).toEqual([[false, true]])
    expect(db.rpcCalls).toHaveLength(0)
    for (const bad of ['', 'abc', '-1', '0']) expect(orders.parseWeight(bad)).toBeNull()
    expect(orders.parseWeight('1.25')).toBe(1.25)
  })

  it('CF5/CF7 valid weights save and email the final price', async () => {
    const result = await orders.saveWeights('CC-3', [['1.2', '0.8']])
    expect(result.ok).toBe(true)
    expect(db.rpcCalls[0].name).toBe('save_order_weights')
    expect(orders.getState().emails.at(-1).subject).toMatch(/Final price/)
  })

  it('CF6 final price = sum over every package of price per lb × actual weight', () => {
    const order = { items: [{ qty: 2, pricePerLb: 10, weights: [1.2, 0.8] }, { qty: 1, pricePerLb: 20, weights: [1.5] }] }
    expect(orders.finalPriceOf(order)).toBeCloseTo(10 * 1.2 + 10 * 0.8 + 20 * 1.5)
  })

  it('New orders show the package count and estimate', () => {
    const o = orders.getState().orders.find((x) => x.id === 'CC-1')
    expect(orders.packageCount(o)).toBe(2)
    expect(orders.estimateOf(o)).toBe(26)
  })

  it('SP3/SP7 the stock panel shows available and reserved counts, or no data', async () => {
    db.cut_stock = [{ id: 2, name: 'Chuck eye steak', on_hand: 8, reserved: 4 }, { id: 9, name: 'Mystery', on_hand: null, reserved: 0 }]
    await orders.loadData()
    const [chuck, mystery] = orders.getState().cuts
    expect(chuck).toMatchObject({ available: 4, reserved: 4 })
    expect(mystery.available).toBeNull()
  })

  it('PO17 a failed load shows the error state', async () => {
    await orders.loadData({ simulateError: true })
    expect(orders.getState().status).toBe('error')
  })
})

// ===========================================================================
// Cart
// ===========================================================================
describe('Cart', () => {
  it('CI8a estimated price = price per pound × pounds per package × quantity', () => {
    expect(itemEstimate({ pricePerLb: 15, lbsPerPackage: 1.25, quantity: 2 })).toBe(37.5)
  })

  it('S5 estimated subtotal = sum of every item\'s estimate', () => {
    const items = [
      { pricePerLb: 15, lbsPerPackage: 1.25, quantity: 2 },
      { pricePerLb: 13, lbsPerPackage: 1, quantity: 2 },
    ]
    expect(items.reduce((sum, i) => sum + itemEstimate(i), 0)).toBe(63.5)
  })

  it('CI8 prices are shown as dollars and cents', () => {
    expect(formatMoney(37.5)).toBe('$37.50')
  })
})

// ===========================================================================
// Producer navigation and shopper ZIP
// ===========================================================================
describe('Navigation', () => {
  it('PN2–PN6 the sidebar links to Today, Orders, Inventory, Batches and Import', () => {
    expect(producerLinks).toEqual([
      ['/producer/today', 'Today'], ['/producer/orders', 'Orders'],
      ['/producer/inventory', 'Inventory'], ['/producer/batches', 'Batches'],
      ['/producer/import', 'Import'],
    ])
  })

  it('PN23/PN24/PN25 a badge shows only when its count is above 0', () => {
    expect(visibleCount(4)).toBe(4)
    expect(visibleCount(0)).toBeNull()
    expect(visibleCount(null)).toBeNull()
    expect(visibleCount(undefined)).toBeNull()
  })

  it('PN13 each producer page has the matching title', () => {
    expect(producerTitle('/producer/orders')).toBe('Orders')
    expect(producerTitle('/producer/profile')).toBe('Farm Profile')
  })

  it('SN3 the ZIP control accepts only 5-digit ZIPs', () => {
    expect(isValidZip('98926')).toBe(true)
    for (const bad of ['9892', '989266', 'abcde', '']) expect(isValidZip(bad)).toBe(false)
  })

  it('SN2 the chosen ZIP is remembered between visits', () => {
    const store = new Map()
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) }
    saveZip(storage, '98022')
    expect(readZip(storage)).toBe('98022')
    saveZip(storage, '')
    expect(readZip(storage)).toBe('')
  })
})

// ===========================================================================
// Farms (distance)
// ===========================================================================
describe('Farms distance', () => {
  const enumclaw = { lat: 47.2043, lng: -121.9915 }

  it('FM9 distance is the straight line between the ZIP center and the farm', () => {
    expect(distanceMiles(enumclaw, 47.2047793, -121.9916371)).toBeLessThan(1)   // Dolor Farm
    const ellensburg = distanceMiles(enumclaw, 46.9965, -120.5478)               // Hannah's Farm
    expect(ellensburg).toBeGreaterThan(60)
    expect(ellensburg).toBeLessThan(75)
  })

  it('FM8 farms without a ZIP or coordinates have no distance', () => {
    expect(distanceMiles(null, 47, -122)).toBeNull()
    expect(coordinates(null, null)).toBeNull()
  })

  it('FM34 ZIPs are normalized before lookup', () => {
    expect(normalizeZip(' 98022 ')).toBe('98022')
  })
})

// ===========================================================================
// Product page content
// ===========================================================================
describe('Product page content', () => {
  it('New cuts highlight their own part on "Where on the cow"', () => {
    expect(contentFor('Chuck eye steak', 'Chuck').cut).toBe('chuck')
  })

  it('The cow caption describes the cut\'s part', () => {
    expect(contentFor('Chuck eye steak', 'Chuck').cowCaption).toBe(CUTS.chuck.description)
  })

  it('Recipes fall back to the part\'s cooking methods', () => {
    expect(contentFor('Chuck eye steak', 'Chuck').categoryMethods).toEqual(CUTS.chuck.tags)
  })

  it('A Grill recipe exists for cuts tagged "Grill"', () => {
    expect(contentFor('Denver steak', 'Chuck').cook.Grill.steps.length).toBeGreaterThan(0)
  })

  it('Named products keep their own part (Short ribs → plate)', () => {
    expect(contentFor('Short Ribs', 'Rib').cut).toBe('plate')
  })
})