import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from './AuthContext'

const CartContext = createContext(null)
const LEGACY_KEY = 'wraply-cart'
const IMPORT_KEY = 'wraply-cart-import-id'
const previewKey = (id) => `wraply-cart-previews:${id}`

function previews(id) {
  const saved = localStorage.getItem(previewKey(id))
  const value = saved ? JSON.parse(saved) : {}
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('Cart previews could not be read from this browser.')
  return value
}

function savePreviews(id, value) {
  try {
    localStorage.setItem(previewKey(id), JSON.stringify(value))
  } catch {
    throw new Error('Cart previews could not be saved in this browser. Free some storage and try again.')
  }
}

function localPreview(item) {
  return {
    ...(item.image && !/^https?:\/\//i.test(item.image) ? { image: item.image } : {}),
    ...(item.designPreview ? { designPreview: item.designPreview } : {}),
  }
}

function serverItem(item) {
  return {
    cartId: item.cartId, id: item.id, name: item.name || '',
    image: /^https?:\/\//i.test(item.image || '') ? item.image : '',
    price: item.price || 0, quantity: item.quantity, type: item.type || '',
    details: item.details || '', uploads: item.uploads || [], design_id: item.design_id || null,
  }
}

async function request(path, method = 'GET', body, cartId, cartVersion) {
  const response = await fetch(`/api/cart${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cartId ? { 'X-Cart-ID': cartId } : {}),
      ...(cartVersion === undefined ? {} : { 'X-Cart-Version': String(cartVersion) }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(typeof result.detail === 'string' ? result.detail : 'Your cart could not be saved. Please try again.')
  return result
}

export function CartProvider({ children }) {
  const { user, loading: authLoading, error: authError } = useAuth()
  const [items, setItems] = useState([])
  const [version, setVersion] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const cartRef = useRef(null)
  const versionRef = useRef(null)
  const itemsRef = useRef([])
  const pending = useRef(0)
  const epoch = useRef(0)
  const queue = useRef(Promise.resolve())

  const enqueue = useCallback((action) => {
    const result = queue.current.then(action)
    queue.current = result.catch(() => {})
    return result
  }, [])

  const apply = useCallback((cart) => {
    const saved = previews(cart.id)
    const next = cart.items.map((item) => ({ ...item, ...saved[item.cartId] }))
    cartRef.current = cart.id
    versionRef.current = cart.version
    setVersion(cart.version)
    itemsRef.current = next
    setItems(next)
  }, [])

  useEffect(() => {
    if (authLoading) return undefined
    const current = ++epoch.current
    cartRef.current = null
    versionRef.current = null
    itemsRef.current = []
    setItems([])
    setLoading(true)
    setError('')
    if (authError) {
      setLoading(false)
      setError(authError)
      return undefined
    }
    enqueue(async () => {
      if (current !== epoch.current) return
      let cart = await request('/resolve', 'POST')
      if (current !== epoch.current) return
      if (cart.merged_from) {
        savePreviews(cart.id, { ...previews(cart.id), ...previews(cart.merged_from) })
        localStorage.removeItem(previewKey(cart.merged_from))
      }
      const legacy = localStorage.getItem(LEGACY_KEY)
      if (legacy) {
        const oldItems = JSON.parse(legacy)
        if (!Array.isArray(oldItems)) throw new Error('Your existing browser cart could not be read.')
        const saved = previews(cart.id)
        oldItems.forEach((item) => { saved[item.cartId] = localPreview(item) })
        savePreviews(cart.id, saved)
        let importId = localStorage.getItem(IMPORT_KEY)
        if (!importId) {
          importId = crypto.randomUUID()
          localStorage.setItem(IMPORT_KEY, importId)
        }
        cart = await request('/import', 'POST', { import_id: importId, items: oldItems.map(serverItem) }, cart.id)
        if (current !== epoch.current) return
        localStorage.removeItem(LEGACY_KEY)
        localStorage.removeItem(IMPORT_KEY)
      }
      if (current === epoch.current) apply(cart)
    }).catch((err) => {
      if (current === epoch.current) setError(err.message || 'Your cart could not be loaded.')
    }).finally(() => {
      if (current === epoch.current) setLoading(false)
    })
    return () => { epoch.current += 1 }
  }, [authLoading, authError, user?.id, retry, enqueue, apply])

  const perform = useCallback((action) => {
    const current = epoch.current
    pending.current += 1
    setBusy(true)
    const result = enqueue(async () => {
      if (current !== epoch.current || !cartRef.current) throw new Error('Your cart is not ready. Please retry.')
      const cart = await action(cartRef.current)
      if (current !== epoch.current) throw new Error('Your account changed. Please check your cart and retry.')
      apply(cart)
      setError('')
    })
    return result.catch((err) => {
      setError(err.message || 'Your cart could not be updated.')
      throw err
    }).finally(() => {
      pending.current -= 1
      setBusy(pending.current > 0)
    })
  }, [enqueue, apply])

  const value = useMemo(() => ({
    items, loading, busy, error, version,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    subtotal: items.reduce((total, item) => total + item.price * item.quantity, 0),
    addItem(item) {
      return perform(async (id) => {
        const saved = previews(id)
        saved[item.cartId] = localPreview(item)
        savePreviews(id, saved)
        return request('/items', 'POST', serverItem(item), id)
      })
    },
    updateQuantity(cartId, quantity) {
      return perform((id) => request(`/items/${encodeURIComponent(cartId)}`, 'PUT', { quantity }, id, versionRef.current))
    },
    incrementItem(cartId) {
      return perform((id) => {
        const item = itemsRef.current.find((entry) => entry.cartId === cartId)
        if (!item) throw new Error('Cart item not found. Refresh and try again.')
        return request(`/items/${encodeURIComponent(cartId)}`, 'PUT', { quantity: item.quantity + 1 }, id, versionRef.current)
      })
    },
    decrementItem(cartId) {
      return perform((id) => {
        const item = itemsRef.current.find((entry) => entry.cartId === cartId)
        if (!item) throw new Error('Cart item not found. Refresh and try again.')
        return request(`/items/${encodeURIComponent(cartId)}`, 'PUT', { quantity: item.quantity - 1 }, id, versionRef.current)
      })
    },
    removeItem(cartId) {
      return perform(async (id) => {
        const cart = await request(`/items/${encodeURIComponent(cartId)}`, 'DELETE', undefined, id, versionRef.current)
        const saved = previews(id)
        delete saved[cartId]
        savePreviews(id, saved)
        return cart
      })
    },
    clearCart(expectedVersion = version) {
      return perform(async (id) => {
        await request('', 'DELETE', undefined, id, expectedVersion)
        localStorage.removeItem(previewKey(id))
        return request('/resolve', 'POST')
      })
    },
    refreshCart() { setRetry((current) => current + 1) },
  }), [items, loading, busy, error, version, perform])

  return (
    <CartContext.Provider value={value}>
      {error && <div className="cart-sync-error" role="alert">{error} <button type="button" onClick={value.refreshCart}>Retry cart</button></div>}
      {children}
    </CartContext.Provider>
  )
}

export function useCart() {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart must be used inside CartProvider')
  return cart
}
