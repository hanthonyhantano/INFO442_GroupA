// Live numbers for the producer sidebar badges (PN23–PN26, T3).
//   tasks    – open tasks, computed exactly like the Today page (loadToday + splitTasks)
//   orders   – orders with status 'new'
//   lowStock – cuts with 1–3 packages available (on hand minus reserved)
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { FARM_ID } from '../lib/OrdersStore'
import { loadToday } from '../today/todayApi'
import { splitTasks } from '../today/today'

export const COUNTS_CHANGED = 'producer-counts-changed'

/** Call after anything that can change a badge (task done, order moved, stock edited). */
export function notifyCountsChanged() {
  window.dispatchEvent(new Event(COUNTS_CHANGED))
}

async function currentFarmId() {
  const { data } = await supabase.auth.getSession()
  return data.session?.user?.app_metadata?.farm_id ?? FARM_ID
}

// Same steps as TodayPage, so the badge always equals the number of open tasks shown there.
async function countTasks() {
  const { tasks } = await loadToday()
  const completed = tasks.filter((task) => task.isCompleted).map((task) => task.key)
  return splitTasks(tasks, completed).open.length
}

async function countNewOrders(farmId) {
  const { count, error } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('farm_id', farmId)
    .eq('status', 'new')
  if (error) throw error
  return count ?? 0
}

async function countLowStock(farmId) {
  const { data, error } = await supabase
    .from('cut_stock')
    .select('on_hand, reserved')
    .eq('farm_id', farmId)
  if (error) throw error
  return data.filter((row) => {
    if (row.on_hand == null) return false
    const available = row.on_hand - (row.reserved ?? 0)
    return available >= 1 && available <= 3
  }).length
}

export function useProducerCounts(enabled, pathname) {
  const [counts, setCounts] = useState({ tasks: null, orders: null, lowStock: null })

  useEffect(() => {
    if (!enabled) return
    let current = true
    let timer = null

    async function load() {
      const farmId = await currentFarmId().catch(() => FARM_ID)
      const [tasks, orders, lowStock] = await Promise.allSettled([
        countTasks(),
        countNewOrders(farmId),
        countLowStock(farmId),
      ])
      if (!current) return
      // A failed count keeps its last value instead of blanking every badge.
      setCounts((prev) => ({
        tasks: tasks.status === 'fulfilled' ? tasks.value : prev.tasks,
        orders: orders.status === 'fulfilled' ? orders.value : prev.orders,
        lowStock: lowStock.status === 'fulfilled' ? lowStock.value : prev.lowStock,
      }))
      for (const result of [tasks, orders, lowStock]) {
        if (result.status === 'rejected') console.error('Sidebar count failed:', result.reason)
      }
    }

    // One reload for a burst of changes.
    function refresh() {
      clearTimeout(timer)
      timer = setTimeout(load, 200)
    }

    load()
    const channel = supabase
      .channel('producer-sidebar-counts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'cuts' }, refresh)
      .subscribe()
    window.addEventListener(COUNTS_CHANGED, refresh)
    window.addEventListener('focus', refresh)
    return () => {
      current = false
      clearTimeout(timer)
      supabase.removeChannel(channel)
      window.removeEventListener(COUNTS_CHANGED, refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [enabled, pathname])

  return counts
}