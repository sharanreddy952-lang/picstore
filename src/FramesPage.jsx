import React, { useEffect, useMemo, useRef, useState } from 'react'
import { uploadPhoto } from './services/uploads'
import { Check, ImagePlus, Sparkles, Upload, X } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { frameCollections, frameStylesByCategory } from './frameData'
import { useCart } from './context/CartContext'
import CartAddedDialog from './components/CartAddedDialog'
import DesignPreviews, { TemplateVisual } from './components/DesignPreviews'
import useDesignGeneration from './hooks/useDesignGeneration'

const defaultPhoto =
  'https://images.unsplash.com/photo-1511895426328-dc8714191300?auto=format&fit=crop&w=1000&q=88'

const frameStyleGroups = {
  Decorative: ['confetti', 'candle', 'heart', 'floral', 'rainbow', 'doodle', 'stars', 'botanical', 'cloud', 'vinyl', 'linen'],
  Modern: ['editorial', 'bold', 'grid', 'minimal', 'floating', 'team', 'milestone', 'timeline', 'blocks'],
  Classic: ['gallery', 'polaroid', 'vows', 'infinity', 'double', 'arch', 'halo', 'letter', 'classic', 'adventure', 'storybook', 'triptych', 'panoramic', 'executive', 'certificate', 'ribbon'],
}

const getStyleGroup = (type) =>
  Object.entries(frameStyleGroups).find(([, types]) => types.includes(type))?.[0] ?? 'Classic'

const getPhotoCount = (frame) => frame?.photoCount || (frame?.type === 'double' ? 2 : 1)

function FramePhoto({ photo, alt = '', combo = false }) {
  return (
    <span
      className={`frame-photo ${combo ? 'combo-photo' : 'single-photo'}`}
      style={{ backgroundImage: `url("${photo}")` }}
    >
      <img src={photo} alt={alt} />
    </span>
  )
}

function FramePreview({ frame, photos, selected, onSelect, photoReady }) {
  const photoCount = getPhotoCount(frame)
  const hasMultiplePhotos = photoCount > 1
  const previewPhotos = Array.from(
    { length: photoCount },
    (_, index) => photos[index % photos.length],
  )

  return (
    <article className={`frame-option ${selected ? 'selected' : ''}`}>
      <button
        type="button"
        className="frame-visual-button"
        onClick={onSelect}
        aria-label={`Select ${frame.name}`}
        aria-pressed={selected}
      >
        <div
          className={`frame-visual frame-${frame.type} frame-orientation-${frame.orientation.toLowerCase()} ${hasMultiplePhotos ? 'is-combo-frame' : ''}`}
          style={{ '--frame-accent': frame.color }}
        >
          <div className={`frame-mat ${hasMultiplePhotos ? `is-combo combo-count-${photoCount}` : ''}`}>
            {hasMultiplePhotos
              ? previewPhotos.map((photo, index) => (
                  <FramePhoto
                    photo={photo}
                    combo
                    alt={index === 0 ? `Preview in ${frame.name}` : ''}
                    key={`${photo}-${index}`}
                  />
                ))
              : <FramePhoto photo={previewPhotos[0]} alt={`Preview in ${frame.name}`} />}
            <span className="frame-caption">your beautiful moment</span>
          </div>
        </div>
        {selected && <span className="frame-selected"><Check size={14} /> Selected</span>}
        {!photoReady && (
          <span className="frame-sample-label">Sample photo - upload yours to preview</span>
        )}
      </button>
      <div className="frame-option-copy">
        <div>
          <h3>{frame.name}</h3>
          <p>{frame.finish} · {frame.orientation}</p>
        </div>
        <button type="button" onClick={onSelect} aria-pressed={selected}>
          {selected ? 'Chosen' : 'Choose frame'}
        </button>
      </div>
    </article>
  )
}

