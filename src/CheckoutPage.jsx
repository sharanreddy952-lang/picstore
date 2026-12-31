import React, { useState } from 'react'
import {
  ArrowLeft,
  CreditCard,
  MapPin,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { useCart } from './context/CartContext'
import OrderDesignPreview from './components/OrderDesignPreview'

const formatPrice = (price) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(price)

const ADDRESS_STORAGE_KEY = 'wraply-addresses'
const emptyAddress = {
  label: '',
  customLabel: '',
  name: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  state: '',
  postalCode: '',
  note: '',
}

const loadAddresses = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(ADDRESS_STORAGE_KEY))
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

export default function CheckoutPage() {
  const navigate = useNavigate()
  const { items, subtotal, removeItem, loading, busy, error: cartError } = useCart()
  const [paymentError, setPaymentError] = useState('')
  const [addresses, setAddresses] = useState(loadAddresses)
  const [selectedAddressId, setSelectedAddressId] = useState(
    () => loadAddresses()[0]?.id || '',
  )
  const [isAddingAddress, setIsAddingAddress] = useState(addresses.length === 0)
  const [addressDraft, setAddressDraft] = useState(emptyAddress)
  const [addressError, setAddressError] = useState('')

  const selectedAddress = addresses.find((address) => address.id === selectedAddressId)

  const updateAddressDraft = (field) => (event) => {
    setAddressDraft((current) => ({ ...current, [field]: event.target.value }))
    setAddressError('')
  }

  const saveAddress = () => {
    const address = Object.fromEntries(
      Object.entries(addressDraft).map(([key, value]) => [key, value.trim()]),
    )
    const requiredFields = ['label', 'name', 'phone', 'email', 'address', 'city', 'state', 'postalCode']

    if (requiredFields.some((field) => !address[field])) {
      setAddressError('Complete all required address fields before saving.')
      return
    }
    if (address.label === 'Other' && !address.customLabel) {
      setAddressError('Enter a name for the custom address label.')
      return
    }
    if (!/^[0-9+\-\s]{10,15}$/.test(address.phone)) {
      setAddressError('Enter a valid 10 to 15 digit mobile number.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address.email)) {
      setAddressError('Enter a valid email address.')
      return
    }
    if (!/^[0-9]{6}$/.test(address.postalCode)) {
      setAddressError('Enter a valid 6 digit PIN code.')
      return
    }

    const { customLabel, ...addressFields } = address
    const savedAddress = {
      ...addressFields,
      label: address.label === 'Other' ? customLabel : address.label,
      id: `address-${Date.now()}`,
    }
    const nextAddresses = [...addresses, savedAddress]
    try {
      localStorage.setItem(ADDRESS_STORAGE_KEY, JSON.stringify(nextAddresses))
    } catch {
      setAddressError('This address could not be saved in your browser. Please try again.')
      return
    }
    setAddresses(nextAddresses)
    setSelectedAddressId(savedAddress.id)
    setAddressDraft(emptyAddress)
    setIsAddingAddress(false)
    setAddressError('')
  }

  const placeOrder = (event) => {
    event.preventDefault()
    setPaymentError('')
    setAddressError('')
    if (busy || loading || cartError) {
      setPaymentError('Wait for your cart to be saved before continuing.')
      return
    }

    if (isAddingAddress || !selectedAddress) {
      setAddressError(
        isAddingAddress
          ? 'Save the new address before continuing.'
          : 'Select a delivery address before continuing.',
      )
      return
    }

    try {
      const customer = {
        name: selectedAddress.name,
        email: selectedAddress.email,
        phone: selectedAddress.phone,
        address: selectedAddress.address,
        city: selectedAddress.city,
        state: selectedAddress.state,
        postalCode: selectedAddress.postalCode,
        note: selectedAddress.note,
      }
      sessionStorage.setItem('wraply-checkout-customer', JSON.stringify(customer))
      navigate('/payment')
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : 'Delivery details could not be saved.')
    }
  }

  if (loading || cartError) {
    return <><CollectionHeader /><main className="checkout-main"><p>{loading ? 'Loading your cart...' : 'Cart unavailable. Please retry.'}</p></main></>
  }
  if (items.length === 0) {
    return (
      <div className="checkout-page">
        <CollectionHeader />
        <main className="checkout-main">
          <section className="checkout-success checkout-empty">
            <span><CreditCard size={32} /></span>
            <h1>Your checkout is empty.</h1>
            <p>Add a meaningful gift to your cart before continuing to checkout.</p>
            <Link className="button primary" to="/collections">Explore gifts</Link>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className="checkout-page">
      <CollectionHeader />
      <main className="checkout-main">
        <Link className="checkout-back" to="/cart"><ArrowLeft size={15} /> Back to cart</Link>
        <div className="checkout-heading">
          <span className="eyebrow">Secure checkout</span>
          <h1>Almost ready to make their day.</h1>
          <p>Confirm where your gift is going and how you would like to pay.</p>
        </div>

        <form className="checkout-layout" onSubmit={placeOrder}>
          <div className="checkout-sections">
            {items.some((item) => item.designPreview) && (
              <section className="checkout-card" aria-label="Selected design previews">
                <h2>Preview your order</h2>
                <p>Review your selected design with your photos before placing the order.</p>
                <div className="order-design-previews">
                  {items.filter((item) => item.designPreview).map((item) => (
                    <OrderDesignPreview key={item.cartId} item={item} />
                  ))}
                </div>
              </section>
            )}
            <section className="checkout-card">
              <div className="checkout-section-title">
                <span><MapPin size={18} /></span>
                <div>
                  <small>Step 1</small>
                  <h2>Contact & delivery</h2>
                </div>
                {!isAddingAddress && (
                  <button
                    className="add-address-button"
                    type="button"
                    onClick={() => {
                      setAddressDraft(emptyAddress)
                      setAddressError('')
                      setIsAddingAddress(true)
                    }}
                  >
                    <Plus size={14} /> Add new address
                  </button>
                )}
              </div>
              {addresses.length > 0 && (
                <div className="saved-address-grid" role="radiogroup" aria-label="Delivery address">
                  {addresses.map((address) => (
                    <label
                      className={selectedAddressId === address.id ? 'is-selected' : ''}
                      key={address.id}
                    >
                      <input
                        type="radio"
                        name="deliveryAddress"
                        value={address.id}
                        checked={selectedAddressId === address.id}
                        onChange={(event) => {
                          setSelectedAddressId(event.target.value)
                          setAddressError('')
                          setIsAddingAddress(false)
                        }}
                      />
                      <span>
                        <strong>{address.label}</strong>
                        <b>{address.name}</b>
                        <small>{address.address}, {address.city}, {address.state} - {address.postalCode}</small>
                        <small>{address.phone} · {address.email}</small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
              {isAddingAddress && (
                <div className="new-address-panel">
                  <div className="new-address-heading">
                    <div>
                      <strong>Add a new delivery address</strong>
                      <small>Save it for this and future orders.</small>
                    </div>
                    {addresses.length > 0 && (
                      <button type="button" onClick={() => {
                        setIsAddingAddress(false)
                        setAddressError('')
                      }}>
                        Cancel
                      </button>
                    )}
                  </div>
                  <div className="checkout-fields">
                    <label>
                      Address label
                      <select value={addressDraft.label} onChange={updateAddressDraft('label')}>
                        <option value="">Select a label</option>
                        <option value="Home">Home</option>
                        <option value="Office">Office</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>
                    {addressDraft.label === 'Other' && (
                      <label>
                        Custom address label
                        <input
                          value={addressDraft.customLabel}
                          onChange={updateAddressDraft('customLabel')}
                          placeholder="Parents, Friend, Studio"
                        />
                      </label>
                    )}
                    <label>
                      Full name
                      <input value={addressDraft.name} onChange={updateAddressDraft('name')} autoComplete="name" />
                    </label>
                    <label>
                      Mobile number
                      <input value={addressDraft.phone} onChange={updateAddressDraft('phone')} type="tel" autoComplete="tel" />
                    </label>
                    <label>
                      Email address
                      <input value={addressDraft.email} onChange={updateAddressDraft('email')} type="email" autoComplete="email" />
                    </label>
                    <label className="checkout-field-wide">
                      Address
                      <input value={addressDraft.address} onChange={updateAddressDraft('address')} autoComplete="street-address" />
                    </label>
                    <label>
                      City
                      <input value={addressDraft.city} onChange={updateAddressDraft('city')} autoComplete="address-level2" />
                    </label>
                    <label>
                      State
                      <input value={addressDraft.state} onChange={updateAddressDraft('state')} autoComplete="address-level1" />
                    </label>
                    <label>
                      PIN code
                      <input value={addressDraft.postalCode} onChange={updateAddressDraft('postalCode')} inputMode="numeric" autoComplete="postal-code" />
                    </label>
                    <label>
                      Delivery note <small>(optional)</small>
                      <input value={addressDraft.note} onChange={updateAddressDraft('note')} placeholder="Landmark or special instruction" />
                    </label>
                  </div>
                  <button className="save-address-button" type="button" onClick={saveAddress}>
                    Save and use this address
                  </button>
                </div>
              )}
              {addressError && <p className="address-error" role="alert">{addressError}</p>}
            </section>

          </div>

          <aside className="checkout-summary">
            <span className="eyebrow">Your order</span>
            <div className="checkout-summary-items">
              {items.map((item) => (
                <article key={item.cartId}>
                  <div>
                    {item.image && <img src={item.image} alt="" />}
                    <span>{item.quantity}</span>
                  </div>
                  <p><strong>{item.name}</strong><small>{item.details || item.type}</small></p>
                  <strong>{formatPrice(item.price * item.quantity)}</strong>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await removeItem(item.cartId)
                        setPaymentError('')
                      } catch (error) {
                        setPaymentError(error.message)
                      }
                    }}
                    disabled={busy}
                    aria-label={`Delete ${item.name} from checkout`}
                    title="Delete item"
                  >
                    <Trash2 size={14} />
                  </button>
                </article>
              ))}
            </div>
            <div className="checkout-price-row"><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
            <div className="checkout-price-row"><span>Shipping</span><strong>Complimentary</strong></div>
            <div className="checkout-price-row checkout-price-total"><span>Total</span><strong>{formatPrice(subtotal)}</strong></div>
            {paymentError && <p className="checkout-payment-error" role="alert">{paymentError}</p>}
            <button type="submit" disabled={busy}>Continue to payment methods</button>
            <p><ShieldCheck size={13} /> Your checkout details are encrypted and protected.</p>
          </aside>
        </form>
      </main>
    </div>
  )
}
