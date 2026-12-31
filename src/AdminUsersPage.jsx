import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { useAuth } from './context/AuthContext'

const emptyAdmin = { full_name: '', email: '', password: '', confirm: '' }
const emptyPassword = { current_password: '', new_password: '', confirm: '' }

async function adminRequest(path, payload) {
  const response = await fetch(`/api/admin/${path}`, payload === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await response.json()
  if (!response.ok) {
    const error = new Error(typeof body.detail === 'string' ? body.detail : 'Please check the details entered.')
    error.status = response.status
    throw error
  }
  return body
}

export default function AdminUsersPage() {
  const { user, loading, error: authError } = useAuth()
  const [admins, setAdmins] = useState([])
  const [values, setValues] = useState(emptyAdmin)
  const [password, setPassword] = useState(emptyPassword)
  const [access, setAccess] = useState('loading')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (loading) return undefined
    if (!user) {
      setAccess('signin')
      return undefined
    }
    let active = true
    adminRequest('users').then((result) => {
      if (active) {
        setAdmins(result.users)
        setAccess('allowed')
      }
    }).catch((err) => {
      if (active) {
        setAccess(err.status === 401 || err.status === 403 ? 'denied' : 'error')
        setError(err.message)
      }
    })
    return () => { active = false }
  }, [loading, user])

  const createAdmin = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    if (values.password !== values.confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      const { full_name, email, password: initialPassword } = values
      const created = await adminRequest('users', { full_name, email, password: initialPassword })
      setAdmins((current) => [...current, created])
      setValues(emptyAdmin)
      setMessage('Administrator created. Share the initial password securely and ask them to change it after signing in.')
    } catch (err) {
      setError(err.message || 'The administrator could not be created.')
    } finally {
      setBusy(false)
    }
  }

  const changePassword = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')
    if (password.new_password !== password.confirm) {
      setError('New passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await adminRequest('password', {
        current_password: password.current_password,
        new_password: password.new_password,
      })
      setPassword(emptyPassword)
      setMessage('Password updated. Your other sessions have been signed out.')
    } catch (err) {
      setError(err.message || 'The password could not be changed.')
    } finally {
      setBusy(false)
    }
  }

  const update = (setter) => (event) => {
    const { name, value } = event.target
    setter((current) => ({ ...current, [name]: value }))
  }

  return (
    <>
      <CollectionHeader />
      <main className="admin-users-main">
        <h1>Administrator users</h1>
        {(loading || access === 'loading') && <p>Checking administrator access...</p>}
        {!loading && access === 'signin' && (authError
          ? <p role="alert">{authError}</p>
          : <p>Please <Link to="/signin">sign in</Link> as an administrator.</p>)}
        {access === 'denied' && <p role="alert">This account does not have administrator access.</p>}
        {access === 'error' && <p role="alert">{error || 'Administrator access could not be checked.'}</p>}
        {access === 'allowed' && (
          <>
            <p>Administrators can manage orders, customer photos, handoffs and other administrator accounts.</p>
            {error && <p className="auth-error" role="alert">{error}</p>}
            {message && <p role="status">{message}</p>}
            <section className="admin-users-card">
              <h2>Create administrator</h2>
              <p>Use a new email address. Share the initial password securely; the new administrator should change it immediately.</p>
              <form className="auth-form" onSubmit={createAdmin}>
                <label>Full name<input name="full_name" value={values.full_name} onChange={update(setValues)} maxLength={100} required /></label>
                <label>Email address<input name="email" type="email" value={values.email} onChange={update(setValues)} maxLength={254} required /></label>
                <label>Initial password<input name="password" type="password" value={values.password} onChange={update(setValues)} minLength={12} maxLength={128} autoComplete="new-password" required /></label>
                <label>Confirm initial password<input name="confirm" type="password" value={values.confirm} onChange={update(setValues)} minLength={12} maxLength={128} autoComplete="new-password" required /></label>
                <button disabled={busy} type="submit">{busy ? 'Please wait...' : 'Create administrator'}</button>
              </form>
            </section>
            <section className="admin-users-card">
              <h2>Administrators</h2>
              <ul>{admins.map((admin) => <li key={admin.id}>{admin.full_name} — {admin.email}</li>)}</ul>
            </section>
            <section className="admin-users-card">
              <h2>Change your admin password</h2>
              <p>For email/password accounts only. Signing in with a provider is managed by that provider.</p>
              <form className="auth-form" onSubmit={changePassword}>
                <label>Current password<input name="current_password" type="password" value={password.current_password} onChange={update(setPassword)} autoComplete="current-password" maxLength={128} required /></label>
                <label>New password<input name="new_password" type="password" value={password.new_password} onChange={update(setPassword)} autoComplete="new-password" minLength={12} maxLength={128} required /></label>
                <label>Confirm new password<input name="confirm" type="password" value={password.confirm} onChange={update(setPassword)} autoComplete="new-password" minLength={12} maxLength={128} required /></label>
                <button disabled={busy} type="submit">Change password</button>
              </form>
            </section>
          </>
        )}
      </main>
    </>
  )
}
