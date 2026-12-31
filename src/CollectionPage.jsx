import React, { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ChevronDown,
  Gift,
  Heart,
  Menu,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { collectionCategories } from './collectionData'
import { getProducts } from './services/products'
import BrandLogo from './components/BrandLogo'
import { useCart } from './context/CartContext'
import { useFavorites } from './context/FavoritesContext'
import AccountMenu from './components/AccountMenu'

const formatPrice = (price) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(price)

export function CollectionHeader() {
  const [menuOpen, setMenuOpen] = useState(false)
  const { itemCount } = useCart()
  const { favoriteCount } = useFavorites()

  return (
    <>
      <div className="announcement collection-announcement">
        <span>Thoughtful gifts, made just for them</span>
        <span className="announcement-center">Free shipping on orders over ₹999</span>
        <span>Made with love in India</span>
      </div>
      <header className="site-header collection-header">
        <BrandLogo />
        <nav className={menuOpen ? 'nav-open' : ''}>
          <Link to="/">Home</Link>
          <a href="#catalogue" onClick={() => setMenuOpen(false)}>Shop</a>
          <Link to="/#stories">Gallery</Link>
          <Link to="/how-it-works" onClick={() => setMenuOpen(false)}>How it works</Link>
          <Link to="/profile" onClick={() => setMenuOpen(false)}>My account</Link>
          <Link to="/signin" onClick={() => setMenuOpen(false)}>Sign in</Link>
          <Link to="/admin/users" onClick={() => setMenuOpen(false)}>Administrator users</Link>
          <Link to="/orders" onClick={() => setMenuOpen(false)}>My orders</Link>
        </nav>
        <label className="collection-search">
          <Search size={16} />
          <input type="search" placeholder="Search products..." />
        </label>
        <div className="header-actions">
          <button
            className="favorite-button"
            aria-label={`Saved gifts with ${favoriteCount} items`}
          >
            <Heart size={19} fill={favoriteCount ? 'currentColor' : 'none'} />
            <span>{favoriteCount}</span>
          </button>
          <Link to="/cart" aria-label={`Shopping cart with ${itemCount} items`} className="bag-button">
            <ShoppingCart size={19} /><span>{itemCount}</span>
          </Link>
          <AccountMenu />
          <button
            className="menu-button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Toggle menu"
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </header>
    </>
  )
}

function CatalogueCard({ product }) {
  const { isFavorite, toggleFavorite } = useFavorites()
  const saved = isFavorite(product.id)

  return (
    <article className="catalogue-card">
      <div className="catalogue-image">
        <Link to={`/products/${product.id}`} aria-label={`View ${product.name}`}>
          <img src={product.image} alt={product.name} />
        </Link>
        {product.badge && <span>{product.badge}</span>}
        <button
          aria-label={`${saved ? 'Remove' : 'Save'} ${product.name}`}
          aria-pressed={saved}
          onClick={() => toggleFavorite({
            id: product.id,
            name: product.name,
            image: product.image,
            price: product.price,
          })}
        >
          <Heart size={17} fill={saved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="catalogue-card-copy">
        <span className="catalogue-category">{product.category}</span>
        <h3>{product.name}</h3>
        <p>{product.description}</p>
        <div className="catalogue-card-bottom">
          <div>
            <strong>{formatPrice(product.price)}</strong>
            <del>{formatPrice(product.oldPrice)}</del>
          </div>
          <span className="catalogue-rating">
            <Star size={12} fill="currentColor" /> {product.rating}
            <small>({product.reviews})</small>
          </span>
        </div>
      </div>
    </article>
  )
}

export default function CollectionPage() {
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [category, setCategory] = useState('All products')
  const [maxPrice, setMaxPrice] = useState(3000)
  const [sort, setSort] = useState('Featured')

  useEffect(() => {
    const controller = new AbortController()

    getProducts({ signal: controller.signal })
      .then((items) => {
        setProducts(items)
        setError('')
      })
      .catch((requestError) => {
        if (requestError.name !== 'AbortError') {
          setError(requestError.message)
        }
      })
      .finally(() => setLoading(false))

    return () => controller.abort()
  }, [])

  const visibleProducts = useMemo(() => {
    const filtered = products.filter(
      (product) =>
        (category === 'All products' || product.category === category) &&
        product.price <= maxPrice,
    )

    return [...filtered].sort((a, b) => {
      if (sort === 'Price: Low to high') return a.price - b.price
      if (sort === 'Price: High to low') return b.price - a.price
      if (sort === 'Top rated') return b.rating - a.rating
      return Number(Boolean(b.badge)) - Number(Boolean(a.badge))
    })
  }, [category, maxPrice, products, sort])

  return (
    <div className="collection-page">
      <CollectionHeader />
      <main className="collection-main" id="catalogue">
        <div className="collection-intro">
          <Link to="/" className="back-link"><ArrowLeft size={15} /> Back home</Link>
          <span className="eyebrow">Curated with intention</span>
          <h1>The Wraply Edit</h1>
          <p>Personal objects of meaning, selected for the stories only the two of you understand.</p>
        </div>

        <section className="filter-panel" aria-label="Product filters">
          <div className="filter-title">
            <SlidersHorizontal size={16} />
            <strong>Filter & sort</strong>
          </div>
          <div className="filter-chips" aria-label="Categories">
            {collectionCategories.map((item) => (
              <button
                key={item}
                className={category === item ? 'active' : ''}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="filter-controls">
            <label className="price-control">
              <span>Price up to <strong>{formatPrice(maxPrice)}</strong></span>
              <input
                type="range"
                min="300"
                max="3000"
                step="100"
                value={maxPrice}
                onChange={(event) => setMaxPrice(Number(event.target.value))}
              />
            </label>
            <label className="sort-control">
              <select value={sort} onChange={(event) => setSort(event.target.value)}>
                <option>Featured</option>
                <option>Top rated</option>
                <option>Price: Low to high</option>
                <option>Price: High to low</option>
              </select>
              <ChevronDown size={15} />
            </label>
          </div>
        </section>

        <div className="collection-results-head">
          <p>
            Showing <strong>{visibleProducts.length}</strong> of {products.length} products
          </p>
          {category !== 'All products' && (
            <button onClick={() => setCategory('All products')}>Clear category</button>
          )}
        </div>

        {loading ? (
          <section className="catalogue-grid" aria-label="Loading products">
            {Array.from({ length: 8 }, (_, index) => (
              <article className="catalogue-card catalogue-skeleton" key={index}>
                <div className="catalogue-image" />
                <div className="catalogue-card-copy">
                  <span />
                  <h3 />
                  <p />
                  <div />
                </div>
              </article>
            ))}
          </section>
        ) : error ? (
          <div className="empty-products" role="alert">
            <Gift size={36} />
            <h2>We couldn’t load the collection</h2>
            <p>{error}</p>
            <button onClick={() => window.location.reload()}>Try again</button>
          </div>
        ) : visibleProducts.length > 0 ? (
          <section className="catalogue-grid" aria-live="polite">
            {visibleProducts.map((product) => (
              <CatalogueCard product={product} key={product.name} />
            ))}
          </section>
        ) : (
          <div className="empty-products">
            <Gift size={36} />
            <h2>No gifts match these filters</h2>
            <p>Try increasing the price or choosing another collection.</p>
            <button onClick={() => { setCategory('All products'); setMaxPrice(3000) }}>
              Reset filters
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
