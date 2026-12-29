const CHECKOUT_SCRIPT_URL = 'https://checkout.razorpay.com/v1/checkout.js'
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

const loadRazorpayCheckout = () =>
  new Promise((resolve, reject) => {
    if (window.Razorpay) {
      resolve()
      return
    }

    const existing = document.querySelector(`script[src="${CHECKOUT_SCRIPT_URL}"]`)
    if (existing) {
      existing.addEventListener('load', resolve, { once: true })
      existing.addEventListener('error', () => reject(new Error('Razorpay Checkout could not be loaded.')), { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = CHECKOUT_SCRIPT_URL
    script.async = true
    script.addEventListener('load', resolve, { once: true })
    script.addEventListener('error', () => reject(new Error('Razorpay Checkout could not be loaded.')), { once: true })
    document.head.appendChild(script)
  })

const requestJson = async (path, options) => {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  })
  const body = await response.json().catch(() => null)

  if (!response.ok) {
    const detail = body?.detail
    if (Array.isArray(detail)) {
      throw new Error('Please check your delivery details (name, email, phone and address) and try again.')
    }
    throw new Error(detail || 'The payment service is unavailable. Please try again.')
  }
  return body
}

const orderPayload = (items, customer) => ({
  items: items.map(({ cartId, id, quantity, details, uploads, design_id }) => ({
    cartId,
    id,
    quantity,
    details: details || '',
    uploads: uploads || [],
    design_id: design_id || null,
  })),
  customer,
})

export async function placeCodOrder({ items, customer }) {
  return requestJson('/api/orders/cod', {
    method: 'POST',
    body: JSON.stringify(orderPayload(items, customer)),
  })
}

const paymentDisplayConfig = (paymentMethod, bankCode) => {
  const labels = {
    card: 'Credit or Debit Card',
    upi: 'UPI',
    netbanking: 'Netbanking',
  }

  return {
    display: {
      blocks: {
        selected: {
          name: labels[paymentMethod],
          instruments: [
            {
              method: paymentMethod,
              ...(paymentMethod === 'netbanking' && bankCode ? { issuers: [bankCode] } : {}),
            },
          ],
        },
      },
      sequence: ['block.selected'],
      preferences: {
        show_default_blocks: false,
      },
    },
  }
}

export async function openRazorpayCheckout({
  items,
  customer,
  paymentMethod = 'card',
  bankCode = '',
}) {
  await loadRazorpayCheckout()

  const order = await requestJson('/api/payments/razorpay/order', {
    method: 'POST',
    body: JSON.stringify(orderPayload(items, customer)),
  })

  return new Promise((resolve, reject) => {
    let failure = ''
    const checkout = new window.Razorpay({
      key: order.keyId,
      amount: order.amount,
      currency: order.currency,
      name: 'Wraply',
      description: 'Thoughtful personalized gifts',
      image: '/wraply-mark.svg',
      order_id: order.orderId,
      prefill: {
        name: customer.name,
        email: customer.email,
        contact: customer.phone,
      },
      theme: {
        color: '#4c2d3b',
      },
      config: paymentDisplayConfig(paymentMethod, bankCode),
      modal: {
        ondismiss: () => reject(new Error(failure || 'Payment was cancelled. Your cart has been kept unchanged.')),
      },
      handler: async (response) => {
        try {
          const verification = await requestJson('/api/payments/razorpay/verify', {
            method: 'POST',
            body: JSON.stringify({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            }),
          })
          resolve(verification)
        } catch (error) {
          reject(error)
        }
      },
    })

    // Checkout stays open for a retry, so only report the failure if the customer closes it.
    checkout.on('payment.failed', (response) => {
      failure = response.error?.description || 'Razorpay could not process the payment.'
    })
    checkout.open()
  })
}
