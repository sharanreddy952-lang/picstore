import React, { useEffect, useMemo, useState } from 'react'
import {
  Box,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock3,
  AlertTriangle,
  Gift,
  MapPin,
  PackageCheck,
  Search,
  Truck,
  X,
  XCircle,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { forgetOrder, getRememberedOrders, lookupOrder, rememberOrder, requestOrderCancellation } from './services/orders'

const statusFilters = ['All orders', 'Processing', 'Shipped', 'Delivered', 'Cancelled']

const cancellationReasons = [
  'Ordered by mistake',
  'Need to change the delivery address',
  'Need to change the personalization',
  'Found another gift',
  'Delivery date is too late',
  'Other',
]

const formatPrice = (price) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(price)

const statusIcon = {
  Processing: Clock3,
  Shipped: Truck,
  Delivered: CheckCircle2,
  Cancelled: Box,
}

export default function OrderTrackingPage() {
  const [customerOrders, setCustomerOrders] = useState([])
  const [phones, setPhones] = useState({})
  const [loading, setLoading] = useState(true)
  const [activeFilter, setActiveFilter] = useState('All orders')
  const [query, setQuery] = useState('')
  const [expandedOrderId, setExpandedOrderId] = useState('')
  const [cancelOrderId, setCancelOrderId] = useState('')
  const [cancelReason, setCancelReason] = useState('')
  const [cancelError, setCancelError] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [notice, setNotice] = useState('')
  const [findId, setFindId] = useState('')
  const [findPhone, setFindPhone] = useState('')
  const [findError, setFindError] = useState('')
  const [finding, setFinding] = useState(false)

  // Orders placed in this browser are remembered as { id, phone }; each is re-verified by the server on load.
  useEffect(() => {
    let active = true
    const entries = getRememberedOrders()
    Promise.allSettled(entries.map((entry) => lookupOrder(entry.id, entry.phone))).then((results) => {
      if (!active) return
      const loaded = []
      results.forEach((result, index) => {
        if (result.status === 'fulfilled') loaded.push(result.value)
        else if (result.reason?.status === 404) forgetOrder(entries[index].id)
      })
      setCustomerOrders(loaded)
      setPhones(Object.fromEntries(entries.map((entry) => [entry.id, entry.phone])))
      setExpandedOrderId(loaded[0]?.id || '')
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [])

  const findOrder = async (event) => {
    event.preventDefault()
    setFindError('')
    setFinding(true)
    try {
      const phone = findPhone.trim()
      const order = await lookupOrder(findId.trim(), phone)
      rememberOrder(order.id, phone)
      setPhones((current) => ({ ...current, [order.id]: phone }))
      setCustomerOrders((current) => [order, ...current.filter((item) => item.id !== order.id)])
      setExpandedOrderId(order.id)
      setActiveFilter('All orders')
      setFindId('')
      setFindPhone('')
    } catch (lookupError) {
      setFindError(lookupError instanceof Error ? lookupError.message : 'We could not find that order.')
    } finally {
      setFinding(false)
    }
  }

  const visibleOrders = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return customerOrders.filter((order) => {
      const matchesStatus = activeFilter === 'All orders' || order.status === activeFilter
      const matchesQuery = !normalizedQuery || [
        order.id,
        ...order.items,
        order.trackingId,
      ].some((value) => value.toLowerCase().includes(normalizedQuery))
      return matchesStatus && matchesQuery
    })
  }, [activeFilter, customerOrders, query])

  const orderToCancel = customerOrders.find((order) => order.id === cancelOrderId)

  const closeCancellation = () => {
    setCancelOrderId('')
    setCancelReason('')
    setCancelError('')
  }

  // Customers cannot cancel directly: this sends a request that our team reviews.
  const confirmCancellation = async () => {
    if (!cancelReason) {
      setCancelError('Select a reason before sending your request.')
      return
    }
    setCancelling(true)
    try {
      await requestOrderCancellation(cancelOrderId, phones[cancelOrderId], cancelReason)
      setCustomerOrders((current) => current.map((order) => (
        order.id === cancelOrderId ? { ...order, cancellationRequested: true, canRequestCancellation: false } : order
      )))
      setNotice(`Cancellation requested for ${cancelOrderId}. Our team will confirm by phone or email.`)
      closeCancellation()
    } catch (requestError) {
      setCancelError(requestError instanceof Error ? requestError.message : 'The request could not be sent. Please try again.')
    } finally {
      setCancelling(false)
    }
  }

  return (
    <div className="orders-page">
      <CollectionHeader />
      <main className="orders-main">
        <section className="orders-hero">
          <div>
            <span className="eyebrow">My orders</span>
            <h1>Every gift, on its way.</h1>
            <p>Follow preparation and delivery progress, or revisit gifts that have already arrived.</p>
          </div>
          <div className="orders-summary">
            <PackageCheck size={25} />
            <div>
              <strong>{customerOrders.filter((order) => order.status !== 'Delivered' && order.status !== 'Cancelled').length}</strong>
              <span>Active orders</span>
            </div>
          </div>
        </section>

        {notice && <p className="orders-notice" role="status">{notice}</p>}

        <form className="orders-find" onSubmit={findOrder}>
          <div>
            <strong>Find an order</strong>
            <small>Use the order number from your confirmation and the phone number used at checkout.</small>
          </div>
          <input
            value={findId}
            onChange={(event) => setFindId(event.target.value)}
            placeholder="Order number, e.g. WRP-261029-AB12"
            aria-label="Order number"
            required
          />
          <input
            value={findPhone}
            onChange={(event) => setFindPhone(event.target.value)}
            placeholder="Phone number"
            inputMode="tel"
            aria-label="Phone number used at checkout"
            required
          />
          <button type="submit" disabled={finding}>{finding ? 'Searching…' : 'Find order'}</button>
          {findError && <p className="orders-find-error" role="alert">{findError}</p>}
        </form>

        <section className="orders-toolbar" aria-label="Order navigation">
          <div className="orders-status-tabs" role="tablist" aria-label="Filter by status">
            {statusFilters.map((status) => {
              const count = status === 'All orders'
                ? customerOrders.length
                : customerOrders.filter((order) => order.status === status).length
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === status}
                  className={activeFilter === status ? 'is-active' : ''}
                  key={status}
                  onClick={() => setActiveFilter(status)}
                >
                  {status}<span>{count}</span>
                </button>
              )
            })}
          </div>
          <label className="orders-search">
            <Search size={17} />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search order or product"
              aria-label="Search orders"
            />
          </label>
        </section>

        <div className="orders-list">
          {visibleOrders.map((order) => {
            const StatusIcon = statusIcon[order.status]
            const isExpanded = expandedOrderId === order.id
            return (
              <article className={`order-card order-${order.status.toLowerCase()}`} key={order.id}>
                <header className="order-card-header">
                  <div>
                    <span>Order placed</span>
                    <strong>{order.date}</strong>
                  </div>
                  <div>
                    <span>Order number</span>
                    <strong>{order.id}</strong>
                  </div>
                  <div>
                    <span>Total</span>
                    <strong>{formatPrice(order.total)}</strong>
                  </div>
                  <Link to="/collections">Buy again</Link>
                </header>

                <div className="order-card-body">
                  <div className="order-product-mark"><Gift size={31} /></div>
                  <div className="order-product-copy">
                    <div className={`order-status-pill status-${order.status.toLowerCase()}`}>
                      <StatusIcon size={15} /> {order.status}
                    </div>
                    <h2>{order.items[0]}</h2>
                    {order.items.length > 1 && <p>+ {order.items.length - 1} more item</p>}
                    <strong>{order.statusNote}</strong>
                    <small>{order.arrival}</small>
                  </div>
                  <div className="order-card-actions">
                    <button
                      type="button"
                      className="order-track-button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedOrderId(isExpanded ? '' : order.id)}
                    >
                      {isExpanded ? 'Hide tracking' : 'Track order'}
                      {isExpanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
                    </button>
                    {order.canRequestCancellation && (
                      <button
                        type="button"
                        className="order-cancel-button"
                        onClick={() => {
                          setCancelOrderId(order.id)
                          setCancelReason('')
                          setCancelError('')
                        }}
                      >
                        <XCircle size={16} /> Request cancellation
                      </button>
                    )}
                    {order.cancellationRequested && <small className="order-cancel-note">Cancellation requested</small>}
                  </div>
                </div>

                {isExpanded && (
                  <div className="order-tracking-panel">
                    <div className="order-tracking-heading">
                      <div>
                        <span>Shipment progress</span>
                        <h3>{order.arrival}</h3>
                      </div>
                      <div>
                        <small>{order.carrier}</small>
                        <strong>{order.trackingId}</strong>
                      </div>
                    </div>

                    {order.status === 'Cancelled' ? (
                      <div className="order-cancelled-journey">
                        <div className="order-cancelled-step is-confirmed">
                          <span><CheckCircle2 size={21} /></span>
                          <div>
                            <small>Order received</small>
                            <strong>{order.steps[0].title}</strong>
                            <p>{order.steps[0].detail}</p>
                            <time>{order.steps[0].time}</time>
                          </div>
                        </div>
                        <div className="order-cancelled-connector" aria-hidden="true">
                          <span />
                        </div>
                        <div className="order-cancelled-step is-cancelled">
                          <span><XCircle size={21} /></span>
                          <div>
                            <small>Final status</small>
                            <strong>{order.steps[1].title}</strong>
                            <p>{order.steps[1].detail}</p>
                            <time>{order.steps[1].time}</time>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <ol className="order-timeline">
                        {order.steps.map((step, index) => (
                          <li
                            className={index < order.activeStep ? 'is-complete' : index === order.activeStep ? 'is-current' : ''}
                            key={step.title}
                          >
                            <span>{index <= order.activeStep ? <Check size={14} /> : index + 1}</span>
                            <div>
                              <strong>{step.title}</strong>
                              <small>{step.detail}</small>
                              <time>{step.time}</time>
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}

                    <div className="order-destination">
                      <MapPin size={20} />
                      <div>
                        <span>Delivery address</span>
                        <strong>{order.destination}</strong>
                      </div>
                      <a href="mailto:hello@wraply.com">Need help?</a>
                    </div>
                  </div>
                )}
              </article>
            )
          })}

          {loading && <p className="orders-loading" role="status">Loading your orders…</p>}

          {!loading && customerOrders.length === 0 && (
            <section className="orders-empty">
              <Box size={34} />
              <h2>No orders on this device yet</h2>
              <p>Orders you place here appear automatically. For an earlier order, use “Find an order” above.</p>
              <Link to="/collections" className="orders-empty-link">Browse gifts</Link>
            </section>
          )}

          {customerOrders.length > 0 && visibleOrders.length === 0 && (
            <section className="orders-empty">
              <Box size={34} />
              <h2>No matching orders</h2>
              <p>Try another status or search using an order number or product name.</p>
              <button type="button" onClick={() => {
                setActiveFilter('All orders')
                setQuery('')
              }}>
                View all orders
              </button>
            </section>
          )}
        </div>
      </main>

      {orderToCancel && (
        <div className="order-cancel-overlay" role="presentation">
          <section
            className="order-cancel-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-order-title"
          >
            <button type="button" className="order-cancel-close" onClick={closeCancellation} aria-label="Close">
              <X size={20} />
            </button>
            <div className="order-cancel-icon"><AlertTriangle size={27} /></div>
            <span className="eyebrow">Order {orderToCancel.id}</span>
            <h2 id="cancel-order-title">Request cancellation?</h2>
            <p>Our team will review your request and confirm by phone or email. Orders already being prepared may not be cancellable. If you have paid, we will tell you about any refund when we confirm.</p>
            <label>
              <span>Reason for cancellation</span>
              <select
                value={cancelReason}
                onChange={(event) => {
                  setCancelReason(event.target.value)
                  setCancelError('')
                }}
              >
                <option value="">Select a reason</option>
                {cancellationReasons.map((reason) => (
                  <option value={reason} key={reason}>{reason}</option>
                ))}
              </select>
            </label>
            {cancelError && <p className="order-cancel-error" role="alert">{cancelError}</p>}
            <div className="order-cancel-dialog-actions">
              <button type="button" onClick={closeCancellation}>Keep order</button>
              <button type="button" onClick={confirmCancellation} disabled={cancelling}>{cancelling ? 'Sending…' : 'Send request'}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
