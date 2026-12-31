import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  ChevronDown,
  LogOut,
  PackageCheck,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function AccountMenu() {
  const [isOpen, setIsOpen] = useState(false)
  const menuRef = useRef(null)
  const triggerRef = useRef(null)
  const navigate = useNavigate()
  const { user, loading, error, signOut } = useAuth()
  const [signOutError, setSignOutError] = useState('')

  useEffect(() => {
    if (!isOpen) return undefined

    const closeOnOutsideClick = (event) => {
      if (!menuRef.current?.contains(event.target)) setIsOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setIsOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [isOpen])

  const handleSignOut = async () => {
    try {
      await signOut()
      sessionStorage.removeItem('wraply-checkout-customer')
      setSignOutError('')
      setIsOpen(false)
      navigate('/')
    } catch {
      setSignOutError('Sign out failed. Please try again.')
    }
  }

  return (
    <div className="account-menu desktop-action" ref={menuRef}>
      <button
        type="button"
        ref={triggerRef}
        className="account-menu-trigger"
        aria-label="Open account menu"
        aria-controls="account-menu-panel"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        <UserRound size={19} />
        <ChevronDown className="account-menu-chevron" size={12} />
      </button>

      {isOpen && (
        <div className="account-menu-popover" id="account-menu-panel" role="group" aria-label="Account options">
          <div className="account-menu-heading">
            <div className="account-menu-avatar" aria-hidden="true"><UserRound size={20} /></div>
            <div className="account-menu-heading-text">
              <span>My account</span>
              <strong>{loading ? 'Checking account...' : user ? user.full_name : 'Welcome to Wraply'}</strong>
              <small>{user ? user.email : 'A little more personal, just for you.'}</small>
            </div>
          </div>
          {(error || signOutError) && <p className="account-menu-error" role="alert">{signOutError || error}</p>}
          {!loading && !user && (
            <div className="account-menu-auth">
              <Link className="account-menu-signin" to="/signin" onClick={() => setIsOpen(false)}>Sign in</Link>
              <Link className="account-menu-signup" to="/signup" onClick={() => setIsOpen(false)}>Create account</Link>
            </div>
          )}
          <div className="account-menu-section-label">Explore your account</div>
          <Link className="account-menu-item" to="/profile" onClick={() => setIsOpen(false)}>
            <span className="account-menu-icon"><UserRound size={18} /></span>
            <span className="account-menu-item-text">
              <strong>Profile</strong>
              <small>View and edit your details</small>
            </span>
            <ArrowUpRight className="account-menu-arrow" size={16} aria-hidden="true" />
          </Link>
          <Link className="account-menu-item" to="/orders" onClick={() => setIsOpen(false)}>
            <span className="account-menu-icon"><PackageCheck size={18} /></span>
            <span className="account-menu-item-text">
              <strong>Your Orders</strong>
              <small>Track and review purchases</small>
            </span>
            <ArrowUpRight className="account-menu-arrow" size={16} aria-hidden="true" />
          </Link>
          {user && <Link className="account-menu-item" to="/admin/users" onClick={() => setIsOpen(false)}>
            <span className="account-menu-icon"><ShieldCheck size={18} /></span>
            <span className="account-menu-item-text"><strong>Administrator users</strong><small>Administrator access required</small></span>
            <ArrowUpRight className="account-menu-arrow" size={16} aria-hidden="true" />
          </Link>}
          {user && <button type="button" className="account-menu-item account-signout" onClick={handleSignOut}>
            <span className="account-menu-icon"><LogOut size={18} /></span>
            <span className="account-menu-item-text">
              <strong>Sign out</strong>
              <small>End this account session</small>
            </span>
          </button>}
        </div>
      )}
    </div>
  )
}
