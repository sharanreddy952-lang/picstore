import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'

const FavoritesContext = createContext(null)
const STORAGE_KEY = 'wraply-saved-products'

const loadFavorites = () => {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (!saved) return []
  const parsed = JSON.parse(saved)
  return Array.isArray(parsed) ? parsed : []
}

export function FavoritesProvider({ children }) {
  const [favorites, setFavorites] = useState(loadFavorites)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites))
  }, [favorites])

  const value = useMemo(() => ({
    favorites,
    favoriteCount: favorites.length,
    isFavorite(productId) {
      return favorites.some((product) => product.id === productId)
    },
    toggleFavorite(product) {
      setFavorites((current) =>
        current.some((item) => item.id === product.id)
          ? current.filter((item) => item.id !== product.id)
          : [...current, product],
      )
    },
  }), [favorites])

  return <FavoritesContext.Provider value={value}>{children}</FavoritesContext.Provider>
}

export function useFavorites() {
  const favorites = useContext(FavoritesContext)
  if (!favorites) throw new Error('useFavorites must be used inside FavoritesProvider')
  return favorites
}
