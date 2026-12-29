const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '')

async function request(path, options) {
  const response = await fetch(`${apiBaseUrl}${path}`, options)
  let body
  try {
    body = await response.json()
  } catch {
    throw new Error('The design service returned an invalid response. Please try again.')
  }
  if (!response.ok) {
    throw new Error(typeof body?.detail === 'string' ? body.detail : 'Design previews could not be loaded. Please try again.')
  }
  return body
}

export async function getDesignTemplates({ signal } = {}) {
  const body = await request('/api/design-previews', { signal })
  if (!Array.isArray(body?.templates) || typeof body.ai_available !== 'boolean' || typeof body.image_generation_available !== 'boolean') {
    throw new Error('The design service returned an invalid template catalog. Restart the backend and try again.')
  }
  return body
}

export async function recommendDesigns(uploadIds, { signal } = {}) {
  const body = await request('/api/design-previews/recommendations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ upload_ids: uploadIds, consent: true }),
    signal,
  })
  if (!Array.isArray(body?.recommendations) || body.recommendations.length === 0) {
    throw new Error('The AI service did not return any design recommendations. Please try again.')
  }
  return body.recommendations
}

export async function generateDesign(uploadIds, templateId, options = {}, { signal } = {}) {
  const body = await request('/api/design-previews/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...options, upload_ids: uploadIds, template_id: templateId, consent: true }),
    signal,
  })
  if (body?.template_id !== templateId || typeof body.model !== 'string' || !Array.isArray(body.images) ||
      !body.images.length || !body.images.every((image) => typeof image === 'string' && image.startsWith('data:image/png;base64,'))) {
    throw new Error('The image service did not return a valid generated image. Your original photo is unchanged.')
  }
  return body
}

async function previewThumbnail(source) {
  const image = new Image()
  image.src = source
  await image.decode()
  const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Your browser could not prepare the order preview. Please try another browser.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/jpeg', 0.75)
}

export async function createOrderPreview(template, photos, generatedImage) {
  if (photos.length === 0) throw new Error('Upload your photos before selecting a design.')
  const thumbnails = await Promise.all(photos.slice(0, 6).map(previewThumbnail))
  return {
    template: { id: template.id, name: template.name, photo_count: template.photo_count ?? 1 },
    photos: thumbnails,
    image: generatedImage ? await previewThumbnail(generatedImage) : null,
  }
}
