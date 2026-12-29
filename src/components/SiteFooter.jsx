import React from 'react'
import {
  Facebook,
  Headphones,
  Instagram,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  Twitter,
  Youtube,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import BrandLogo from './BrandLogo'

export default function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-grid">
        <div className="footer-intro">
          <BrandLogo showDescriptor />
          <p className="footer-tagline">Give the feeling somewhere to live.</p>
          <p>Personal objects of meaning, composed for life’s unforgettable people.</p>
          <div className="social-links" aria-label="Social media">
            <a href="#instagram" aria-label="Instagram"><Instagram size={16} /></a>
            <a href="#facebook" aria-label="Facebook"><Facebook size={16} /></a>
            <a href="#twitter" aria-label="Twitter"><Twitter size={16} /></a>
            <a href="#youtube" aria-label="YouTube"><Youtube size={17} /></a>
          </div>
        </div>

        <div className="footer-column footer-location">
          <h2><MapPin size={15} /> Location</h2>
          <address>
            9, Wraply Color Lab & Customized Gifts,<br />
            Gokul Circle, Ground Floor, Indian Bank Opposite,<br />
            Punganur - 517247
          </address>
        </div>

        <div className="footer-column">
          <h2><span className="footer-heading-mark">W</span> Quick links</h2>
          <Link to="/">Home</Link>
          <Link to="/collections">Shop</Link>
          <Link to="/how-it-works">How it works</Link>
          <Link to="/#stories">Gallery</Link>
          <Link to="/#process">About us</Link>
          <a href="mailto:hello@wraply.com">Contact</a>
        </div>

        <div className="footer-column">
          <h2><ShieldCheck size={15} /> Legal</h2>
          <a href="#terms">Terms & conditions</a>
          <a href="#privacy">Privacy policy</a>
        </div>

        <div className="footer-column">
          <h2><Headphones size={15} /> Support</h2>
          <a href="mailto:hello@wraply.com"><Mail size={14} /> hello@wraply.com</a>
          <a href="tel:+919886304131"><Phone size={14} /> +91 98863 04131</a>
        </div>

        <div className="footer-column">
          <h2>Customer service</h2>
          <a href="mailto:hello@wraply.com">Contact us</a>
          <a href="#faqs">FAQs</a>
        </div>
      </div>
      <div className="site-footer-bottom">
        © 2026 Wraply. All rights reserved.
      </div>
    </footer>
  )
}
