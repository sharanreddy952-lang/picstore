import React, { useState } from 'react'
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  CreditCard,
  LockKeyhole,
  ShieldCheck,
  Smartphone,
  Truck,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { useCart } from './context/CartContext'
import { openRazorpayCheckout, placeCodOrder } from './services/payments'
import { rememberOrder } from './services/orders'

const formatPrice = (price) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(price)

const methods = [
  {
    id: 'card',
    title: 'Credit or Debit Card',
    description: 'Visa, Mastercard, RuPay and supported cards',
    action: 'Add card securely',
    icon: CreditCard,
  },
  {
    id: 'upi',
    title: 'UPI',
    description: 'Pay with any supported UPI app or UPI ID',
    action: 'Continue with UPI',
    icon: Smartphone,
  },
  {
    id: 'netbanking',
    title: 'Netbanking',
    description: 'Choose your bank in the secure Razorpay window',
    action: 'Choose bank securely',
    icon: Building2,
  },
  {
    id: 'cod',
    title: 'Cash on Delivery',
    description: 'Pay in cash when your gift is delivered',
    action: 'Place cash on delivery order',
    icon: Truck,
  },
]

const upiApps = [
  { id: 'phonepe', name: 'PhonePe', logo: '/payment-logos/phonepe.svg' },
  { id: 'cred', name: 'CRED', logo: '/payment-logos/cred.png' },
  { id: 'paytm', name: 'Paytm', logo: '/payment-logos/paytm.svg' },
  { id: 'mobikwik', name: 'MobiKwik', logo: '/payment-logos/mobikwik.svg' },
  { id: 'gpay', name: 'GPay', logo: '/payment-logos/gpay.svg' },
]

const banks = [
  { code: 'SBIN', name: 'State Bank of India', shortName: 'SBI', popular: true, logo: '/bank-logos/sbi.svg' },
  { code: 'HDFC', name: 'HDFC Bank', shortName: 'HDFC', popular: true, logo: '/bank-logos/hdfc.svg' },
  { code: 'ICIC', name: 'ICICI Bank', shortName: 'ICICI', popular: true, logo: '/bank-logos/icici.svg' },
  { code: 'KKBK', name: 'Kotak Mahindra Bank', shortName: 'Kotak', popular: true, logo: '/bank-logos/kotak.svg' },
  { code: 'PUNB_R', name: 'Punjab National Bank', shortName: 'PNB' },
  { code: 'BARB_R', name: 'Bank of Baroda', shortName: 'BOB' },
  { code: 'IDFB', name: 'IDFC FIRST Bank', shortName: 'IDFC' },
  { code: 'INDB', name: 'IndusInd Bank', shortName: 'IndusInd' },
  { code: 'YESB', name: 'Yes Bank', shortName: 'YES' },
  { code: 'SCBL', name: 'Standard Chartered Bank', shortName: 'SC' },
  { code: 'SIBL', name: 'South Indian Bank', shortName: 'SIB' },
  { code: 'AUBL', name: 'AU Small Finance Bank', shortName: 'AU' },
]

const getSavedCustomer = () => {
  try {
    return JSON.parse(sessionStorage.getItem('wraply-checkout-customer'))
  } catch {
    return null
  }
}

