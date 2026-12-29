import React from 'react'
import { Link } from 'react-router-dom'

export default function BrandLogo({ showDescriptor = false }) {
  return (
    <Link className="logo brand-logo" to="/" aria-label="Wraply home">
      <img className="brand-mark" src="/wraply-mark.svg" alt="" />
      <span className="brand-lockup">
        <span className="brand-word">wraply<span>.</span></span>
        {showDescriptor && <small>gifts with a story</small>}
      </span>
    </Link>
  )
}
