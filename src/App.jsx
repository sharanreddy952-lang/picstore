import React, { useEffect, useState } from 'react'
import { Link, Route, Routes, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Gift,
  Heart,
  Menu,
  MessageCircle,
  PackageCheck,
  Search,
  Send,
  ShoppingCart,
  Sparkles,
  Star,
  WandSparkles,
  X,
} from 'lucide-react'
import CollectionPage from './CollectionPage'
import SiteFooter from './components/SiteFooter'
import ProductPage from './ProductPage'
import BrandLogo from './components/BrandLogo'
import FramesPage from './FramesPage'
import HowItWorksPage from './HowItWorksPage'
import CartPage from './CartPage'
import CheckoutPage from './CheckoutPage'
import PaymentPage from './PaymentPage'
import ProfilePage from './ProfilePage'
import OrderTrackingPage from './OrderTrackingPage'
import { useCart } from './context/CartContext'
import { useFavorites } from './context/FavoritesContext'
import AccountMenu from './components/AccountMenu'
import ChatWidget from './components/ChatWidget'
import AuthPage from './AuthPage'
import AdminUsersPage from './AdminUsersPage'

const categories = [
  { name: 'Birthday', slug: 'birthday', icon: '🎂', tone: '#fff0e6' },
  { name: 'Anniversary', slug: 'anniversary', icon: '💞', tone: '#fdeceb' },
  { name: 'For Her', slug: 'for-her', icon: '💐', tone: '#fff4e1' },
  { name: 'For Him', slug: 'for-him', icon: '🎁', tone: '#eaf4ed' },
  { name: 'Kids', slug: 'kids', icon: '🧸', tone: '#f0ecff' },
  { name: 'Home & Living', slug: 'home-living', icon: '🏡', tone: '#e9f5f4' },
  { name: 'Corporate', slug: 'corporate', icon: '✨', tone: '#f8efdf' },
  { name: 'Family Combos', slug: 'family', icon: '👨‍👩‍👧‍👦', tone: '#f6eee7' },
  { name: 'Friends Combos', slug: 'friends', icon: '🤝', tone: '#e9f3f7' },
  { name: 'Event Combos', slug: 'events', icon: '🎊', tone: '#f6eaf4' },
]

const products = [
  {
    name: 'Our Story Memory Book',
    category: 'PERSONALIZED KEEPSAKE',
    price: '₹1,499',
    oldPrice: '₹1,899',
    image:
      'https://images.unsplash.com/photo-1519682337058-a94d519337bc?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Cozy Celebration Box',
    category: 'CURATED HAMPER',
    price: '₹1,899',
    oldPrice: '₹2,299',
    image:
      'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Forever Rose & Note',
    category: 'ROMANTIC GIFT',
    price: '₹899',
    oldPrice: '₹1,199',
    image:
      'https://images.unsplash.com/photo-1518895949257-7621c3c786d7?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Executive Gift Set',
    category: 'PREMIUM COLLECTION',
    price: '₹2,499',
    oldPrice: '₹2,999',
    image:
      'https://images.unsplash.com/photo-1602173574767-37ac01994b2a?auto=format&fit=crop&w=800&q=85',
  },
]

const trending = [
  {
    name: 'Celestial Memory Lamp',
    category: 'PERSONALIZED',
    price: '₹1,299',
    image:
      'https://images.unsplash.com/photo-1542038382126-77ae2819338d?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'The Little Joy Box',
    category: 'BESTSELLER',
    price: '₹1,699',
    image:
      'https://images.unsplash.com/photo-1607083206968-13611e3d76db?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Instant Memory Camera',
    category: 'TRENDING',
    price: '₹4,299',
    image:
      'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Sky Blue Journal',
    category: 'NEW ARRIVAL',
    price: '₹749',
    image:
      'https://images.unsplash.com/photo-1517842645767-c639042777db?auto=format&fit=crop&w=800&q=85',
  },
]

