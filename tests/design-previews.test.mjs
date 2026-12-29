import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let server
let TemplateVisual

before(async () => {
  server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
  ;({ TemplateVisual } = await server.ssrLoadModule('/src/components/DesignPreviews.jsx'))
})

after(async () => {
  await server?.close()
})

test('single-photo templates combine all uploaded photos', () => {
  const html = renderToStaticMarkup(React.createElement(TemplateVisual, {
    template: { id: 'frame-classic', name: 'Frame' },
    photos: ['one.jpg', 'two.jpg', 'three.jpg'],
  }))
  assert.match(html, /is-photo-combo/)
  for (const photo of ['one.jpg', 'two.jpg', 'three.jpg']) assert.ok(html.includes(`src="${photo}"`))
  assert.match(html, /repeat\(3, minmax\(0, 1fr\)\)/)
})

test('multi-slot layouts retain their slots for fewer photos and combine extra photos', () => {
  const template = { id: 'collage-diagonal', name: 'Collage', photo_count: 2 }
  const render = (photos) => renderToStaticMarkup(React.createElement(TemplateVisual, { template, photos }))
  const one = render(['one.jpg'])
  assert.doesNotMatch(one, /is-photo-combo/)
  assert.equal((one.match(/src="one.jpg"/g) || []).length, 2)
  const three = render(['one.jpg', 'two.jpg', 'three.jpg'])
  assert.match(three, /is-photo-combo/)
  assert.ok(three.includes('src="three.jpg"'))
})
