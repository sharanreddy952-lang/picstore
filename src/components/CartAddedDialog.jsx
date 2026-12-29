import React from 'react'
import { ArrowRight, Check, Gift, Images, ShoppingCart, X } from 'lucide-react'
import { Link } from 'react-router-dom'

export default function CartAddedDialog({ itemName, onClose }) {
  return (
    <div className="cart-dialog-backdrop" role="presentation">
      <section className="cart-added-dialog" role="dialog" aria-modal="true" aria-labelledby="cart-added-title">
        <button className="cart-dialog-close" onClick={onClose} aria-label="Close cart confirmation">
          <X size={18} />
        </button>
        <span className="cart-success-icon"><Check size={23} /></span>
        <span className="eyebrow">Added beautifully</span>
        <h2 id="cart-added-title">It’s in your cart.</h2>
        <p>{itemName} is saved with your order. What would you like to do next?</p>
        <Link className="cart-primary-link" to="/cart">
          <ShoppingCart size={16} /> View cart <ArrowRight size={15} />
        </Link>
        <div className="cart-continue-options">
          <Link to="/collections"><Gift size={17} /><span><strong>Shop more gifts</strong><small>Browse the Wraply edit</small></span></Link>
          <Link to="/frames/home-living"><Images size={17} /><span><strong>Shop more frames</strong><small>Create another memory</small></span></Link>
        </div>
      </section>
    </div>
  )
}
