import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ImagePlus,
  RotateCw,
  Trash2,
  Upload,
} from 'lucide-react'
import { uploadPhoto } from '../services/uploads'
import DesignPreviews from './DesignPreviews'
import useDesignGeneration from '../hooks/useDesignGeneration'

const MAX_FILE_SIZE = 8 * 1024 * 1024
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

const formatFileSize = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

export default function PhotoBuilder({
  minimumPhotos = 2,
  maximumPhotos = 2,
  onChange,
  onUploadsChange,
  selectedDesign,
  onSelectDesign,
  checkoutPrice,
}) {
  const [photos, setPhotos] = useState([])
  const [error, setError] = useState('')
  const [isDragging, setIsDragging] = useState(false)
  const inputRef = useRef(null)
  const photosRef = useRef([])

  // Only photos that reached the server count as ready; the parent gets their names and upload ids in order.
  useEffect(() => {
    photosRef.current = photos
    const done = photos.filter((photo) => photo.status === 'done')
    onChange(done.map((photo) => photo.file.name))
    onUploadsChange?.(done.map((photo) => photo.uploadId))
  }, [onChange, onUploadsChange, photos])

  // Upload each newly added (or retried) photo as soon as it is chosen.
  useEffect(() => {
    const queued = photos.filter((photo) => photo.status === 'queued')
    if (queued.length === 0) return
    const patch = (id, changes) =>
      setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, ...changes } : photo)))
    queued.forEach((photo) => {
      patch(photo.id, { status: 'uploading' })
      uploadPhoto(photo.file)
        .then((result) => patch(photo.id, { status: 'done', uploadId: result.id }))
        .catch((uploadError) =>
          patch(photo.id, { status: 'error', message: uploadError instanceof Error ? uploadError.message : 'Upload failed.' }),
        )
    })
  }, [photos])

  useEffect(
    () => () => photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.preview)),
    [],
  )

  const addFiles = (incomingFiles) => {
    const files = Array.from(incomingFiles)
    const invalidType = files.find((file) => !ALLOWED_TYPES.has(file.type))
    const oversized = files.find((file) => file.size > MAX_FILE_SIZE)

    if (invalidType) {
      setError(`${invalidType.name} is not supported. Upload JPG, PNG, or WebP images.`)
      return
    }
    if (oversized) {
      setError(`${oversized.name} is larger than 8 MB.`)
      return
    }

    setPhotos((current) => {
      const existing = new Set(
        current.map((photo) => `${photo.file.name}-${photo.file.size}-${photo.file.lastModified}`),
      )
      const uniqueFiles = files.filter(
        (file) => !existing.has(`${file.name}-${file.size}-${file.lastModified}`),
      )
      const availableSlots = maximumPhotos - current.length
      const acceptedFiles = uniqueFiles.slice(0, availableSlots)

      if (acceptedFiles.length < uniqueFiles.length || availableSlots === 0) {
        setError(`This design supports up to ${maximumPhotos} photos.`)
      } else if (acceptedFiles.length === 0) {
        setError('That photo has already been added.')
      } else {
        setError('')
      }

      return [
        ...current,
        ...acceptedFiles.map((file) => ({
          id: `${file.name}-${file.lastModified}-${crypto.randomUUID()}`,
          file,
          preview: URL.createObjectURL(file),
          status: 'queued',
        })),
      ]
    })
  }

  const removePhoto = (photoId) => {
    setPhotos((current) => {
      const photo = current.find((item) => item.id === photoId)
      if (photo) URL.revokeObjectURL(photo.preview)
      return current.filter((item) => item.id !== photoId)
    })
    setError('')
  }

  const movePhoto = (index, direction) => {
    setPhotos((current) => {
      const destination = index + direction
      if (destination < 0 || destination >= current.length) return current
      const reordered = [...current]
      ;[reordered[index], reordered[destination]] = [reordered[destination], reordered[index]]
      return reordered
    })
  }

  const doneCount = photos.filter((photo) => photo.status === 'done').length
  const isUploading = photos.some((photo) => photo.status === 'queued' || photo.status === 'uploading')
  const hasFailed = photos.some((photo) => photo.status === 'error')
  const isReady = doneCount >= minimumPhotos && !isUploading
  const generation = useDesignGeneration(
    photos.filter((photo) => photo.status === 'done').map((photo) => photo.uploadId),
    !isUploading && !hasFailed && doneCount > 0,
  )

  const retryPhoto = (photoId) =>
    setPhotos((current) => current.map((photo) => (photo.id === photoId ? { ...photo, status: 'queued' } : photo)))

  return (
    <section className="photo-builder" aria-label="Photo builder">
      <div className="photo-builder-heading">
        <div>
          <span>Photo builder</span>
          <strong>Add your favorite moments</strong>
        </div>
        <div className={isReady ? 'is-ready' : ''}>
          {isReady && <CheckCircle2 size={14} />}
          {photos.length}/{maximumPhotos}
        </div>
      </div>

      <div
        className={`photo-builder-dropzone ${isDragging ? 'is-dragging' : ''} ${photos.length ? 'has-photos' : ''}`}
        onDragEnter={(event) => {
          event.preventDefault()
          setIsDragging(true)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setIsDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setIsDragging(false)
          addFiles(event.dataTransfer.files)
        }}
      >
        <span className="photo-builder-upload-icon"><ImagePlus size={24} /></span>
        <div>
          <strong>Drop your photos here</strong>
          <p>High-resolution images produce the best print quality.</p>
        </div>
        <button type="button" onClick={() => inputRef.current?.click()}>
          <Upload size={15} /> Browse files
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={(event) => {
            addFiles(event.target.files)
            event.target.value = ''
          }}
          aria-label="Upload photos"
        />
      </div>

      {photos.length > 0 && (
        <div className="photo-builder-previews" aria-live="polite">
          {photos.map((photo, index) => (
            <article className="photo-builder-preview" key={photo.id}>
              <div>
                <img src={photo.preview} alt={`Uploaded preview ${index + 1}`} />
                <span>Photo {index + 1}</span>
              </div>
              <section>
                <strong title={photo.file.name}>{photo.file.name}</strong>
                <small className={photo.status === 'error' ? 'is-error' : ''}>
                  {formatFileSize(photo.file.size)} ·{' '}
                  {photo.status === 'done' ? 'Uploaded · ready to print' : photo.status === 'error' ? photo.message : 'Uploading…'}
                </small>
                <div>
                  <button
                    type="button"
                    onClick={() => movePhoto(index, -1)}
                    disabled={index === 0}
                    aria-label={`Move ${photo.file.name} left`}
                  >
                    <ArrowLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => movePhoto(index, 1)}
                    disabled={index === photos.length - 1}
                    aria-label={`Move ${photo.file.name} right`}
                  >
                    <ArrowRight size={14} />
                  </button>
                  {photo.status === 'error' && (
                    <button type="button" onClick={() => retryPhoto(photo.id)} aria-label={`Retry uploading ${photo.file.name}`}>
                      <RotateCw size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removePhoto(photo.id)}
                    aria-label={`Remove ${photo.file.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </section>
            </article>
          ))}
        </div>
      )}

      {error && <p className="photo-builder-error" role="alert">{error}</p>}

      {photos.length > 0 && (
        <DesignPreviews
          key={photos.map((photo) => `${photo.id}:${photo.uploadId || ''}`).join(',')}
          photos={photos.map((photo) => photo.preview)}
          uploadIds={photos.filter((photo) => photo.status === 'done').map((photo) => photo.uploadId)}
          uploadsReady={!isUploading && !hasFailed && doneCount > 0}
          generation={generation}
          selectedDesign={selectedDesign}
          onSelectDesign={onSelectDesign}
          checkoutPrice={checkoutPrice}
          selectionReady={doneCount >= minimumPhotos && !isUploading && !hasFailed}
          selectionHint={`Upload all ${minimumPhotos} required photos successfully before selecting a design for checkout.`}
        />
      )}

      <div className={`photo-builder-status ${isReady ? 'is-ready' : ''}`}>
        <span>
          {isUploading
            ? 'Uploading your photos…'
            : hasFailed
              ? 'A photo failed to upload. Retry it or remove it to continue.'
              : isReady
                ? 'Your photos are uploaded and ready for personalization.'
                : `Add ${minimumPhotos - doneCount} more photo${minimumPhotos - doneCount === 1 ? '' : 's'} to continue.`}
        </span>
        <small>JPG, PNG or WebP · Maximum 8 MB each</small>
      </div>
    </section>
  )
}
