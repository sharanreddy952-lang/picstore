import React, { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { useAuth } from './context/AuthContext'

export default function AuthPage({ signup = false }) {
  const [values, setValues] = useState({ full_name: '', email: '', password: '', confirm: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { authenticate } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const providerError = new URLSearchParams(location.search).get('error')

  const change = (event) => {
    setValues({ ...values, [event.target.name]: event.target.value })
    setError('')
  }

  const submit = async (event) => {
    event.preventDefault()
    if (signup && values.password !== values.confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const { email, password, full_name } = values
      await authenticate(signup ? 'signup' : 'signin', signup ? { email, password, full_name } : { email, password })
      navigate('/profile')
    } catch (err) {
      setError(err.message || 'Sign-in is unavailable. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <CollectionHeader />
      <main className="auth-main">
        <section className="auth-card">
          <span className="eyebrow">A little more personal</span>
          <h1>{signup ? 'Create your account' : 'Welcome back'}</h1>
          <p>{signup ? 'Join Wraply for more thoughtful gifting.' : 'Sign in to your Wraply account.'}</p>
          {(error || providerError) && (
            <p className="auth-error" role="alert">{error || (providerError === 'not-configured'
              ? 'This sign-in provider has not been configured yet.'
              : 'Provider sign-in failed. Please try again.')}</p>
          )}
          <div className="auth-providers">
            <a href="/api/auth/google/start">Continue with Google</a>
            <a href="/api/auth/microsoft/start">Continue with Microsoft</a>
          </div>
          <div className="auth-divider"><span>or use email</span></div>
          <form className="auth-form" onSubmit={submit}>
            {signup && (
              <label>Full name
                <input name="full_name" value={values.full_name} onChange={change} maxLength={100} autoComplete="name" required />
              </label>
            )}
            <label>Email address
              <input name="email" type="email" value={values.email} onChange={change} maxLength={254} autoComplete="email" required />
            </label>
            <label>Password
              <input name="password" type="password" value={values.password} onChange={change} minLength={8} maxLength={128}
                autoComplete={signup ? 'new-password' : 'current-password'} required />
            </label>
            {signup && (
              <label>Confirm password
                <input name="confirm" type="password" value={values.confirm} onChange={change} minLength={8} maxLength={128}
                  autoComplete="new-password" required />
              </label>
            )}
            <button type="submit" disabled={busy}>{busy ? 'Please wait...' : signup ? 'Create account' : 'Sign in'}</button>
          </form>
          <p className="auth-switch">
            {signup ? 'Already have an account? ' : 'New to Wraply? '}
            <Link to={signup ? '/signin' : '/signup'}>{signup ? 'Sign in' : 'Create an account'}</Link>
          </p>
          <p className="auth-note">You can continue browsing and checking out as a guest.</p>
        </section>
      </main>
    </>
  )
}
