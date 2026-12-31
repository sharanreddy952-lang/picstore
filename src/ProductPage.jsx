import React, { useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Heart,
  Minus,
  PackageCheck,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Star,
  Truck,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'
import { getProduct, getProducts } from './services/products'
import { useCart } from './context/CartContext'
import CartAddedDialog from './components/CartAddedDialog'
import { useFavorites } from './context/FavoritesContext'
import PhotoBuilder from './components/PhotoBuilder'

const formatPrice = (price) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(price)

function RelatedProduct({ product }) {
  return (
    <Link className="related-card" to={`/products/${product.id}`}>
      <img src={product.image} alt={product.name} />
      <div>
        <h3>{product.name}</h3>
        <span>{formatPrice(product.price)}</span>
        <small><Star size={11} fill="currentColor" /> {product.rating}</small>
      </div>
    </Link>
  )
}

export default function ProductPage() {
  const { productId } = useParams()
  const navigate = useNavigate()
  const [product, setProduct] = useState(null)
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedImage, setSelectedImage] = useState(0)
  const [variant, setVariant] = useState('Classic')
  const [quantity, setQuantity] = useState(1)
  const [name, setName] = useState('')
  const [fileNames, setFileNames] = useState([])
  const [uploadIds, setUploadIds] = useState([])
  const [selectedDesign, setSelectedDesign] = useState(null)
  const [cartDialogOpen, setCartDialogOpen] = useState(false)
  const [secondaryMessage, setSecondaryMessage] = useState(null)
  const { addItem, loading: cartLoading, busy: cartBusy, error: cartSyncError } = useCart()
  const { isFavorite, toggleFavorite } = useFavorites()
  const isSaved = product ? isFavorite(product.id) : false

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setSelectedImage(0)
    setSelectedDesign(null)

    Promise.all([
      getProduct(productId, { signal: controller.signal }),
      getProducts({ signal: controller.signal }),
    ])
      .then(([selectedProduct, allProducts]) => {
        setProduct(selectedProduct)
        setProducts(allProducts)
      })
      .catch((requestError) => {
        if (requestError.name !== 'AbortError') setError(requestError.message)
      })
      .finally(() => setLoading(false))

    return () => controller.abort()
  }, [productId])

  const gallery = useMemo(() => {
    if (!product) return []
    const complementary = products
      .filter((item) => item.id !== product.id)
      .slice(0, 4)
      .map((item) => item.image)
    return [product.image, ...complementary]
  }, [product, products])

  const related = useMemo(
    () =>
      products
        .filter((item) => item.id !== product?.id)
        .sort((a, b) => Number(b.category === product?.category) - Number(a.category === product?.category))
        .slice(0, 4),
    [product, products],
  )

  const createCartItem = (design = selectedDesign, preview = null) => ({
      cartId: `product-${product.id}-${variant}-${design?.id || 'original'}-${uploadIds.map((id) => id.slice(-4)).join('')}`,
      id: product.id,
      name: product.name,
      image: preview?.image || preview?.photos[0] || product.image,
      price: product.price,
      quantity,
      type: 'Personalized gift',
      details: `${variant}${name ? ` · For ${name}` : ''} · ${fileNames.length} photos${design ? ` · Design: ${design.name}` : ''}`,
      uploads: uploadIds,
      design_id: design?.id || null,
      designPreview: preview,
    })

  const checkoutDesign = async (design, preview) => {
    if (!design) {
      setSelectedDesign(null)
      return
    }
    if (fileNames.length < 2 || uploadIds.length !== fileNames.length) {
      throw new Error('Finish uploading both photos before continuing to checkout.')
    }
    await addItem(createCartItem(design, preview))
    setSelectedDesign(design)
    navigate('/checkout')
  }

  const addProductToCart = async () => {
    if (fileNames.length < 2) {
      setSecondaryMessage({ type: 'error', text: 'Add both photos before adding this personalized gift to your cart.' })
      return
    }
    try {
      await addItem(createCartItem())
      setSecondaryMessage(null)
      setCartDialogOpen(true)
    } catch (error) {
      setSecondaryMessage({ type: 'error', text: error.message })
    }
  }

  const buyProductNow = async () => {
    if (fileNames.length < 2) {
      setSecondaryMessage({ type: 'error', text: 'Add both photos before continuing to checkout.' })
      return
    }
    try {
      await addItem(createCartItem())
      setSecondaryMessage(null)
      navigate('/checkout')
    } catch (error) {
      setSecondaryMessage({ type: 'error', text: error.message })
    }
  }

  const toggleSavedProduct = () => {
    const alreadySaved = isSaved
    toggleFavorite({
      id: product.id,
      name: product.name,
      image: product.image,
      price: product.price,
    })
    setSecondaryMessage({
      type: 'success',
      text: alreadySaved ? 'Removed from your saved gifts.' : 'Saved for later.',
    })
  }

  const shareProduct = async () => {
    const shareData = {
      title: product.name,
      text: `Take a look at ${product.name} from Wraply.`,
      url: window.location.href,
    }

    if (navigator.share) {
      try {
        await navigator.share(shareData)
        setSecondaryMessage({ type: 'success', text: 'Product shared successfully.' })
      } catch (shareError) {
        if (shareError.name !== 'AbortError') {
          setSecondaryMessage({ type: 'error', text: 'This product could not be shared. Please try again.' })
        }
      }
      return
    }

    if (!navigator.clipboard?.writeText) {
      setSecondaryMessage({ type: 'error', text: 'Sharing is not supported by this browser.' })
      return
    }

    try {
      await navigator.clipboard.writeText(shareData.url)
      setSecondaryMessage({ type: 'success', text: 'Product link copied to your clipboard.' })
    } catch {
      setSecondaryMessage({ type: 'error', text: 'The product link could not be copied. Please try again.' })
    }
  }

  if (loading) {
    return (
      <div className="product-page">
        <CollectionHeader />
        <main className="product-detail-main">
          <div className="product-detail-loading">Preparing something special...</div>
        </main>
      </div>
    )
  }

  if (error || !product) {
    return (
      <div className="product-page">
        <CollectionHeader />
        <main className="product-detail-main">
          <div className="empty-products" role="alert">
            <ShoppingCart size={38} />
            <h1>Product unavailable</h1>
            <p>{error}</p>
            <Link to="/collections">Return to the collection</Link>
          </div>
        </main>
      </div>
    )
  }

  return (
    <div className="product-page">
      <CollectionHeader />
      <main className="product-detail-main">
        <nav className="product-breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Home</Link><span>/</span>
          <Link to="/collections">Collection</Link><span>/</span>
          <strong>{product.name}</strong>
        </nav>

        <section className="product-hero">
          <div className="product-gallery">
            <div className="product-main-image">
              <img src={gallery[selectedImage]} alt={product.name} />
              <button
                className="gallery-arrow left"
                onClick={() => setSelectedImage((selectedImage + gallery.length - 1) % gallery.length)}
                aria-label="Previous image"
              >
                <ChevronLeft size={20} />
              </button>
              <button
                className="gallery-arrow right"
                onClick={() => setSelectedImage((selectedImage + 1) % gallery.length)}
                aria-label="Next image"
              >
                <ChevronRight size={20} />
              </button>
            </div>
            <div className="product-thumbnails">
              {gallery.map((image, index) => (
                <button
                  className={selectedImage === index ? 'active' : ''}
                  onClick={() => setSelectedImage(index)}
                  key={`${image}-${index}`}
                  aria-label={`View image ${index + 1}`}
                >
                  <img src={image} alt="" />
                </button>
              ))}
            </div>
          </div>

          <div className="product-configurator">
            <div className="product-labels">
              <span>{product.category}</span>
              {product.badge && <span>{product.badge}</span>}
              <span>Handmade</span>
            </div>
            <h1>{product.name}</h1>
            <div className="product-detail-rating">
              {[1, 2, 3, 4, 5].map((star) => <Star key={star} size={14} fill="currentColor" />)}
              <strong>{product.rating}</strong>
              <span>· {product.reviews} reviews</span>
            </div>
            <div className="product-detail-price">
              <strong>{formatPrice(product.price)}</strong>
              <del>{formatPrice(product.oldPrice)}</del>
            </div>

            <fieldset className="variant-picker">
              <legend>Select variant</legend>
              <div>
                {['Classic', 'Premium', 'Gift box'].map((item) => (
                  <button
                    className={variant === item ? 'active' : ''}
                    onClick={() => setVariant(item)}
                    type="button"
                    key={item}
                  >
                    <span>{item}</span>
                    <small>{item === 'Classic' ? 'Included' : `+${formatPrice(item === 'Premium' ? 250 : 400)}`}</small>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="delivery-card">
              <div className="delivery-title"><Truck size={17} /> Check delivery estimate</div>
              <div className="delivery-options">
                <button className="active">India Tamil Nadu</button>
                <button>Rest of India</button>
                <button>International</button>
              </div>
              <p><Check size={13} /> Estimated shipping: 5–7 working days</p>
              <p><ShieldCheck size={13} /> 7-day replacement warranty</p>
            </div>

            <div className="personalize-card">
              <span className="personalize-title">Personalize your gift</span>
              <label>
                Add a name <small>{name.length}/12</small>
                <input
                  maxLength="12"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Enter name"
                />
              </label>
              <PhotoBuilder key={product.id} minimumPhotos={2} maximumPhotos={2} onChange={setFileNames} onUploadsChange={setUploadIds} selectedDesign={selectedDesign} onSelectDesign={checkoutDesign} checkoutPrice={product.price} />
            </div>

            <div className="quantity-row">
              <span>Quantity</span>
              <div>
                <button onClick={() => setQuantity(Math.max(1, quantity - 1))} aria-label="Decrease quantity"><Minus size={14} /></button>
                <strong>{quantity}</strong>
                <button onClick={() => setQuantity(quantity + 1)} aria-label="Increase quantity"><Plus size={14} /></button>
              </div>
            </div>
            <div className="purchase-actions">
              <button onClick={addProductToCart} disabled={cartLoading || cartBusy || Boolean(cartSyncError)}><ShoppingCart size={17} /> Add to cart</button>
              <button onClick={buyProductNow} disabled={cartLoading || cartBusy || Boolean(cartSyncError)}>
                Buy now <small>{formatPrice(product.price * quantity)}</small>
              </button>
            </div>
            <div className="secondary-actions">
              <button
                className={isSaved ? 'is-saved' : ''}
                type="button"
                onClick={toggleSavedProduct}
                aria-pressed={isSaved}
              >
                <Heart size={17} fill={isSaved ? 'currentColor' : 'none'} /> {isSaved ? 'Saved' : 'Save'}
              </button>
              <button type="button" onClick={shareProduct}><Share2 size={17} /> Share</button>
            </div>
            {secondaryMessage && (
              <p
                className={`secondary-action-message ${secondaryMessage.type}`}
                role={secondaryMessage.type === 'error' ? 'alert' : 'status'}
              >
                {secondaryMessage.text}
              </p>
            )}
            <div className="quality-row">
              <span><PackageCheck size={16} /> Quality guaranteed</span>
              <span><ShieldCheck size={16} /> Satisfaction promise</span>
            </div>
          </div>
        </section>

        <section className="product-description">
          <div className="description-tabs">
            <button className="active">Description</button>
            <button>Reviews ({product.reviews})</button>
          </div>
          <div className="description-body">
            <h2>{product.name}</h2>
            <p>{product.description} Every piece is thoughtfully personalized and carefully checked before it leaves our studio.</p>
            <p><strong>Product features:</strong> Premium materials, vivid printing, careful finishing, and gift-ready packaging. Add a name and your favorite photos to make it unmistakably theirs.</p>
            <p><strong>Perfect for:</strong> Birthdays, anniversaries, weddings, friendship days, and spontaneous moments of joy.</p>
            <div className="description-promises">
              <div><ShieldCheck size={20} /><strong>Premium quality</strong><span>Made to be treasured</span></div>
              <div><Heart size={20} /><strong>Custom made</strong><span>Created just for them</span></div>
              <div><Clock3 size={20} /><strong>Fast delivery</strong><span>Quick and reliable shipping</span></div>
            </div>
          </div>
        </section>

        <section className="related-products">
          <div className="related-heading">
            <div><span className="eyebrow">Continue the story</span><h2>Chosen with this moment in mind</h2></div>
            <Link to="/collections">View all</Link>
          </div>
          <div className="related-grid">
            {related.map((item) => <RelatedProduct product={item} key={item.id} />)}
          </div>
        </section>
        {cartDialogOpen && (
          <CartAddedDialog itemName={product.name} onClose={() => setCartDialogOpen(false)} />
        )}
      </main>
    </div>
  )
}
