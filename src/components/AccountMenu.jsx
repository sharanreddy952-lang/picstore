import React, { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  LogOut,
  PackageCheck,
  UserRound,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

export default function AccountMenu() {
  const [isOpen, setIsOpen] = useState(false)
  const menuRef = useRef(null)
  const navigate = useNavigate()

  useEffect(() => {
    if (!isOpen) return undefined

    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target)) setIsOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  const signOut = () => {
    sessionStorage.removeItem('wraply-checkout-customer')
    setIsOpen(false)
    navigate('/')
  }

  return (
    <div className="account-menu desktop-action" ref={menuRef}>
      <button
        type="button"
        className="account-menu-trigger"
        aria-label="Open account menu"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <UserRound size={19} />
        <ChevronDown className="account-menu-chevron" size={12} />
      </button>

      {isOpen && (
        <div className="account-menu-popover" role="menu">
          <div className="account-menu-heading">
            <span>My account</span>
            <strong>Welcome to Wraply</strong>
          </div>
          <Link to="/profile" role="menuitem" onClick={() => setIsOpen(false)}>
            <UserRound size={18} />
            <span>
              <strong>Profile</strong>
              <small>View and edit your details</small>
            </span>
          </Link>
          <Link to="/orders" role="menuitem" onClick={() => setIsOpen(false)}>
            <PackageCheck size={18} />
            <span>
              <strong>Your Orders</strong>
              <small>Track and review purchases</small>
            </span>
          </Link>
          <button type="button" role="menuitem" className="account-signout" onClick={signOut}>
            <LogOut size={18} />
            <span>
              <strong>Sign out</strong>
              <small>End this account session</small>
            </span>
          </button>
        </div>
      )}
    </div>
  )
}