const process = [
  {
    icon: Search,
    title: 'Discover',
    text: 'Browse ideas or tell us who you are celebrating.',
  },
  {
    icon: WandSparkles,
    title: 'Personalize',
    text: 'Add your photos, words and meaningful details.',
  },
  {
    icon: PackageCheck,
    title: 'We craft',
    text: 'Our makers carefully bring your gift to life.',
  },
  {
    icon: Gift,
    title: 'Joy delivered',
    text: 'Beautifully packed and delivered with love.',
  },
]

const portfolio = [
  {
    label: 'The art of wrapping',
    image:
      'https://images.unsplash.com/photo-1607344645866-009c320b63e0?auto=format&fit=crop&w=900&q=85',
    video:
      'https://videos.pexels.com/video-files/6274630/6274630-uhd_2732_1440_30fps.mp4',
  },
  {
    label: 'A birthday remembered',
    image:
      'https://images.unsplash.com/photo-1530103862676-de8c9debad1d?auto=format&fit=crop&w=900&q=85',
    video:
      'https://videos.pexels.com/video-files/7424514/7424514-uhd_2560_1440_30fps.mp4',
  },
  {
    label: 'Made by human hands',
    image:
      'https://images.unsplash.com/photo-1608755728617-aefab37d2edd?auto=format&fit=crop&w=900&q=85',
    video:
      'https://videos.pexels.com/video-files/34746859/14730093_1440_2560_30fps.mp4',
  },
]

