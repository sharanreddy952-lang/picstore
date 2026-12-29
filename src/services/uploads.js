const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

// Sends the raw image bytes; the server checks the real file type and size and returns an id
// that travels with the cart item and is attached to the order at checkout.
export async function uploadPhoto(file, { signal } = {}) {
  const response = await fetch(`${apiBaseUrl}/api/uploads`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'X-Filename': encodeURIComponent(file.name).slice(0, 120),
    },
    body: file,
    signal,
  })
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'The photo could not be uploaded. Please try again.')
  }
  return body // { id, filename, size, contentType }
}
