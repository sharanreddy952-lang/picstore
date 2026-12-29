import React from 'react'
import {
  ArrowRight,
  Check,
  Gift,
  Heart,
  ImagePlus,
  PackageCheck,
  Palette,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { CollectionHeader } from './CollectionPage'

const journey = [
  {
    icon: Heart,
    title: 'Begin with the person',
    text: 'Choose the moment, recipient, or feeling you want the gift to hold.',
    detail: 'Browse by birthday, anniversary, relationship, home, or professional milestone.',
  },
  {
    icon: ScanSearch,
    title: 'Discover their design',
    text: 'Explore a curated collection of products and frame styles made for that moment.',
    detail: 'Use filters to compare orientations and design character without losing your place.',
  },
  {
    icon: ImagePlus,
    title: 'Bring in the memory',
    text: 'Upload the photograph you want at the heart of the piece.',
    detail: 'Your image stays in the browser during preview and unlocks the frame selection.',
  },
  {
    icon: Palette,
    title: 'Make it unmistakably theirs',
    text: 'Choose a frame, add a name, a message, and a date that means something.',
    detail: 'Every choice appears instantly in a live preview before you save it.',
  },
  {
    icon: ShieldCheck,
    title: 'Review every detail',
    text: 'Confirm the image, crop, spelling, layout, and finish before production.',
    detail: 'Nothing moves to crafting until the personalization is complete and approved.',
  },
  {
    icon: PackageCheck,
    title: 'Crafted and quality checked',
    text: 'Our makers produce the piece and inspect it for color, finish, and presentation.',
    detail: 'Each order is checked by a real person and prepared in gift-ready packaging.',
  },
  {
    icon: Truck,
    title: 'Delivered for the moment',
    text: 'Track the order as it travels safely from our studio to their hands.',
    detail: 'Careful packaging and delivery updates help the surprise arrive beautifully.',
  },
]

const assurances = [
  'Preview before production',
  'Secure photo handling',
  'Human quality inspection',
  'Gift-ready packaging',
]

export default function HowItWorksPage() {
  return (
    <div className="how-page">
      <CollectionHeader />
      <main>
        <section className="how-hero">
          <div>
            <span className="eyebrow"><Sparkles size={14} /> The Wraply journey</span>
            <h1>From a favorite moment<br /><em>to something they can hold.</em></h1>
            <p>
              A simple, considered process that keeps you in control of every
              personal detail while we take care of the craft.
            </p>
            <div className="how-hero-actions">
              <Link className="button primary" to="/collections">
                Start creating <ArrowRight size={16} />
              </Link>
              <a href="#journey" className="button secondary">See every step</a>
            </div>
          </div>
          <div className="how-hero-art" aria-hidden="true">
            <div className="how-art-card card-one"><ImagePlus size={26} /><span>Your photo</span></div>
            <div className="how-art-line"><span /><span /><span /></div>
            <div className="how-art-card card-two"><Palette size={26} /><span>Your details</span></div>
            <div className="how-art-line"><span /><span /><span /></div>
            <div className="how-art-card card-three"><Gift size={29} /><span>Their moment</span></div>
          </div>
        </section>

        <section className="how-assurance" aria-label="Process assurances">
          {assurances.map((item) => (
            <span key={item}><Check size={14} /> {item}</span>
          ))}
        </section>

        <section className="journey-section" id="journey">
          <div className="section-heading">
            <span className="eyebrow">Seven considered steps</span>
            <h2>Simple for you. Personal in every detail.</h2>
            <p>Follow the process from first inspiration to final delivery.</p>
          </div>
          <div className="journey-list">
            {journey.map((step, index) => {
              const Icon = step.icon
              return (
                <article className="journey-step" key={step.title}>
                  <span className="journey-number">{String(index + 1).padStart(2, '0')}</span>
                  <div className="journey-icon"><Icon size={23} /></div>
                  <div className="journey-copy">
                    <h2>{step.title}</h2>
                    <p>{step.text}</p>
                    <span>{step.detail}</span>
                  </div>
                </article>
              )
            })}
          </div>
        </section>

        <section className="how-preview-callout">
          <div className="preview-window">
            <div className="preview-frame"><Gift size={72} /></div>
            <span><Check size={13} /> Live preview ready</span>
          </div>
          <div>
            <span className="eyebrow">See it before we make it</span>
            <h2>Your approval is part of the craft.</h2>
            <p>
              Previewing is not an afterthought. It is where the photograph,
              frame, words, and date come together—before the final piece enters
              production.
            </p>
            <ul>
              <li><Check size={14} /> Check spelling and important dates</li>
              <li><Check size={14} /> Compare frames with your own photograph</li>
              <li><Check size={14} /> Edit personalization whenever you need</li>
            </ul>
          </div>
        </section>

        <section className="how-final-cta">
          <Sparkles size={22} />
          <span className="eyebrow">Your story is the starting point</span>
          <h2>Ready to make the feeling visible?</h2>
          <p>Choose a moment, upload a photograph, and see where it could live.</p>
          <Link className="button primary" to="/collections">
            Explore the collection <ArrowRight size={16} />
          </Link>
        </section>
      </main>
    </div>
  )
}