export default function PaymentPage() {
  const { items, subtotal, clearCart, loading, busy, error: cartError, version } = useCart()
  const [customer] = useState(getSavedCustomer)
  const [selectedMethod, setSelectedMethod] = useState('card')
  const [selectedUpiApp, setSelectedUpiApp] = useState('')
  const [selectedBank, setSelectedBank] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)
  const [error, setError] = useState('')
  const [receipt, setReceipt] = useState('')
  const [cartWarning, setCartWarning] = useState('')

  const selected = methods.find((method) => method.id === selectedMethod)
  const paymentAction = selectedMethod === 'upi'
    ? selectedUpiApp
      ? `Continue with ${upiApps.find((app) => app.id === selectedUpiApp)?.name}`
      : 'Select a UPI app'
    : selectedMethod === 'netbanking'
      ? selectedBank
        ? `Continue with ${banks.find((bank) => bank.code === selectedBank)?.name}`
        : 'Select a bank'
    : selected.action

  const pay = async () => {
    setError('')
    if (loading || busy || cartError) {
      setError('Wait for your cart to be saved before paying.')
      return
    }
    if (selectedMethod === 'upi' && !selectedUpiApp) {
      setError('Select a UPI app before continuing.')
      return
    }
    if (selectedMethod === 'netbanking' && !selectedBank) {
      setError('Select a bank before continuing.')
      return
    }
    setIsProcessing(true)
    try {
      if (selectedMethod === 'cod') {
        const codOrder = await placeCodOrder({ items, customer })
        rememberOrder(codOrder.receipt, customer.phone)
        setReceipt(codOrder.receipt)
        try {
          await clearCart(version)
        } catch {
          setCartWarning('Your order is confirmed, but the cart could not be cleared. Refresh your cart before placing another order.')
        }
        sessionStorage.removeItem('wraply-checkout-customer')
        window.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }

      const result = await openRazorpayCheckout({
        items,
        customer,
        paymentMethod: selectedMethod,
        bankCode: selectedBank,
      })
      rememberOrder(result.receipt, customer.phone)
      setReceipt(result.receipt)
      try {
        await clearCart(version)
      } catch {
        setCartWarning('Your payment is confirmed, but the cart could not be cleared. Refresh your cart before placing another order.')
      }
      sessionStorage.removeItem('wraply-checkout-customer')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : 'Payment could not be completed.')
    } finally {
      setIsProcessing(false)
    }
  }

  if (receipt) {
    return (
      <div className="payment-page">
        <CollectionHeader />
        <main className="payment-main">
          <section className="checkout-success">
            <span><CheckCircle2 size={34} /></span>
            <p className="eyebrow">{selectedMethod === 'cod' ? 'Order confirmed' : 'Payment successful'}</p>
            <h1>Your gift is in thoughtful hands.</h1>
            <p>
              {selectedMethod === 'cod'
                ? 'Your cash on delivery order is confirmed. We will send delivery updates shortly.'
                : 'Payment was verified securely. We will send order and delivery updates shortly.'}
            </p>
            <div>Order number <strong>{receipt}</strong></div>
            {cartWarning && <p role="alert">{cartWarning}</p>}
            <Link className="button primary" to="/collections">Continue shopping</Link>
          </section>
        </main>
      </div>
    )
  }

  if (loading || cartError) {
    return <><CollectionHeader /><main className="payment-main"><p>{loading ? 'Loading your cart...' : 'Cart unavailable. Please retry.'}</p></main></>
  }
  if (!items.length || !customer) {
    return (
      <div className="payment-page">
        <CollectionHeader />
        <main className="payment-main">
          <section className="checkout-success checkout-empty">
            <span><CreditCard size={32} /></span>
            <h1>Complete delivery details first.</h1>
            <p>Your cart and delivery details are required before selecting a payment method.</p>
            <Link className="button primary" to={items.length ? '/checkout' : '/cart'}>
              {items.length ? 'Return to checkout' : 'Return to cart'}
            </Link>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className="payment-page">
      <CollectionHeader />
      <main className="payment-main">
        <Link className="checkout-back" to="/checkout">
          <ArrowLeft size={15} /> Back to delivery details
        </Link>
        <div className="payment-heading">
          <span className="eyebrow">Secure payment</span>
          <h1>Select a payment method</h1>
          <p>Choose how you would like to pay. Card details are handled securely by Razorpay.</p>
        </div>

        <div className="payment-layout">
          <section className="payment-method-card">
            <div className="payment-card-heading">
              <span><LockKeyhole size={18} /></span>
              <div>
                <h2>Payment options</h2>
                <p>Secure, encrypted and verified before your order is confirmed.</p>
              </div>
            </div>
            <div className="payment-method-list" role="radiogroup" aria-label="Payment method">
              {methods.map((method) => {
                const Icon = method.icon
                return (
                  <React.Fragment key={method.id}>
                    <label className={selectedMethod === method.id ? 'is-selected' : ''}>
                      <input
                        type="radio"
                        name="paymentMethod"
                        value={method.id}
                        checked={selectedMethod === method.id}
                        onChange={(event) => {
                          setSelectedMethod(event.target.value)
                          setError('')
                        }}
                      />
                      <span className="payment-method-icon"><Icon size={20} /></span>
                      <span>
                        <strong>{method.title}</strong>
                        <small>{method.description}</small>
                      </span>
                      <i />
                    </label>
                    {method.id === 'card' && selectedMethod === 'card' && (
                      <div className="secure-card-panel">
                        <div className="secure-card-panel-heading">
                          <div>
                            <strong>Add a credit or debit card</strong>
                            <small>Your card details are entered securely through Razorpay.</small>
                          </div>
                          <span><LockKeyhole size={14} /> Secure</span>
                        </div>
                        <div className="accepted-card-brands" aria-label="Accepted card types">
                          <span>VISA</span>
                          <span>Mastercard</span>
                          <span>RuPay</span>
                        </div>
                        <div className="card-field-preview" aria-hidden="true">
                          <label>
                            Card number
                            <span>1234 5678 9012 3456</span>
                          </label>
                          <label>
                            Name on card
                            <span>Full name</span>
                          </label>
                          <label>
                            Expiry date
                            <span>MM / YY</span>
                          </label>
                          <label>
                            Security code
                            <span>CVV</span>
                          </label>
                        </div>
                        <button type="button" onClick={pay} disabled={isProcessing}>
                          <CreditCard size={15} />
                          {isProcessing ? 'Opening secure card form...' : 'Enter card details securely'}
                        </button>
                        <p>
                          <ShieldCheck size={13} />
                          Wraply never receives or stores your card number or CVV.
                        </p>
                      </div>
                    )}
                    {method.id === 'upi' && selectedMethod === 'upi' && (
                      <div className="upi-app-picker">
                        <p>Select your preferred UPI app</p>
                        <div role="radiogroup" aria-label="UPI app">
                          {upiApps.map((app) => (
                            <label className={selectedUpiApp === app.id ? 'is-selected' : ''} key={app.id}>
                              <input
                                type="radio"
                                name="upiApp"
                                value={app.id}
                                checked={selectedUpiApp === app.id}
                                onChange={(event) => {
                                  setSelectedUpiApp(event.target.value)
                                  setError('')
                                }}
                              />
                              <span className="upi-logo"><img src={app.logo} alt="" /></span>
                              <strong>{app.name}</strong>
                              <i />
                            </label>
                          ))}
                        </div>
                        <small>Razorpay will show the supported handoff or QR option for your device.</small>
                      </div>
                    )}
                    {method.id === 'netbanking' && selectedMethod === 'netbanking' && (
                      <div className="bank-picker">
                        <div className="bank-picker-heading">
                          <strong>Select your bank</strong>
                          <small>You will continue securely on your bank’s payment page.</small>
                        </div>
                        <div className="popular-banks" role="radiogroup" aria-label="Popular banks">
                          {banks.filter((bank) => bank.popular).map((bank) => (
                            <label className={selectedBank === bank.code ? 'is-selected' : ''} key={bank.code}>
                              <input
                                type="radio"
                                name="bank"
                                value={bank.code}
                                checked={selectedBank === bank.code}
                                onChange={(event) => {
                                  setSelectedBank(event.target.value)
                                  setError('')
                                }}
                              />
                              <span className="bank-logo"><img src={bank.logo} alt="" /></span>
                              <strong>{bank.shortName}</strong>
                              <i />
                            </label>
                          ))}
                        </div>
                        <label className="other-bank-select">
                          Other banks
                          <select
                            value={banks.some((bank) => bank.popular && bank.code === selectedBank) ? '' : selectedBank}
                            onChange={(event) => {
                              setSelectedBank(event.target.value)
                              setError('')
                            }}
                          >
                            <option value="">Choose a bank</option>
                            {banks.filter((bank) => !bank.popular).map((bank) => (
                              <option value={bank.code} key={bank.code}>{bank.name}</option>
                            ))}
                          </select>
                        </label>
                        {selectedBank && (
                          <p><CheckCircle2 size={13} /> {banks.find((bank) => bank.code === selectedBank)?.name} selected</p>
                        )}
                      </div>
                    )}
                  </React.Fragment>
                )
              })}
            </div>
            <div className="payment-security-note">
              <ShieldCheck size={18} />
              <p><strong>Your payment information stays private.</strong> Wraply never receives or stores your complete card number, CVV or UPI PIN.</p>
            </div>
          </section>

          <aside className="payment-order-card">
            <span className="eyebrow">Order total</span>
            <div className="payment-order-items">
              {items.map((item) => (
                <div key={item.cartId}>
                  <img src={item.image} alt="" />
                  <p><strong>{item.name}</strong><small>Qty {item.quantity}</small></p>
                  <strong>{formatPrice(item.price * item.quantity)}</strong>
                </div>
              ))}
            </div>
            <div className="checkout-price-row"><span>Subtotal</span><strong>{formatPrice(subtotal)}</strong></div>
            <div className="checkout-price-row"><span>Shipping</span><strong>Complimentary</strong></div>
            <div className="checkout-price-row checkout-price-total"><span>Amount payable</span><strong>{formatPrice(subtotal)}</strong></div>
            {error && <p className="checkout-payment-error" role="alert">{error}</p>}
            <button type="button" onClick={pay} disabled={isProcessing}>
              {isProcessing ? 'Opening Razorpay...' : `${paymentAction} · ${formatPrice(subtotal)}`}
            </button>
            <p><LockKeyhole size={12} /> Secured by Razorpay</p>
          </aside>
        </div>
      </main>
    </div>
  )
}
