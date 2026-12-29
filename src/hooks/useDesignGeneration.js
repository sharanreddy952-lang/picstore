import { useEffect, useRef, useState } from 'react'
import { generateDesign } from '../services/designs'

// Keep paid results and in-flight requests alive when the frame personalizer opens or closes.
export default function useDesignGeneration(uploadIds, uploadsReady) {
  const [generated, setGenerated] = useState({})
  const [generatingId, setGeneratingId] = useState('')
  const [generationError, setGenerationError] = useState('')
  const requestRef = useRef(null)
  const uploadKey = uploadIds.join(',')

  useEffect(() => {
    requestRef.current?.abort()
    requestRef.current = null
    setGenerated({})
    setGeneratingId('')
    setGenerationError('')
  }, [uploadKey, uploadsReady])

  useEffect(() => () => requestRef.current?.abort(), [])

  const chooseImage = (templateId, index) =>
    setGenerated((current) => ({
      ...current,
      [templateId]: { ...current[templateId], image_data_url: current[templateId].images[index] },
    }))

  const generate = async (templateId, options) => {
    if (requestRef.current || !uploadsReady) return
    const controller = new AbortController()
    requestRef.current = controller
    setGeneratingId(templateId)
    setGenerationError('')
    try {
      const result = await generateDesign(uploadIds.slice(0, 3), templateId, options, { signal: controller.signal })
      if (!controller.signal.aborted) {
        setGenerated((current) => ({ ...current, [templateId]: { ...result, image_data_url: result.images[0] } }))
      }
    } catch (error) {
      if (error.name !== 'AbortError') setGenerationError(error.message)
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null
        setGeneratingId('')
      }
    }
  }

  return { generated, generatingId, generationError, generate, chooseImage }
}
