import React, { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { createOrderPreview, getDesignTemplates, recommendDesigns } from '../services/designs'
import './DesignPreviews.css'

export function TemplateVisual({ template, photos }) {
  const count = Math.max(template.photo_count ?? 1, photos.length)
  const combo = photos.length > (template.photo_count ?? 1)
  const columns = count === 2 || count === 4 ? 2 : 3
  const family = template.id.split('-')[0]
  return (
    <div className={`design-preview-stage design-family-${family} design-${template.id}`}>
      <div className="design-preview-object">
        <div
          className={`design-preview-images${combo ? ' is-photo-combo' : ''}`}
          style={combo ? { gridTemplate: `repeat(${Math.ceil(count / columns)}, minmax(0, 1fr)) / repeat(${columns}, minmax(0, 1fr))` } : undefined}
        >
          {photos.length > 0 && Array.from({ length: count }, (_, index) => (
            <img key={index} src={photos[index % photos.length]} loading="lazy" alt={`${template.name} photo ${index + 1}`} />
          ))}
        </div>
      </div>
    </div>
  )
}

export default function DesignPreviews({ photos, uploadIds, uploadsReady, generation, selectedDesign, onSelectDesign, checkoutPrice, selectionReady = uploadsReady, selectionHint = 'Finish uploading your photos to select a design and continue to checkout.' }) {
  const [catalog, setCatalog] = useState(null)
  const [catalogError, setCatalogError] = useState('')
  const [reload, setReload] = useState(0)
  const [category, setCategory] = useState('All designs')
  const [query, setQuery] = useState('')
  const [recommendations, setRecommendations] = useState([])
  const [aiError, setAiError] = useState('')
  const [analyzing, setAnalyzing] = useState(false)
  const requestRef = useRef(null)
  const selectionRef = useRef(null)
  const [selectingId, setSelectingId] = useState('')
  const [selectionError, setSelectionError] = useState('')
  const { generated, generatingId, generationError, generate, chooseImage } = generation
  const [options, setOptions] = useState({ size: '1024x1024', background: 'auto', frame: 'auto', prompt: '', count: 1 })
  const setOption = (name, value) => setOptions((current) => ({ ...current, [name]: value }))

  useEffect(() => {
    const controller = new AbortController()
    setCatalogError('')
    getDesignTemplates({ signal: controller.signal })
      .then(setCatalog)
      .catch((error) => {
        if (error.name !== 'AbortError') setCatalogError(error.message)
      })
    return () => controller.abort()
  }, [reload])

  useEffect(() => () => {
    requestRef.current?.abort()
    if (selectionRef.current) selectionRef.current.cancelled = true
  }, [])

  const photoKey = uploadIds.join(',')
  useEffect(() => {
    requestRef.current?.abort()
    setRecommendations([])
    setAiError('')
    setAnalyzing(false)
  }, [photoKey])

  const selectDesign = async (template) => {
    if (selectionRef.current || !selectionReady || generatingId) return
    const selection = { cancelled: false }
    selectionRef.current = selection
    setSelectingId(template.id)
    setSelectionError('')
    try {
      const preview = await createOrderPreview(template, photos, generated[template.id]?.image_data_url)
      if (!selection.cancelled) await onSelectDesign(template, preview)
    } catch (error) {
      if (!selection.cancelled) setSelectionError(error instanceof Error ? error.message : 'Your design could not be prepared for checkout. Please try again.')
    } finally {
      if (!selection.cancelled) {
        selectionRef.current = null
        setSelectingId('')
      }
    }
  }

  const analyze = async () => {
    if (analyzing || !uploadsReady || !catalog?.ai_available) return
    const controller = new AbortController()
    requestRef.current = controller
    setAnalyzing(true)
    setAiError('')
    try {
      const result = await recommendDesigns(uploadIds.slice(0, 3), { signal: controller.signal })
      if (!controller.signal.aborted) {
        setRecommendations(result)
        setCategory('All designs')
      }
    } catch (error) {
      if (error.name !== 'AbortError') setAiError(error.message)
    } finally {
      if (!controller.signal.aborted) setAnalyzing(false)
    }
  }

  const byId = new Map(recommendations.map((item) => [item.template_id, item.reason]))
  const categories = ['All designs', ...new Set(catalog?.templates.map((item) => item.category) || []), 'Generated images']
  const categoryCount = (item) => (catalog?.templates || []).filter((template) =>
    item === 'All designs' || (item === 'Generated images' ? Boolean(generated[template.id]) : template.category === item),
  ).length
  const search = query.trim().toLowerCase()
  const templates = (catalog?.templates || [])
    .filter((item) => category === 'All designs' || (category === 'Generated images' ? Boolean(generated[item.id]) : item.category === category))
    .filter((item) => `${item.id} ${item.name} ${item.description} ${item.category}`.toLowerCase().includes(search))
    .sort((a, b) => Number(byId.has(b.id)) - Number(byId.has(a.id)))

  return (
    <section className="design-previews" aria-label="Your photo in different designs">
      <header className="design-previews-heading">
        <div>
          <span><Sparkles size={16} /> Made for your moments</span>
          <h2>Your photos, different possibilities</h2>
          <p>Select a design to preview your order and continue directly to checkout. You can also generate a new image first.</p>
          <p>Design order: INR {checkoutPrice.toLocaleString('en-IN')} per item. Selection opens checkout; it does not place or pay for an order.</p>
        </div>
      </header>

      {catalogError ? (
        <div className="design-preview-error" role="alert">
          <p>{catalogError}</p>
          <button type="button" onClick={() => setReload((value) => value + 1)}>Retry previews</button>
        </div>
      ) : !catalog ? <p role="status">Loading design templates...</p> : (
        <>
          <div className="design-preview-ai design-preview-generation">
            <strong>Create a genuinely new image with OpenAI</strong>
            <p>
              Use Generate AI image on a design below. Each click sends all uploaded photos (up to 6)
              to OpenAI and incurs API charges. Nothing is sent to OpenAI automatically.
              Faces and details may change; results are not guaranteed to be print-ready.
            </p>
            {!catalog.image_generation_available && (
              <p role="status">Image generation is unavailable. Configure OPENAI_API_KEY (or OPEN_AI_KEY) in the backend environment, install the requirements and restart the API.</p>
            )}
            {catalog.image_generation_available && !uploadsReady && <p role="status">Finish uploading your photos to enable image generation.</p>}
            <p>Generated results stay on this page only. Download any image you want to keep before replacing photos or leaving.</p>
            <p>Generate one design at a time. Existing generation rate and daily limits still apply.</p>
            <div className="design-generation-options">
              {[['size', 'Image size', catalog.sizes], ['background', 'Background', catalog.backgrounds], ['frame', 'Frame (not used for mugs)', catalog.frames]].map(([name, label, choices]) => (
                <label key={name}>
                  {label}
                  <select value={options[name]} onChange={(event) => setOption(name, event.target.value)}>
                    {(choices || []).map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
                  </select>
                </label>
              ))}
              <label>
                Number of images
                <select value={options.count} onChange={(event) => setOption('count', Number(event.target.value))}>
                  {Array.from({ length: catalog.max_images || 1 }, (_, index) => (
                    <option key={index + 1} value={index + 1}>{index + 1}</option>
                  ))}
                </select>
              </label>
              <label className="design-generation-prompt">
                Extra instructions (optional)
                <textarea
                  rows={2}
                  maxLength={500}
                  value={options.prompt}
                  onChange={(event) => setOption('prompt', event.target.value)}
                  placeholder="For example: soft evening light and warm colours"
                />
              </label>
            </div>
            <p>Each image is charged separately and counts towards the daily limit.</p>
          </div>
          {generatingId && (
            <p role="status">
              OpenAI is generating your {catalog.templates.find((item) => item.id === generatingId)?.name} image.
              This can take a few minutes. Keep this page open; leaving does not necessarily cancel API charges.
            </p>
          )}
          {generationError && <p className="design-preview-error" role="alert">{generationError}</p>}
          <div className="design-preview-ai">
            <div>
              <strong>Let AI find your best match</strong>
              <p>
                Clicking below sends up to the first 3 uploaded photos to OpenAI for visual analysis.
                Nothing is sent to OpenAI automatically.
              </p>
              {!catalog.ai_available && (
                <p role="status">AI recommendations are unavailable. Configure OPENAI_API_KEY on the server and install the backend requirements. You can still compare all templates.</p>
              )}
              {catalog.ai_available && !uploadsReady && <p role="status">Finish uploading your photos to enable AI recommendations.</p>}
              <button
                type="button"
                onClick={analyze}
                disabled={analyzing || !uploadsReady || !catalog.ai_available}
              >
                <Sparkles size={15} /> {analyzing ? 'Analyzing your photos...' : 'Analyze my photos with AI'}
              </button>
            </div>
          </div>
          {analyzing && <p role="status">OpenAI is comparing your photos with the design templates...</p>}
          {aiError && <p className="design-preview-error" role="alert">{aiError}</p>}
          {recommendations.length > 0 && (
            <p className="design-preview-success" role="status">AI picked {recommendations.length} designs for your photos. Recommended designs appear first.</p>
          )}
          <div className="design-preview-filters" role="group" aria-label="Preview design category">
            {categories.map((item) => (
              <button key={item} type="button" aria-label={item} aria-pressed={category === item} onClick={() => setCategory(item)}>
                {item} <span>({categoryCount(item)})</span>
              </button>
            ))}
          </div>
          <label className="design-preview-search">
            Search designs
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try watercolor, gold, travel or collage" />
          </label>
          <p role="status">{templates.length} of {catalog.templates.length} designs shown. Downloads are available after AI generation.</p>
          {!selectionReady && <p role="status">{selectionHint}</p>}
          {generatingId && <p role="status">Wait for image generation to finish before continuing to checkout.</p>}
          {selectingId && <p role="status">Preparing your design preview for checkout...</p>}
          {selectionError && <p className="design-preview-error" role="alert">{selectionError}</p>}
          {selectedDesign && (
            <div className="design-preview-selection" role="status">
              <strong>Selected design: {selectedDesign.name}</strong>
              <p>This style will be saved with your personalization and order. Your product and price stay the same.</p>
              <button type="button" onClick={() => onSelectDesign(null)}>Clear selected design</button>
            </div>
          )}
          {templates.length === 0 && (
            <div className="design-preview-empty">
              <p>{category === 'Generated images' && !search ? 'No generated images yet. Choose a design and generate an image to preview and download it here.' : 'No designs match these filters.'}</p>
              <button type="button" onClick={() => { setQuery(''); setCategory('All designs') }}>Show all designs</button>
            </div>
          )}
          <div className="design-preview-grid" role="region" aria-label="Design mockups" tabIndex={0}>
            {templates.map((template) => (
              <article className={`design-preview-card ${byId.has(template.id) ? 'is-recommended' : ''} ${selectedDesign?.id === template.id ? 'is-selected' : ''}`} key={template.id}>
                <button
                  type="button"
                  className="design-preview-select"
                  aria-label={`Select ${template.name} design`}
                  aria-pressed={selectedDesign?.id === template.id}
                  onClick={() => selectDesign(template)}
                  disabled={!selectionReady || Boolean(selectingId) || Boolean(generatingId)}
                  aria-busy={selectingId === template.id}
                >
                {generated[template.id] ? (
                  <img
                    className="design-generated-image"
                    src={generated[template.id].image_data_url}
                    alt={`AI-generated ${template.name} using your uploaded photos`}
                  />
                ) : <TemplateVisual template={template} photos={photos} />}
                </button>
                <div className="design-preview-copy">
                  {generated[template.id] && <span className="design-preview-badge">AI-generated by OpenAI</span>}
                  {!generated[template.id] && <small>Instant style reference</small>}
                  {byId.has(template.id) && <span className="design-preview-badge"><Sparkles size={12} /> AI recommended</span>}
                  <small>{template.category}</small>
                  <h3>{template.name}</h3>
                  <p>{template.description}</p>
                  {byId.has(template.id) && <p className="design-preview-reason">{byId.get(template.id)}</p>}
                  <div className="design-generation-actions">
                    <button
                      type="button"
                      aria-label={`Use ${template.name} design`}
                      aria-pressed={selectedDesign?.id === template.id}
                      onClick={() => selectDesign(template)}
                      disabled={!selectionReady || Boolean(selectingId) || Boolean(generatingId)}
                    >
                      {selectingId === template.id ? 'Preparing checkout...' : 'Select & checkout'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (catalog.image_generation_available) generate(template.id, options)
                      }}
                      disabled={Boolean(generatingId) || Boolean(selectingId) || !uploadsReady || !catalog.image_generation_available}
                      aria-label={`${generated[template.id] ? 'Generate another AI image' : 'Generate AI image'} for ${template.name} (paid)`}
                      aria-busy={generatingId === template.id}
                    >
                      {generatingId === template.id ? 'Generating...' : generated[template.id] ? 'Generate another (paid)' : 'Generate AI image (paid)'}
                    </button>
                    {generated[template.id]?.images?.length > 1 && (
                      <div className="design-generated-choices" role="group" aria-label={`${template.name} generated images`}>
                        {generated[template.id].images.map((image, index) => (
                          <button
                            key={index}
                            type="button"
                            aria-label={`Show image ${index + 1} of ${template.name}`}
                            aria-pressed={generated[template.id].image_data_url === image}
                            onClick={() => chooseImage(template.id, index)}
                          >
                            <img src={image} alt="" />
                          </button>
                        ))}
                      </div>
                    )}
                    {generated[template.id] && (
                      <a href={generated[template.id].image_data_url} download={`wraply-${template.id}.png`}>
                        Download generated image
                      </a>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
      <p className="design-preview-disclaimer">
        Instant templates reuse your photos; only results labeled AI-generated are newly generated images.
        Photos may be cropped or repeated. Selecting a design adds it to your cart and opens checkout.
        Checkout keeps a small preview in this browser; original photos stay unchanged.
        Full-resolution generated artwork is download-only and is not saved with orders.
      </p>
    </section>
  )
}
