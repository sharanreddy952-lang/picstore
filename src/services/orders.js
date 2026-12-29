const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
const STORAGE_KEY = 'wraply-my-orders'

// There are no customer accounts, so this browser remembers { id, phone } for orders placed here.
// Every lookup still re-checks the order number AND phone on the server.
export const getRememberedOrders = () => {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY))
    return Array.isArray(stored) ? stored.filter((entry) => entry?.id && entry?.phone) : []
  } catch {
    return []
  }
}

export const rememberOrder = (id, phone) => {
  if (!id || !phone) return
  try {
    const others = getRememberedOrders().filter((entry) => entry.id !== id)
    localStorage.setItem(STORAGE_KEY, JSON.stringify([{ id, phone }, ...others].slice(0, 20)))
  } catch {
    /* storage unavailable: the customer can still look the order up by number */
  }
}

export const forgetOrder = (id) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(getRememberedOrders().filter((entry) => entry.id !== id)))
  } catch {
    /* nothing to forget */
  }
}

async function post(path, payload) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const fallback = Array.isArray(body?.detail) ? 'Please check the details you entered.' : 'Something went wrong. Please try again.'
    const error = new Error(typeof body?.detail === 'string' ? body.detail : fallback)
    error.status = response.status
    throw error
  }
  return body
}

export const lookupOrder = (id, phone) => post('/api/orders/lookup', { order_id: id, phone })

export const requestOrderCancellation = (id, phone, reason) =>
  post('/api/orders/cancel-request', { order_id: id, phone, reason })
