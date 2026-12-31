import React, { useState } from 'react'
import {
  CalendarDays,
  Edit3,
  Heart,
  Mail,
  MapPin,
  PackageCheck,
  Phone,
  Plus,
  Save,
  ShoppingCart,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { useCart } from './context/CartContext'
import { useFavorites } from './context/FavoritesContext'

const PROFILE_STORAGE_KEY = 'wraply-profile'
const ADDRESS_STORAGE_KEY = 'wraply-addresses'
const emptyProfile = {
  fullName: '',
  email: '',
  phone: '',
  dateOfBirth: '',
  gender: '',
}

const emptyAddress = {
  label: '',
  customLabel: '',
  name: '',
  phone: '',
  email: '',
  address: '',
  city: '',
  state: '',
  postalCode: '',
  note: '',
}

const loadProfile = () => {
  const stored = localStorage.getItem(PROFILE_STORAGE_KEY)
  if (!stored) return emptyProfile
  const parsed = JSON.parse(stored)
  return { ...emptyProfile, ...parsed }
}

const loadAddresses = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(ADDRESS_STORAGE_KEY))
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const displayValue = (value) => value || 'Not added'

export default function ProfilePage() {
  const [profile, setProfile] = useState(loadProfile)
  const [draft, setDraft] = useState(profile)
  const [isEditing, setIsEditing] = useState(false)
  const [message, setMessage] = useState('')
  const [addresses, setAddresses] = useState(loadAddresses)
  const [isAddingAddress, setIsAddingAddress] = useState(false)
  const [addressDraft, setAddressDraft] = useState(emptyAddress)
  const [addressMessage, setAddressMessage] = useState('')
  const { itemCount } = useCart()
  const { favoriteCount } = useFavorites()

  const initials = profile.fullName
    ? profile.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
    : 'W'

  const updateDraft = (event) => {
    const { name, value } = event.target
    setDraft((current) => ({ ...current, [name]: value }))
  }

  const startEditing = () => {
    setDraft(profile)
    setMessage('')
    setIsEditing(true)
  }

  const cancelEditing = () => {
    setDraft(profile)
    setMessage('')
    setIsEditing(false)
  }

  const saveProfile = (event) => {
    event.preventDefault()
    const nextProfile = {
      ...draft,
      fullName: draft.fullName.trim(),
      email: draft.email.trim(),
      phone: draft.phone.trim(),
    }

    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile))
    setProfile(nextProfile)
    setDraft(nextProfile)
    setIsEditing(false)
    setMessage('Your profile has been updated.')
  }

  const startAddingAddress = () => {
    setAddressDraft({
      ...emptyAddress,
      name: profile.fullName,
      email: profile.email,
      phone: profile.phone,
    })
    setAddressMessage('')
    setIsAddingAddress(true)
  }

  const updateAddressDraft = (event) => {
    const { name, value } = event.target
    setAddressDraft((current) => ({ ...current, [name]: value }))
    setAddressMessage('')
  }

  const saveAddress = (event) => {
    event.preventDefault()
    const address = Object.fromEntries(
      Object.entries(addressDraft).map(([key, value]) => [key, value.trim()]),
    )

    if (address.label === 'Other' && !address.customLabel) {
      setAddressMessage('Enter a name for the custom address label.')
      return
    }

    const { customLabel, ...addressFields } = address
    const savedAddress = {
      ...addressFields,
      label: address.label === 'Other' ? customLabel : address.label,
      id: `address-${Date.now()}`,
    }
    const nextAddresses = [...addresses, savedAddress]

    try {
      localStorage.setItem(ADDRESS_STORAGE_KEY, JSON.stringify(nextAddresses))
    } catch {
      setAddressMessage('This address could not be saved. Please try again.')
      return
    }

    setAddresses(nextAddresses)
    setAddressDraft(emptyAddress)
    setIsAddingAddress(false)
    setAddressMessage('Address added successfully.')
  }

  const deleteAddress = (addressId) => {
    const nextAddresses = addresses.filter((address) => address.id !== addressId)
    try {
      localStorage.setItem(ADDRESS_STORAGE_KEY, JSON.stringify(nextAddresses))
    } catch {
      setAddressMessage('This address could not be removed. Please try again.')
      return
    }
    setAddresses(nextAddresses)
    setAddressMessage('Address removed.')
  }

  return (
    <div className="profile-page">
      <CollectionHeader />
      <main className="profile-main">
        <div className="profile-heading">
          <div>
            <span className="eyebrow">My account</span>
            <h1>Your personal details</h1>
            <p>These details and saved addresses stay in this browser; they are not synced with your account.</p>
          </div>
          {!isEditing && (
            <button type="button" className="profile-edit-button" onClick={startEditing}>
              <Edit3 size={17} /> Edit profile
            </button>
          )}
        </div>

        <div className="profile-layout">
          <aside className="profile-summary-card">
            <div className="profile-avatar" aria-hidden="true">{initials}</div>
            <h2>{profile.fullName || 'Welcome to Wraply'}</h2>
            <p>{profile.email || 'Add your details to personalize your account.'}</p>
            <div className="profile-stats">
              <Link to="/collections">
                <Heart size={20} />
                <strong>{favoriteCount}</strong>
                <span>Saved gifts</span>
              </Link>
              <Link to="/cart">
                <ShoppingCart size={20} />
                <strong>{itemCount}</strong>
                <span>Cart items</span>
              </Link>
              <Link to="/orders" className="profile-orders-link">
                <PackageCheck size={20} />
                <strong>4</strong>
                <span>My orders</span>
              </Link>
            </div>
          </aside>

          <section className="profile-details-card">
            <div className="profile-card-heading">
              <div>
                <span>Account information</span>
                <h2>{isEditing ? 'Edit your details' : 'Profile details'}</h2>
              </div>
              <UserRound size={25} />
            </div>

            {message && <p className="profile-success" role="status">{message}</p>}

            {isEditing ? (
              <form className="profile-form" onSubmit={saveProfile}>
                <label className="profile-field-wide">
                  <span>Full name</span>
                  <input
                    type="text"
                    name="fullName"
                    value={draft.fullName}
                    onChange={updateDraft}
                    placeholder="Enter your full name"
                    autoComplete="name"
                    required
                  />
                </label>
                <label>
                  <span>Email address</span>
                  <input
                    type="email"
                    name="email"
                    value={draft.email}
                    onChange={updateDraft}
                    placeholder="you@example.com"
                    autoComplete="email"
                    required
                  />
                </label>
                <label>
                  <span>Mobile number</span>
                  <input
                    type="tel"
                    name="phone"
                    value={draft.phone}
                    onChange={updateDraft}
                    placeholder="10-digit mobile number"
                    pattern="[0-9]{10}"
                    inputMode="numeric"
                    autoComplete="tel"
                    required
                  />
                </label>
                <label>
                  <span>Date of birth</span>
                  <input
                    type="date"
                    name="dateOfBirth"
                    value={draft.dateOfBirth}
                    onChange={updateDraft}
                    max={new Date().toISOString().split('T')[0]}
                  />
                </label>
                <label>
                  <span>Gender</span>
                  <select name="gender" value={draft.gender} onChange={updateDraft}>
                    <option value="">Prefer not to say</option>
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Non-binary">Non-binary</option>
                  </select>
                </label>
                <div className="profile-form-actions profile-field-wide">
                  <button type="button" className="profile-cancel-button" onClick={cancelEditing}>
                    <X size={17} /> Cancel
                  </button>
                  <button type="submit" className="profile-save-button">
                    <Save size={17} /> Save changes
                  </button>
                </div>
              </form>
            ) : (
              <dl className="profile-detail-list">
                <div>
                  <dt><UserRound size={18} /> Full name</dt>
                  <dd>{displayValue(profile.fullName)}</dd>
                </div>
                <div>
                  <dt><Mail size={18} /> Email address</dt>
                  <dd>{displayValue(profile.email)}</dd>
                </div>
                <div>
                  <dt><Phone size={18} /> Mobile number</dt>
                  <dd>{displayValue(profile.phone)}</dd>
                </div>
                <div>
                  <dt><CalendarDays size={18} /> Date of birth</dt>
                  <dd>{displayValue(profile.dateOfBirth)}</dd>
                </div>
                <div>
                  <dt><UserRound size={18} /> Gender</dt>
                  <dd>{displayValue(profile.gender)}</dd>
                </div>
              </dl>
            )}
          </section>
        </div>

        <section className="profile-address-card">
          <div className="profile-address-heading">
            <div>
              <span className="eyebrow">Delivery address book</span>
              <h2>Saved addresses</h2>
              <p>Addresses added here will be available to select during checkout.</p>
            </div>
            {!isAddingAddress && (
              <button type="button" className="profile-edit-button" onClick={startAddingAddress}>
                <Plus size={17} /> Add new address
              </button>
            )}
          </div>

          {addressMessage && (
            <p
              className={addressMessage.includes('could not') || addressMessage.startsWith('Enter') ? 'profile-error' : 'profile-success'}
              role="status"
            >
              {addressMessage}
            </p>
          )}

          {addresses.length > 0 && (
            <div className="profile-address-grid">
              {addresses.map((address) => (
                <article className="profile-address-item" key={address.id}>
                  <div className="profile-address-label">
                    <MapPin size={17} />
                    <strong>{address.label}</strong>
                  </div>
                  <h3>{address.name}</h3>
                  <p>{address.address}</p>
                  <p>{address.city}, {address.state} - {address.postalCode}</p>
                  <p>{address.phone}</p>
                  <p>{address.email}</p>
                  {address.note && <small>Note: {address.note}</small>}
                  <button
                    type="button"
                    className="profile-address-delete"
                    onClick={() => deleteAddress(address.id)}
                    aria-label={`Remove ${address.label} address`}
                  >
                    <Trash2 size={16} /> Remove
                  </button>
                </article>
              ))}
            </div>
          )}

          {!isAddingAddress && addresses.length === 0 && (
            <div className="profile-address-empty">
              <MapPin size={27} />
              <h3>No saved addresses yet</h3>
              <p>Add an address now to make checkout faster.</p>
            </div>
          )}

          {isAddingAddress && (
            <form className="profile-address-form" onSubmit={saveAddress}>
              <div className="profile-address-form-title">
                <div>
                  <strong>Add a delivery address</strong>
                  <span>All fields except the delivery note are required.</span>
                </div>
                <button type="button" onClick={() => {
                  setIsAddingAddress(false)
                  setAddressMessage('')
                }}>
                  Cancel
                </button>
              </div>

              <label>
                <span>Address label</span>
                <select name="label" value={addressDraft.label} onChange={updateAddressDraft} required>
                  <option value="">Select a label</option>
                  <option value="Home">Home</option>
                  <option value="Office">Office</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              {addressDraft.label === 'Other' && (
                <label>
                  <span>Custom address label</span>
                  <input
                    name="customLabel"
                    value={addressDraft.customLabel}
                    onChange={updateAddressDraft}
                    placeholder="Parents, Friend, Studio"
                    required
                  />
                </label>
              )}
              <label>
                <span>Full name</span>
                <input name="name" value={addressDraft.name} onChange={updateAddressDraft} autoComplete="name" required />
              </label>
              <label>
                <span>Mobile number</span>
                <input
                  type="tel"
                  name="phone"
                  value={addressDraft.phone}
                  onChange={updateAddressDraft}
                  pattern="[0-9+\-\s]{10,15}"
                  autoComplete="tel"
                  required
                />
              </label>
              <label>
                <span>Email address</span>
                <input type="email" name="email" value={addressDraft.email} onChange={updateAddressDraft} autoComplete="email" required />
              </label>
              <label className="profile-address-wide">
                <span>Street address</span>
                <input name="address" value={addressDraft.address} onChange={updateAddressDraft} autoComplete="street-address" required />
              </label>
              <label>
                <span>City</span>
                <input name="city" value={addressDraft.city} onChange={updateAddressDraft} autoComplete="address-level2" required />
              </label>
              <label>
                <span>State</span>
                <input name="state" value={addressDraft.state} onChange={updateAddressDraft} autoComplete="address-level1" required />
              </label>
              <label>
                <span>PIN code</span>
                <input
                  name="postalCode"
                  value={addressDraft.postalCode}
                  onChange={updateAddressDraft}
                  pattern="[0-9]{6}"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  required
                />
              </label>
              <label>
                <span>Delivery note <small>(optional)</small></span>
                <input name="note" value={addressDraft.note} onChange={updateAddressDraft} placeholder="Landmark or delivery instructions" />
              </label>
              <div className="profile-address-actions profile-address-wide">
                <button type="submit" className="profile-save-button">
                  <Save size={17} /> Save address
                </button>
              </div>
            </form>
          )}
        </section>
      </main>
    </div>
  )
}
