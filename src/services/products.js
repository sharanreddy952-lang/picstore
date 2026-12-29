import { collectionProducts } from '../collectionData'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '')

const featuredProducts = [
  {
    name: 'Our Story Memory Book',
    category: 'Personalized keepsake',
    description: 'A beautifully composed memory book for the photographs and words that tell your story.',
    price: 1499,
    oldPrice: 1899,
    rating: 4.9,
    reviews: 126,
    badge: 'Bestseller',
    image: 'https://images.unsplash.com/photo-1519682337058-a94d519337bc?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Cozy Celebration Box',
    category: 'Curated hamper',
    description: 'A joyful edit of comforting treats and thoughtful keepsakes, wrapped for their special day.',
    price: 1899,
    oldPrice: 2299,
    rating: 4.9,
    reviews: 121,
    badge: 'Bestseller',
    image: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Forever Rose & Note',
    category: 'Romantic gift',
    description: 'An enduring rose paired with a personal message for someone held close.',
    price: 899,
    oldPrice: 1199,
    rating: 4.9,
    reviews: 138,
    badge: 'Bestseller',
    image: 'https://images.unsplash.com/photo-1518895949257-7621c3c786d7?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Executive Gift Set',
    category: 'Premium collection',
    description: 'A polished collection of useful essentials, personalized for a lasting impression.',
    price: 2499,
    oldPrice: 2999,
    rating: 4.9,
    reviews: 104,
    badge: 'Bestseller',
    image: 'https://images.unsplash.com/photo-1602173574767-37ac01994b2a?auto=format&fit=crop&w=800&q=85',
  },
]

const trendingProducts = [
  {
    name: 'Celestial Memory Lamp',
    category: 'Personalized glowing gift',
    description: 'A softly glowing memory lamp personalized with a photograph and message that feel uniquely theirs.',
    price: 1299,
    oldPrice: 1599,
    rating: 4.9,
    reviews: 120,
    badge: 'Bestseller',
    image: 'https://images.unsplash.com/photo-1542038382126-77ae2819338d?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'The Little Joy Box',
    category: 'Curated gift box',
    description: 'A cheerful collection of little surprises selected to make an ordinary day feel worth celebrating.',
    price: 1699,
    oldPrice: 1999,
    rating: 4.9,
    reviews: 120,
    badge: 'Bestseller',
    image: 'https://images.unsplash.com/photo-1607083206968-13611e3d76db?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Instant Memory Camera',
    category: 'Memory maker',
    description: 'Capture and print spontaneous moments instantly with a camera made for celebrations and adventures.',
    price: 4299,
    oldPrice: 4799,
    rating: 4.9,
    reviews: 120,
    badge: 'Trending',
    image: 'https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f?auto=format&fit=crop&w=800&q=85',
  },
  {
    name: 'Sky Blue Journal',
    category: 'Thoughtful stationery',
    description: 'A refined journal for notes, plans, and memories, finished with smooth pages and a calming blue cover.',
    price: 749,
    oldPrice: 899,
    rating: 4.9,
    reviews: 120,
    badge: 'New arrival',
    image: 'https://images.unsplash.com/photo-1517842645767-c639042777db?auto=format&fit=crop&w=800&q=85',
  },
]

const createSlug = (value) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')

const normalizeProduct = (product) => ({
  id: String(product.id ?? createSlug(product.name)),
  name: product.name,
  category: product.category,
  description: product.description,
  price: Number(product.price),
  oldPrice: Number(product.old_price ?? product.oldPrice),
  rating: Number(product.rating),
  reviews: Number(product.review_count ?? product.reviews),
  badge: product.badge ?? null,
  image: product.image_url ?? product.image,
})

export async function getProducts({ signal } = {}) {
  if (!API_BASE_URL) {
    return collectionProducts.map(normalizeProduct)
  }

  const response = await fetch(`${API_BASE_URL}/api/products`, {
    headers: { Accept: 'application/json' },
    signal,
  })

  if (!response.ok) {
    throw new Error(`Unable to load products (${response.status})`)
  }

  const payload = await response.json()
  const products = Array.isArray(payload) ? payload : payload.items

  if (!Array.isArray(products)) {
    throw new Error('The products API returned an invalid response')
  }

  return products.map(normalizeProduct)
}

export async function getProduct(productId, { signal } = {}) {
  if (!API_BASE_URL) {
    const product = [...collectionProducts, ...featuredProducts, ...trendingProducts]
      .map(normalizeProduct)
      .find((item) => item.id === productId)

    if (!product) {
      throw new Error('This product could not be found')
    }

    return product
  }

  const response = await fetch(
    `${API_BASE_URL}/api/products/${encodeURIComponent(productId)}`,
    {
      headers: { Accept: 'application/json' },
      signal,
    },
  )

  if (response.status === 404) {
    throw new Error('This product could not be found')
  }

  if (!response.ok) {
    throw new Error(`Unable to load this product (${response.status})`)
  }

  return normalizeProduct(await response.json())
}
