import React, { useEffect, useRef, useState } from 'react'
import { MessageCircle, RotateCcw, Send, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { isAgentAvailable, resetSession, sendAgentMessage } from '../services/agent'

const STORAGE_KEY = 'wraply-agent-messages-v2'
const GREETING = {
  role: 'assistant',
  text: "Hi! I'm Wraply's gifting assistant. Tell me who you're shopping for and the occasion, and I'll help you find something they'll love.",
  cards: [],
}
const SUGGESTIONS = [
  'Gift ideas under ₹1,500',
  'Anniversary gift for my wife',
  'Where is my order?',
  'How long does delivery take?',
]

const formatPrice = (price) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(price)

const loadMessages = () => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY))
    return Array.isArray(saved) && saved.length ? saved : [GREETING]
  } catch {
    return [GREETING]
  }
}

export default function ChatWidget() {
  const [available, setAvailable] = useState(false)
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState(loadMessages)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const listRef = useRef(null)
  const inputRef = useRef(null)

  // Only show the widget when the backend assistant is reachable and enabled.
  useEffect(() => {
    const controller = new AbortController()
    isAgentAvailable({ signal: controller.signal }).then(setAvailable)
    return () => controller.abort()
  }, [])

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-40).map((message) =>
        message.role === 'user' ? { ...message, text: 'Your message (not saved for privacy).' } : message,
      )))
    } catch {
      /* storage unavailable: the chat still works for this page view */
    }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, loading])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  if (!available) return null

  const send = async (text) => {
    const message = text.trim()
    if (!message || loading) return
    setError('')
    setInput('')
    setMessages((current) => [...current, { role: 'user', text: message, cards: [] }])
    setLoading(true)
    try {
      const result = await sendAgentMessage(message)
      setMessages((current) => [...current, { role: 'assistant', text: result.reply, cards: result.cards || [] }])
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Something went wrong. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const startOver = () => {
    resetSession()
    sessionStorage.removeItem(STORAGE_KEY)
    setMessages([GREETING])
    setError('')
  }

  const onKeyDown = (event) => {
    if (event.key === 'Escape') setOpen(false)
  }

  return (
    <div className="wraply-chat" onKeyDown={onKeyDown}>
      {open && (
        <section className="wraply-chat-panel" role="dialog" aria-label="Wraply gifting assistant">
          <header className="wraply-chat-header">
            <div>
              <strong>Gifting assistant</strong>
              <small>AI-powered · never share card details or OTPs</small>
            </div>
            <div className="wraply-chat-actions">
              <button type="button" onClick={startOver} aria-label="Start a new conversation" title="Start over">
                <RotateCcw size={16} />
              </button>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant">
                <X size={18} />
              </button>
            </div>
          </header>

          <div className="wraply-chat-log" ref={listRef} aria-live="polite">
            {messages.map((message, index) => (
              <div key={index} className={`wraply-chat-row ${message.role}`}>
                <p className="wraply-chat-bubble">
                  {message.role === 'assistant' && typeof message.text === 'string' && message.text.includes('/orders')
                    ? message.text.split('/orders').map((part, partIndex) => (
                      <React.Fragment key={partIndex}>
                        {partIndex > 0 && <Link to="/orders">order tracking</Link>}{part}
                      </React.Fragment>
                    ))
                    : message.text}
                </p>
                {message.cards?.length > 0 && (
                  <div className="wraply-chat-cards">
                    {message.cards.map((card) => (
                      <Link key={card.href} to={card.href} className="wraply-chat-card">
                        {card.image && <img src={card.image} alt="" loading="lazy" />}
                        <span>
                          <strong>{card.title}</strong>
                          <small>{card.subtitle}</small>
                          {card.price != null && <em>{formatPrice(card.price)}</em>}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="wraply-chat-row assistant">
                <p className="wraply-chat-bubble wraply-chat-typing" aria-label="Assistant is typing">
                  <span /><span /><span />
                </p>
              </div>
            )}
            {messages.length === 1 && !loading && (
              <div className="wraply-chat-suggestions">
                {SUGGESTIONS.map((suggestion) => (
                  <button key={suggestion} type="button" onClick={() => send(suggestion)}>{suggestion}</button>
                ))}
              </div>
            )}
            {error && <p className="wraply-chat-error" role="alert">{error}</p>}
          </div>

          <form
            className="wraply-chat-form"
            onSubmit={(event) => {
              event.preventDefault()
              send(input)
            }}
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask about gifts, delivery or your order"
              maxLength={1000}
              aria-label="Message"
            />
            <button type="submit" disabled={loading || !input.trim()} aria-label="Send message">
              <Send size={18} />
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        className="wraply-chat-launcher"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? 'Close gifting assistant' : 'Open gifting assistant'}
        aria-expanded={open}
      >
        {open ? <X size={24} /> : <MessageCircle size={24} />}
      </button>
    </div>
  )
}
