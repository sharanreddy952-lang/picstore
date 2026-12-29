import React, { createContext, useContext, useMemo, useRef, useState } from 'react'

const CartContext = createContext(null)
const STORAGE_KEY = 'wraply-cart'

export function CartProvider({ children }) {
  const [items, setItems] = useState(() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? JSON.parse(saved) : []
  })

  const itemsRef = useRef(items)

  const updateItems = (update) => {
    const next = update(itemsRef.current)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      throw new Error('Your cart and preview could not be saved in this browser. Free some browser storage and try again.')
    }
    itemsRef.current = next
    setItems(next)
  }

  const value = useMemo(() => ({
    items,
    itemCount: items.reduce((total, item) => total + item.quantity, 0),
    subtotal: items.reduce((total, item) => total + item.price * item.quantity, 0),
    addItem(item) {
      updateItems((current) => {
        const existing = current.find((entry) => entry.cartId === item.cartId)
        if (existing) {
          return current.map((entry) =>
            entry.cartId === item.cartId
              ? { ...entry, ...item, quantity: entry.quantity + item.quantity }
              : entry,
          )
        }
        return [...current, item]
      })
    },
    updateQuantity(cartId, quantity) {
      if (quantity < 1) return
      updateItems((current) =>
        current.map((item) => item.cartId === cartId ? { ...item, quantity } : item),
      )
    },
    incrementItem(cartId) {
      updateItems((current) =>
        current.map((item) =>
          item.cartId === cartId ? { ...item, quantity: item.quantity + 1 } : item,
        ),
      )
    },
    decrementItem(cartId) {
      updateItems((current) =>
        current.map((item) =>
          item.cartId === cartId && item.quantity > 1
            ? { ...item, quantity: item.quantity - 1 }
            : item,
        ),
      )
    },
    removeItem(cartId) {
      updateItems((current) => current.filter((item) => item.cartId !== cartId))
    },
    clearCart() {
      updateItems(() => [])
    },
  }), [items])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const cart = useContext(CartContext)
  if (!cart) throw new Error('useCart must be used inside CartProvider')
  return cart
}
