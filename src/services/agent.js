const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')
const SESSION_KEY = 'wraply-agent-session'

// Anonymous, per-browser conversation id. The server keeps the conversation memory under this id.
export const getSessionId = () => {
  try {
    let id = localStorage.getItem(SESSION_KEY)
    if (!id) {
      id = crypto.randomUUID?.() ?? `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
      localStorage.setItem(SESSION_KEY, id)
    }
    return id
  } catch {
    return `anon${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  }
}

export const resetSession = () => {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    /* storage unavailable: nothing to reset */
  }
}

export async function isAgentAvailable({ signal } = {}) {
  try {
    const response = await fetch(`${apiBaseUrl}/api/agent/health`, { signal })
    if (!response.ok) return false
    return (await response.json()).available === true
  } catch {
    return false
  }
}

export async function sendAgentMessage(message, { signal } = {}) {
  const response = await fetch(`${apiBaseUrl}/api/agent/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_id: getSessionId(), message }),
    signal,
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = typeof body?.detail === 'string' ? body.detail : ''
    throw new Error(detail || 'The assistant is unavailable right now. Please try again.')
  }
  return body // { reply, cards: [{ kind, id, title, subtitle, price, image, href }] }
}
