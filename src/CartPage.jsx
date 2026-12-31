import React, { useState } from 'react'
import { ArrowRight, Gift, Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { useCart } from './context/CartContext'

const formatPrice = (price) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(price)

export default function CartPage() {
  const { items, subtotal, incrementItem, decrementItem, removeItem, loading, busy, error } = useCart()
  const [actionError, setActionError] = useState('')
  const changeCart = async (action) => {
    try {
      await action()
      setActionError('')
    } catch (err) {
      setActionError(err.message)
    }
  }

  return (
    <div className="cart-page">
      <CollectionHeader />
      <main className="cart-main">
        <div className="cart-heading">
          <span className="eyebrow">Your thoughtful selection</span>
          <h1>Your cart</h1>
          <p>{items.length ? `${items.length} meaningful ${items.length === 1 ? 'piece' : 'pieces'} waiting for you.` : 'A beautiful gift begins with one thoughtful choice.'}</p>
        </div>

        {actionError && <p role="alert">{actionError}</p>}
        {loading ? <p role="status">Loading your cart...</p> : error && !items.length ? (
          <p>Cart unavailable. Please retry before checking out.</p>
        ) : items.length === 0 ? (
          <section className="cart-empty">
            <span><ShoppingCart size={30} /></span>
            <h2>Your cart is ready for a story.</h2>
            <p>Explore a gift or create a frame with one of your favorite photographs.</p>
            <div>
              <Link className="button primary" to="/collections">Shop gifts <ArrowRight size={15} /></Link>
              <Link className="button secondary" to="/frames/home-living">Create a frame</Link>
            </div>
          </section>
        ) : (
          <div className="cart-layout">
            <section className="cart-items" aria-label="Cart items">
              {items.map((item) => (
                <article className="cart-item" key={item.cartId}>
                  {item.image ? <img src={item.image} alt={item.name} /> : <span aria-label="Preview available on the original device"><Gift size={28} /></span>}
                  <div className="cart-item-copy">
                    <span>{item.type}</span>
                    <h2>{item.name}</h2>
                    {item.details && <p>{item.details}</p>}
                    <strong>{formatPrice(item.price)}</strong>
                  </div>
                  <div className="cart-item-actions">
                    <button
                      type="button"
                      onClick={() => changeCart(() => removeItem(item.cartId))}
                      disabled={busy}
                      aria-label={`Delete ${item.name} from cart`}
                      title="Delete item"
                    >
                      <Trash2 size={15} />
                    </button>
                    <div>
                      <button
                        type="button"
                        onClick={() => changeCart(() => decrementItem(item.cartId))}
                        disabled={busy || item.quantity === 1}
                        aria-label={`Decrease ${item.name} quantity`}
                      >
                        <Minus size={13} />
                      </button>
                      <strong aria-live="polite">{item.quantity}</strong>
                      <button
                        type="button"
                        onClick={() => changeCart(() => incrementItem(item.cartId))}
                        disabled={busy || item.quantity >= 25}
                        aria-label={`Increase ${item.name} quantity`}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </section>
            <aside className="cart-summary">
              <span className="eyebrow">Order summary</span>
              <div><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
              <div><span>Shipping</span><strong>{subtotal >= 999 ? 'Complimentary' : 'Calculated next'}</strong></div>
              <div className="cart-total"><span>Total</span><strong>{formatPrice(subtotal)}</strong></div>
              {busy || error ? <p>Wait for your cart to be saved before checkout.</p> : (
                <Link className="cart-checkout-link" to="/checkout">
                  Continue to checkout <ArrowRight size={15} />
                </Link>
              )}
              <p>Taxes and final delivery options are confirmed at checkout.</p>
            </aside>
          </div>
        )}

        <section className="cart-more">
          <div>
            <Gift size={20} />
            <span><strong>Still looking?</strong><small>There may be another person or moment worth celebrating.</small></span>
          </div>
          <Link to="/collections">Shop more gifts</Link>
          <Link to="/frames/home-living">Shop more frames</Link>
        </section>
      </main>
    </div>
  )
}
