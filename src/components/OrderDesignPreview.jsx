import React from 'react'
import { TemplateVisual } from './DesignPreviews'
import './OrderDesignPreview.css'

export default function OrderDesignPreview({ item }) {
  const preview = item.designPreview
  return (
    <figure className="order-design-preview">
      {preview.image ? (
        <img src={preview.image} alt={`Selected AI-generated ${preview.template.name} preview`} />
      ) : (
        <TemplateVisual template={preview.template} photos={preview.photos} />
      )}
      <figcaption>
        <strong>{preview.template.name}</strong>
        <span>{item.name} · Qty {item.quantity}</span>
        {preview.image && <small>AI preview only. Your order includes the selected style and original photos, not the generated artwork.</small>}
      </figcaption>
    </figure>
  )
}