export default function FramesPage() {
  const navigate = useNavigate()
  const { category = 'home-living' } = useParams()
  const collection = frameCollections[category] ?? frameCollections['home-living']
  const frames = frameStylesByCategory[category] ?? frameStylesByCategory['home-living']
  const [uploadedPhotos, setUploadedPhotos] = useState([])
  const [fileNames, setFileNames] = useState([])
  const [uploadIds, setUploadIds] = useState([])
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [cartError, setCartError] = useState('')
  const uploadRunRef = useRef(0)
  const [selectedFrame, setSelectedFrame] = useState('')
  const [selectedDesign, setSelectedDesign] = useState(null)
  const [personalizerOpen, setPersonalizerOpen] = useState(false)
  const [personalized, setPersonalized] = useState(false)
  const [personalization, setPersonalization] = useState({
    name: '',
    message: '',
    date: '',
  })
  const [filters, setFilters] = useState({
    orientation: [],
    style: [],
  })
  const uploadInputRef = useRef(null)
  const [cartDialogOpen, setCartDialogOpen] = useState(false)
  const { addItem, loading: cartLoading, busy: cartBusy, error: cartSyncError } = useCart()

  const previewPhotos = uploadedPhotos.length > 0 ? uploadedPhotos : [defaultPhoto]
  const uploadsReady = uploadedPhotos.length > 0 && !uploading && !uploadError && uploadIds.length === uploadedPhotos.length
  const generation = useDesignGeneration(
    uploadIds,
    uploadsReady,
  )

  useEffect(
    () => () => {
      uploadedPhotos.forEach((photo) => URL.revokeObjectURL(photo))
    },
    [uploadedPhotos],
  )

  const selected = useMemo(
    () => frames.find((frame) => frame.id === selectedFrame),
    [frames, selectedFrame],
  )
  const selectedPhotoCount = getPhotoCount(selected)
  const selectedHasMultiplePhotos = selectedPhotoCount > 1

  const visibleFrames = useMemo(
    () =>
      frames.filter((frame) => {
        const orientationMatch =
          filters.orientation.length === 0 ||
          filters.orientation.includes(frame.orientation)
        const styleMatch =
          filters.style.length === 0 ||
          filters.style.includes(getStyleGroup(frame.type))
        return orientationMatch && styleMatch
      }),
    [filters, frames],
  )

  useEffect(() => {
    setSelectedFrame('')
    setSelectedDesign(null)
    setPersonalized(false)
    setFilters({ orientation: [], style: [] })
  }, [category])

  useEffect(() => {
    if (selectedFrame && !visibleFrames.some((frame) => frame.id === selectedFrame)) {
      setSelectedFrame('')
      setPersonalized(false)
    }
  }, [selectedFrame, visibleFrames])

  const handleUpload = async (event) => {
    const files = Array.from(event.target.files || [])
    event.target.value = ''
    if (files.length === 0) return
    if (files.length > 6) {
      setUploadError('Choose up to 6 photos. No new photos were uploaded.')
      return
    }
    uploadedPhotos.forEach((photo) => URL.revokeObjectURL(photo))
    setUploadedPhotos(files.map((file) => URL.createObjectURL(file)))
    setFileNames(files.map((file) => file.name))
    setUploadIds([])
    setUploadError('')
    setUploading(true)
    const run = ++uploadRunRef.current
    try {
      const results = await Promise.all(files.map((file) => uploadPhoto(file)))
      if (run === uploadRunRef.current) setUploadIds(results.map((result) => result.id))
    } catch (error) {
      if (run === uploadRunRef.current) {
        setUploadError(error instanceof Error ? error.message : 'Your photos could not be uploaded. Please try again.')
      }
    } finally {
      if (run === uploadRunRef.current) setUploading(false)
    }
  }

  const clearUpload = () => {
    uploadedPhotos.forEach((photo) => URL.revokeObjectURL(photo))
    setUploadedPhotos([])
    setFileNames([])
    uploadRunRef.current += 1
    setUploadIds([])
    setUploadError('')
    setUploading(false)
    setPersonalized(false)
    setPersonalizerOpen(false)
  }

  const selectFrame = (frameId) => {
    if (frameId !== selectedFrame) {
      setSelectedFrame(frameId)
      setPersonalized(false)
    }
  }

  const selectDesign = async (design, preview) => {
    if (!design) {
      setSelectedDesign(null)
      setPersonalized(false)
      return
    }
    if (!uploadsReady) throw new Error('Finish uploading your photos before continuing to checkout.')
    await addItem({
      cartId: `${selected ? 'frame' : 'design'}-${selected?.id || design.id}-${crypto.randomUUID()}`,
      id: selected?.id || design.id,
      name: selected?.name || design.name,
      image: preview.image || preview.photos[0],
      price: 1499,
      quantity: 1,
      type: collection.title,
      details: [personalization.name, personalization.message, personalization.date, `Design: ${design.name}`].filter(Boolean).join(' · '),
      uploads: uploadIds,
      design_id: design.id,
      designPreview: preview,
    })
    setSelectedDesign(design)
    navigate('/checkout')
  }

  const updatePersonalization = (field, value) => {
    setPersonalization((current) => ({ ...current, [field]: value }))
    setPersonalized(false)
  }

  const savePersonalization = (event) => {
    event.preventDefault()
    setPersonalized(true)
    setPersonalizerOpen(false)
  }

  const toggleFilter = (group, value) => {
    setFilters((current) => {
      const values = current[group]
      return {
        ...current,
        [group]: values.includes(value)
          ? values.filter((item) => item !== value)
          : [...values, value],
      }
    })
  }

  const activeFilterCount = filters.orientation.length + filters.style.length

  const addFrameToCart = async () => {
    if (!selected || !personalized || !uploadsReady) return
    try {
      await addItem({
      cartId: `frame-${selected.id}-${personalization.name || 'personalized'}-${selectedDesign?.id || 'original'}-${uploadIds.map((id) => id.slice(-4)).join('')}`,
      id: selected.id,
      name: selected.name,
      image: defaultPhoto,
      price: 1499,
      quantity: 1,
      type: collection.title,
      details: [personalization.name, personalization.message, personalization.date, selectedDesign && `Design: ${selectedDesign.name}`].filter(Boolean).join(' · '),
      uploads: uploadIds,
      design_id: selectedDesign?.id || null,
      })
      setCartError('')
      setCartDialogOpen(true)
    } catch (error) {
      setCartError(error.message)
    }
  }

  return (
    <div className="frames-page" style={{ '--collection-accent': collection.accent }}>
      <CollectionHeader />
      <main className="frames-main">
        <nav className="product-breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Home</Link><span>/</span>
          <Link to="/collections">Collection</Link><span>/</span>
          <strong>{collection.title}</strong>
        </nav>

        <section className="frames-intro">
          <div>
            <span className="eyebrow">{collection.eyebrow}</span>
            <h1>{collection.title}</h1>
            <p>{collection.description}</p>
          </div>
          <div className={`frame-upload ${uploadedPhotos.length ? 'has-photo' : ''}`}>
            <span className="upload-icon"><ImagePlus size={22} /></span>
            <div>
              <strong>{uploadedPhotos.length ? `${uploadedPhotos.length} photo${uploadedPhotos.length > 1 ? 's are' : ' is'} ready` : 'See every frame with your photos'}</strong>
              <p className={uploadError ? 'upload-error' : ''}>{uploading ? 'Uploading your photos…' : uploadError || (fileNames.length ? fileNames.join(', ') : 'Upload up to 6 JPG, PNG or WebP photos.')}</p>
            </div>
            <label>
              <Upload size={15} />
              {uploadedPhotos.length ? 'Change photos' : 'Upload photos'}
              <input
                ref={uploadInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handleUpload}
              />
            </label>
            {uploadedPhotos.length > 0 && (
              <button className="clear-frame-upload" onClick={clearUpload} aria-label="Remove uploaded photo">
                <X size={15} />
              </button>
            )}
          </div>
        </section>

        {uploadedPhotos.length > 0 && !personalizerOpen && (
          <DesignPreviews
            key={`${uploadedPhotos.join(',')}:${uploadIds.join(',')}`}
            photos={uploadedPhotos}
            uploadIds={uploadIds}
            uploadsReady={uploadsReady}
            generation={generation}
            selectedDesign={selectedDesign}
            onSelectDesign={selectDesign}
            checkoutPrice={1499}
          />
        )}

        <div className="frames-toolbar">
          <p><Sparkles size={15} /> {frames.length} signature frames, composed for your moment</p>
          <span>Preview updates automatically</span>
        </div>

        <div className="frames-catalogue">
          <aside className="frame-filters" aria-label="Filter frames">
            <div className="frame-filters-heading">
              <div>
                <span>Refine the edit</span>
                <strong>Filter frames</strong>
              </div>
              {activeFilterCount > 0 && (
                <button onClick={() => setFilters({ orientation: [], style: [] })}>Clear all</button>
              )}
            </div>

            <fieldset>
              <legend>Orientation</legend>
              {['Portrait', 'Landscape', 'Square'].map((orientation) => {
                const count = frames.filter((frame) => frame.orientation === orientation).length
                return (
                  <label key={orientation}>
                    <input
                      type="checkbox"
                      checked={filters.orientation.includes(orientation)}
                      onChange={() => toggleFilter('orientation', orientation)}
                    />
                    <span className="filter-checkbox"><Check size={11} /></span>
                    <span>{orientation}</span>
                    <small>{count}</small>
                  </label>
                )
              })}
            </fieldset>

            <fieldset>
              <legend>Design character</legend>
              {Object.keys(frameStyleGroups).map((style) => {
                const count = frames.filter((frame) => getStyleGroup(frame.type) === style).length
                return (
                  <label key={style}>
                    <input
                      type="checkbox"
                      checked={filters.style.includes(style)}
                      onChange={() => toggleFilter('style', style)}
                    />
                    <span className="filter-checkbox"><Check size={11} /></span>
                    <span>{style}</span>
                    <small>{count}</small>
                  </label>
                )
              })}
            </fieldset>

            <div className="frame-filter-summary">
              <strong>{visibleFrames.length}</strong>
              <span>of {frames.length} frames</span>
            </div>
          </aside>

          <div>
            <div className="frame-results-title">
              <p><strong>{visibleFrames.length}</strong> frames match your selection</p>
              {activeFilterCount > 0 && <span>{activeFilterCount} filters active</span>}
            </div>
            {visibleFrames.length > 0 ? (
              <section className="frames-grid" aria-live="polite">
                {visibleFrames.map((frame) => (
                  <FramePreview
                    key={frame.id}
                    frame={frame}
                    photos={previewPhotos}
                    photoReady={uploadedPhotos.length > 0}
                    selected={selectedFrame === frame.id}
                    onSelect={() => selectFrame(frame.id)}
                  />
                ))}
              </section>
            ) : (
              <div className="frame-filter-empty">
                <Sparkles size={25} />
                <h2>No frames match this combination</h2>
                <p>Clear a filter to see more designs.</p>
                <button onClick={() => setFilters({ orientation: [], style: [] })}>Show all frames</button>
              </div>
            )}
          </div>
        </div>

        <aside className="frame-selection-bar">
          <div>
            <span>{selected ? 'Your selection' : uploadedPhotos.length === 0 ? 'First step' : 'Ready to choose'}</span>
            <strong>{selected?.name || 'Choose a frame above'}</strong>
            {selectedDesign && <span>Design: {selectedDesign.name}</span>}
          </div>
          <p>
            {uploadedPhotos.length === 0
              ? selected
                ? 'Frame selected. Upload your photos to preview and personalize it.'
                : 'Choose a frame now, or upload your photos first to compare previews.'
              : selected
                ? 'Your photo is placed and ready to personalize.'
                : 'Compare the previews and select your preferred design.'}
          </p>
          {uploadedPhotos.length === 0 ? (
            <button onClick={() => uploadInputRef.current?.click()}>Upload photos</button>
          ) : selected ? (
            personalized ? (
              <div className="frame-selection-actions">
                <button onClick={() => setPersonalizerOpen(true)}>Edit</button>
                <button onClick={addFrameToCart} disabled={!uploadsReady || cartLoading || cartBusy || Boolean(cartSyncError)}>{uploading ? 'Uploading…' : 'Add to cart'}</button>
              </div>
            ) : (
              <button onClick={() => setPersonalizerOpen(true)}>Personalize this frame</button>
            )
          ) : (
            <button disabled>Choose a frame</button>
          )}
        </aside>
        {cartError && <p className="upload-error" role="alert">{cartError}</p>}

        {personalizerOpen && (
          <div className="personalizer-backdrop" role="presentation">
            <section
              className="frame-personalizer"
              role="dialog"
              aria-modal="true"
              aria-labelledby="personalizer-title"
            >
              <button
                className="personalizer-close"
                onClick={() => setPersonalizerOpen(false)}
                aria-label="Close personalizer"
              >
                <X size={18} />
              </button>
              <div className="personalizer-preview">
                <span className="eyebrow">Live preview</span>
                {selectedDesign ? (
                  <TemplateVisual template={selectedDesign} photos={previewPhotos} />
                ) : (
                <div
                  className={`frame-visual frame-${selected?.type} frame-orientation-${selected?.orientation?.toLowerCase()} ${selectedHasMultiplePhotos ? 'is-combo-frame' : ''}`}
                  style={{ '--frame-accent': selected?.color }}
                >
                  <div className={`frame-mat ${selectedHasMultiplePhotos ? `is-combo combo-count-${selectedPhotoCount}` : ''}`}>
                    {selectedHasMultiplePhotos ? Array.from(
                      { length: selectedPhotoCount },
                      (_, index) => previewPhotos[index % previewPhotos.length],
                    ).map((photo, index) => (
                      <FramePhoto
                        photo={photo}
                        combo
                        alt={index === 0 ? 'Your personalized frame preview' : ''}
                        key={`${photo}-${index}`}
                      />
                    )) : <FramePhoto photo={previewPhotos[0]} alt="Your personalized frame preview" />}
                    <span className="frame-caption">
                      {personalization.name || 'your beautiful moment'}
                    </span>
                    {(personalization.name || personalization.message || personalization.date) && (
                      <span className="personalizer-inscription">
                        <strong>{personalization.name}</strong>
                        <em>{personalization.message}</em>
                        <small>{personalization.date}</small>
                      </span>
                    )}
                  </div>
                </div>
                )}
                <div className="personalizer-preview-meta">
                  <strong>{selected?.name}</strong>
                  <span>{selected?.finish}</span>
                  {selectedDesign && <span>Design: {selectedDesign.name}</span>}
                </div>
              </div>

              <form className="personalizer-form" onSubmit={savePersonalization}>
                <span className="eyebrow">Make it unmistakably theirs</span>
                <h2 id="personalizer-title">Personalize your frame</h2>
                <p>{selectedDesign ? `Selected design: ${selectedDesign.name}. Your inscription will be saved with this style.` : 'Every detail updates in the preview as you type.'}</p>

                <label>
                  Name or title
                  <span>{personalization.name.length}/24</span>
                  <input
                    autoFocus
                    maxLength="24"
                    value={personalization.name}
                    onChange={(event) => updatePersonalization('name', event.target.value)}
                    placeholder="e.g. Ananya & Arjun"
                  />
                </label>
                <label>
                  A short message
                  <span>{personalization.message.length}/60</span>
                  <textarea
                    maxLength="60"
                    value={personalization.message}
                    onChange={(event) => updatePersonalization('message', event.target.value)}
                    placeholder="The words only the two of you understand"
                  />
                </label>
                <label>
                  Special date
                  <input
                    type="date"
                    value={personalization.date}
                    onChange={(event) => updatePersonalization('date', event.target.value)}
                  />
                </label>

                <div className="personalizer-photo-row">
                  <div>
                    <strong>{uploadedPhotos.length ? `${uploadedPhotos.length} photos added` : 'Add your photographs'}</strong>
                    <span className={uploadError ? 'upload-error' : ''}>{uploading ? 'Uploading your photos…' : uploadError || (fileNames.length ? fileNames.join(', ') : 'Up to 6 JPG, PNG or WebP files')}</span>
                  </div>
                  <label>
                    <Upload size={14} />
                    {uploadedPhotos.length ? 'Replace' : 'Upload'}
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleUpload} />
                  </label>
                </div>

                <div className="personalizer-actions">
                  <button type="button" onClick={() => setPersonalizerOpen(false)}>Cancel</button>
                  <button type="submit"><Check size={15} /> Save personalization</button>
                </div>
              </form>
              {uploadedPhotos.length > 0 && (
                <DesignPreviews
                  key={`${uploadedPhotos.join(',')}:${uploadIds.join(',')}`}
                  photos={uploadedPhotos}
                  uploadIds={uploadIds}
                  uploadsReady={uploadsReady}
                  generation={generation}
                  selectedDesign={selectedDesign}
                  onSelectDesign={selectDesign}
                  checkoutPrice={1499}
                />
              )}
            </section>
          </div>
        )}
        {cartDialogOpen && (
          <CartAddedDialog itemName={selected?.name} onClose={() => setCartDialogOpen(false)} />
        )}
      </main>
    </div>
  )
}
