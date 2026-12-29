// Exports the storefront catalog to backend/catalog.json so the API and the AI agent
// share one source of truth. Run: node scripts/export_catalog.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const slug = (v) => v.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

const { collectionProducts, collectionCategories } = await import(
  pathToFileURL(path.join(root, 'src/collectionData.js')).href
)
const { frameCollections, frameStylesByCategory } = await import(
  pathToFileURL(path.join(root, 'src/frameData.js')).href
)

// featuredProducts / trendingProducts are module-private in products.js; read the array literals.
const src = readFileSync(path.join(root, 'src/services/products.js'), 'utf8').replace(/\r\n/g, '\n')
const grab = (name) => {
  const m = src.match(new RegExp(`const ${name} = (\\[[\\s\\S]*?\\n\\])\\n`))
  if (!m) throw new Error(`could not find ${name}`)
  return new Function(`return ${m[1]}`)()
}
const featured = grab('featuredProducts')
const trending = grab('trendingProducts')

const byId = new Map()
for (const p of [...collectionProducts, ...featured, ...trending]) {
  const id = slug(p.name)
  if (!byId.has(id)) {
    byId.set(id, {
      id, name: p.name, category: p.category, description: p.description,
      price: p.price, old_price: p.oldPrice, rating: p.rating, reviews: p.reviews,
      badge: p.badge ?? null, image: p.image,
    })
  }
}

const frames = Object.entries(frameStylesByCategory).flatMap(([cat, styles]) =>
  styles.map((s) => ({
    id: s.id, collection: cat, collection_title: frameCollections[cat]?.title ?? cat,
    name: s.name, finish: s.finish, orientation: s.orientation, type: s.type,
    photo_count: s.photoCount ?? (s.type === 'double' ? 2 : 1),
  })),
)

writeFileSync(
  path.join(root, 'backend/catalog.json'),
  JSON.stringify({
    categories: collectionCategories,
    frame_price: 1499,
    collection_product_ids: collectionProducts.map((product) => slug(product.name)),
    products: [...byId.values()],
    frame_collections: Object.fromEntries(
      Object.entries(frameCollections).map(([k, v]) => [k, { title: v.title, description: v.description }]),
    ),
    frames,
  }, null, 2),
)
console.log(`products=${byId.size} frames=${frames.length}`)