function SectionHeader({ eyebrow, title, text }) {
  return (
    <div className="section-heading">
      <span className="eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  )
}

function ProductCard({ product }) {
  const { addItem, loading: cartLoading, busy: cartBusy, error: cartSyncError } = useCart()
  const [cartError, setCartError] = useState('')
  const { isFavorite, toggleFavorite } = useFavorites()
  const navigate = useNavigate()
  const productId = product.name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

  const addProduct = async () => {
    try {
      await addItem({
      cartId: `product-${product.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      id: product.name,
      name: product.name,
      image: product.image,
      price: Number(product.price.replace(/[^\d]/g, '')),
      quantity: 1,
      type: product.category,
      })
      setCartError('')
    } catch (error) {
      setCartError(error.message)
    }
  }

  const openProduct = () => navigate(`/products/${productId}`)
  const saved = isFavorite(productId)

  return (
    <article
      className="product-card"
      role="link"
      tabIndex={0}
      aria-label={`View ${product.name}`}
      onClick={openProduct}
      onKeyDown={(event) => {
        if (event.currentTarget === event.target && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          openProduct()
        }
      }}
    >
      <div className="product-image-wrap">
        <img src={product.image} alt={product.name} className="product-image" />
        <button
          className="heart-button"
          aria-label={`${saved ? 'Remove' : 'Save'} ${product.name}`}
          aria-pressed={saved}
          onClick={(event) => {
            event.stopPropagation()
            toggleFavorite({
              id: productId,
              name: product.name,
              image: product.image,
              price: Number(product.price.replace(/[^\d]/g, '')),
            })
          }}
        >
          <Heart size={17} fill={saved ? 'currentColor' : 'none'} />
        </button>
        <span className="product-badge">Bestseller</span>
      </div>
      <div className="product-copy">
        <span className="product-category">{product.category}</span>
        <h3>{product.name}</h3>
        <div className="rating">
          <Star size={13} fill="currentColor" /> 4.9 <span>(120+)</span>
        </div>
        <div className="product-bottom">
          <p className="price">
            {product.price} <del>{product.oldPrice}</del>
          </p>
          <button
            disabled={cartLoading || cartBusy || Boolean(cartSyncError)}
            onClick={(event) => {
              event.stopPropagation()
              addProduct()
            }}
            aria-label={`Add ${product.name} to cart`}
          >
            <ShoppingCart size={16} />
          </button>
        </div>
        {cartError && <p role="alert">{cartError}</p>}
      </div>
    </article>
  )
}

function ChatPlaceholder({ isOpen, onToggle }) {
  return (
    <div className={`chat-widget ${isOpen ? 'is-open' : ''}`}>
      {isOpen && (
        <div className="chat-panel">
          <div className="chat-head">
            <div className="chat-avatar">
              <Bot size={20} />
              <i />
            </div>
            <div>
              <strong>Wraply Gift Guide</strong>
              <span>AI concierge · Coming soon</span>
            </div>
          </div>
          <div className="chat-body">
            <div className="bot-message">
              <Sparkles size={16} />
              <p>
                Hi! Soon I’ll help you find the perfect personalized gift in
                just a few questions.
              </p>
            </div>
            <div className="chat-suggestions">
              <button>Gift for a birthday</button>
              <button>Something under ₹1,500</button>
            </div>
          </div>
          <div className="chat-input">
            <input disabled placeholder="AI gift assistant coming soon..." />
            <button disabled aria-label="Send message">
              <Send size={17} />
            </button>
          </div>
        </div>
      )}
      <button className="chat-trigger" onClick={onToggle} aria-label="Open AI gift guide">
        {isOpen ? <X size={22} /> : <MessageCircle size={23} />}
        {!isOpen && <span>Ask our gift guide</span>}
      </button>
    </div>
  )
}

function HomePage() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [activeSlide, setActiveSlide] = useState(0)
  const { itemCount } = useCart()
  const { favoriteCount } = useFavorites()

  useEffect(() => {
    const timer = window.setInterval(
      () => setActiveSlide((current) => (current + 1) % 3),
      5000,
    )
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="site-shell">
      <div className="announcement">
        <span>Thoughtful gifts, made just for them</span>
        <span className="announcement-center">
          Free shipping on orders over ₹999
        </span>
        <span>Made with love in India</span>
      </div>

      <header className="site-header">
        <BrandLogo />
        <nav className={menuOpen ? 'nav-open' : ''}>
          <a href="#shop" onClick={() => setMenuOpen(false)}>Shop gifts</a>
          <a href="#trending" onClick={() => setMenuOpen(false)}>Trending</a>
          <Link to="/how-it-works" onClick={() => setMenuOpen(false)}>How it works</Link>
          <a href="#stories" onClick={() => setMenuOpen(false)}>Our stories</a>
          <Link to="/profile" onClick={() => setMenuOpen(false)}>My account</Link>
          <Link to="/signin" onClick={() => setMenuOpen(false)}>Sign in</Link>
          <Link to="/admin/users" onClick={() => setMenuOpen(false)}>Administrator users</Link>
          <Link to="/orders" onClick={() => setMenuOpen(false)}>My orders</Link>
        </nav>
        <div className="header-actions">
          <button aria-label="Search">
            <Search size={19} />
          </button>
          <AccountMenu />
          <button
            className="favorite-button"
            aria-label={`Saved gifts with ${favoriteCount} items`}
          >
            <Heart size={19} fill={favoriteCount ? 'currentColor' : 'none'} />
            <span>{favoriteCount}</span>
          </button>
          <Link to="/cart" aria-label={`Shopping cart with ${itemCount} items`} className="bag-button">
            <ShoppingCart size={19} />
            <span>{itemCount}</span>
          </Link>
          <button
            className="menu-button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Toggle menu"
          >
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
        </div>
      </header>

      <main>
        <section className="hero" id="home">
          <div className="hero-shape shape-one" />
          <div className="hero-shape shape-two" />
          <div className="hero-content">
            <span className="eyebrow">
              <Sparkles size={14} /> The art of meaningful giving
            </span>
            <h1>
              Some gifts are opened.
              <br />
              <em>The best are felt.</em>
            </h1>
            <p>
              Thoughtfully composed, beautifully personal, and made to become
              part of their story long after the ribbon is untied.
            </p>
            <div className="hero-actions">
              <Link className="button primary" to="/collections">
                Explore collection <ArrowRight size={17} />
              </Link>
              <Link className="button secondary" to="/how-it-works">
                How it works
              </Link>
            </div>
            <div className="trust-row">
              <div className="avatar-stack">
                <span>R</span><span>A</span><span>M</span>
              </div>
              <div>
                <div className="rating">
                  <Star size={13} fill="currentColor" />
                  <Star size={13} fill="currentColor" />
                  <Star size={13} fill="currentColor" />
                  <Star size={13} fill="currentColor" />
                  <Star size={13} fill="currentColor" />
                </div>
                <small>Trusted with 10,000+ meaningful moments</small>
              </div>
            </div>
          </div>

          <div className="hero-gallery">
            <div className="hero-photo hero-photo-main">
              <img
                src="https://images.unsplash.com/photo-1607344645866-009c320b63e0?auto=format&fit=crop&w=1000&q=90"
                alt="A beautifully wrapped gift"
              />
            </div>
            <div className="hero-photo hero-photo-small">
              <img
                src="https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=600&q=90"
                alt="Curated gift box"
              />
            </div>
            <div className="hero-note">
              <Heart size={17} fill="currentColor" />
              <span>Designed for <strong>the way they feel</strong></span>
            </div>
          </div>
        </section>

        <section className="categories" aria-label="Gift categories">
          <div className="categories-title">
            <span className="eyebrow">Begin with their story</span>
            <h2>Choose the feeling</h2>
          </div>
          <div className="category-row">
            {categories.map((category) => (
              <Link to={`/frames/${category.slug}`} className="category-item" key={category.name}>
                <span style={{ backgroundColor: category.tone }}>
                  {category.icon}
                </span>
                {category.name}
              </Link>
            ))}
          </div>
        </section>

        <section className="products section" id="shop">
          <SectionHeader
            eyebrow="The signature edit"
            title="Keepsakes made for the heart"
            text="Considered pieces for the people who make ordinary days unforgettable."
          />
          <div className="product-grid">
            {products.map((product) => (
              <ProductCard product={product} key={product.name} />
            ))}
          </div>
          <Link className="button primary section-button" to="/collections">
            Explore collection <ArrowRight size={17} />
          </Link>
        </section>

        <section className="story-banner" id="stories">
          <div className="story-image">
            <img
              src="https://images.unsplash.com/photo-1513159446162-54eb8bdaa79b?auto=format&fit=crop&w=1200&q=85"
              alt="Friends celebrating a special moment"
            />
          </div>
          <div className="story-copy">
            <span className="eyebrow">Where meaning takes form</span>
            <h2>A moment passes. The meaning stays.</h2>
            <p>
              Every piece begins with someone worth celebrating. We shape the
              details, memories, and quiet meaning into something they can hold.
            </p>
            <a href="#process">
              Discover our craft <ArrowRight size={16} />
            </a>
          </div>
        </section>

        <section className="editorial-quote" aria-label="Wraply philosophy">
          <span className="quote-ornament"><Sparkles size={18} /></span>
          <blockquote>
            “A remarkable gift does not simply mark the day—
            <em>it gives the feeling somewhere to live.</em>”
          </blockquote>
          <span className="quote-signature">The Wraply philosophy</span>
        </section>

        <section className="products trending section" id="trending">
          <SectionHeader
            eyebrow="Objects of affection"
            title="Beautifully chosen, deeply remembered"
            text="The pieces people are choosing when words alone are not quite enough."
          />
          <div className="product-grid">
            {trending.map((product) => (
              <ProductCard product={product} key={product.name} />
            ))}
          </div>
        </section>

        <section className="process section" id="process">
          <SectionHeader
            eyebrow="Our considered process"
            title="From first thought to final bow"
            text="Personal gifting should feel effortless. Every careful step remains ours."
          />
          <div className="process-grid">
            {process.map((step, index) => {
              const Icon = step.icon
              return (
                <article key={step.title} className="process-step">
                  <span className="step-number">0{index + 1}</span>
                  <div className="process-icon"><Icon size={23} /></div>
                  <h3>{step.title}</h3>
                  <p>{step.text}</p>
                </article>
              )
            })}
          </div>
        </section>

        <section className="satisfaction">
          <div className="satisfaction-copy">
            <span className="eyebrow">The standard we keep</span>
            <h2>Almost perfect is not personal enough.</h2>
            <p>
              Every detail should feel intentional, every finish considered,
              and every unboxing worthy of the person behind it.
            </p>
            <ul>
              <li><Check size={15} /> Preview before we make it</li>
              <li><Check size={15} /> Carefully checked by real people</li>
              <li><Check size={15} /> Made right, or made right again</li>
            </ul>
            <a href="#shop" className="button primary">
              Discover our promise <ArrowRight size={16} />
            </a>
          </div>
          <div className="satisfaction-art">
            <div className="quote-card">
              <div className="rating">
                <Star size={14} fill="currentColor" />
                <Star size={14} fill="currentColor" />
                <Star size={14} fill="currentColor" />
                <Star size={14} fill="currentColor" />
                <Star size={14} fill="currentColor" />
              </div>
              <p>“For a moment, the room went quiet—then came the happiest tears.”</p>
              <strong>— Ananya, Bengaluru</strong>
            </div>
            <div className="gift-illustration">
              <Gift size={84} strokeWidth={1.25} />
              <Sparkles size={24} />
            </div>
          </div>
        </section>

        <section className="portfolio section">
          <SectionHeader
            eyebrow="The memory journal"
            title="Real stories, beautifully wrapped"
            text="A glimpse into the reveals, reactions, and quiet details that made them unforgettable."
          />
          <div className="portfolio-grid">
            {portfolio.map((item, index) => (
              <article className="portfolio-card" key={item.label}>
                <video
                  controls
                  playsInline
                  preload="metadata"
                  poster={item.image}
                  aria-label={`${item.label} video`}
                >
                  <source src={item.video} type="video/mp4" />
                  Your browser does not support HTML video.
                </video>
                <div className="portfolio-overlay">
                  <span>0{index + 1}</span>
                  <h3>{item.label}</h3>
                </div>
              </article>
            ))}
          </div>
          <div className="slider-controls">
            <button
              onClick={() => setActiveSlide((activeSlide + 2) % 3)}
              aria-label="Previous story"
            >
              <ChevronLeft size={18} />
            </button>
            {[0, 1, 2].map((slide) => (
              <button
                className={`dot ${activeSlide === slide ? 'active' : ''}`}
                key={slide}
                onClick={() => setActiveSlide(slide)}
                aria-label={`Show story ${slide + 1}`}
              />
            ))}
            <button
              onClick={() => setActiveSlide((activeSlide + 1) % 3)}
              aria-label="Next story"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </section>

        <section className="newsletter">
          <div>
            <span className="eyebrow">Notes worth keeping</span>
            <h2>Stay close to life’s beautiful reasons.</h2>
          </div>
          <form onSubmit={(event) => event.preventDefault()}>
            <input type="email" placeholder="Your email address" aria-label="Email address" />
            <button type="submit">Join the list <ArrowRight size={16} /></button>
          </form>
        </section>
      </main>

      <ChatPlaceholder isOpen={chatOpen} onToggle={() => setChatOpen((open) => !open)} />
    </div>
  )
}

function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/collections" element={<CollectionPage />} />
        <Route path="/products/:productId" element={<ProductPage />} />
        <Route path="/frames/:category" element={<FramesPage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/cart" element={<CartPage />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/payment" element={<PaymentPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/signin" element={<AuthPage />} />
        <Route path="/signup" element={<AuthPage signup />} />
        <Route path="/admin/users" element={<AdminUsersPage />} />
        <Route path="/orders" element={<OrderTrackingPage />} />
      </Routes>
      <SiteFooter />
      <ChatWidget />
    </>
  )
}

export default App
