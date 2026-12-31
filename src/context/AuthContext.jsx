import React, { createContext, useContext, useEffect, useState } from 'react'

const AuthContext = createContext(null)

async function request(path, payload) {
  const response = await fetch(`/api/auth/${path}`, payload === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await response.json()
  if (!response.ok) {
    throw new Error(typeof body.detail === 'string' ? body.detail : 'Please check the details and try again.')
  }
  return body
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    request('me').then((result) => {
      if (active) setUser(result.user)
    }).catch(() => {
      if (active) setError('Account status could not be loaded. Please refresh the page.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  const authenticate = async (path, values) => {
    const result = await request(path, values)
    setUser(result)
    setError('')
  }

  const signOut = async () => {
    await request('signout', {})
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, loading, error, authenticate, signOut }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
