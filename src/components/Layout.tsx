import React, { Suspense, useState } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { LayoutDashboard, Loader2 } from 'lucide-react';
import LegalModal from './LegalModal';

export default function Layout() {
  const location = useLocation();
  const [showLegalModal, setShowLegalModal] = useState(false);
  const [legalTab, setLegalTab] = useState<'tos' | 'privacy'>('tos');

  const openLegal = (tab: 'tos' | 'privacy', e: React.MouseEvent) => {
    e.preventDefault();
    setLegalTab(tab);
    setShowLegalModal(true);
  };
  return (
    <div className="layout-container">
      <nav className="navbar glass-panel">
        <Link to="/" className="navbar-brand">
          <img src="/logo.svg" alt="PridePrint Logo" className="brand-icon" style={{ width: 32, height: 32 }} />
          <span className="brand-text">Nick's Pride Print Shop</span>
        </Link>
        <div className="navbar-links">
          <Link to="/" className={`nav-link ${location.pathname === '/' ? 'active' : ''}`}>
            <LayoutDashboard size={18} /> Dashboard
          </Link>
          <Link to="/poster-optimizer" className={`nav-link ${location.pathname === '/poster-optimizer' ? 'active' : ''}`}>
            Poster Optimizer
          </Link>
          <Link to="/button-printer" className={`nav-link ${location.pathname === '/button-printer' ? 'active' : ''}`}>
            Button Printer
          </Link>
        </div>
      </nav>
      <main className="layout-main">
        <Suspense
          fallback={
            <div className="page-loading">
              <Loader2 className="spinning-icon" size={40} />
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>
      <footer className="app-footer">
        <div className="footer-content">
          <span>PridePrint.app (Nick's Pride Print Shop)</span>
          <span className="footer-divider">|</span>
          <a href="https://github.com/LiventNick/prideprint.app" target="_blank" rel="noopener noreferrer">GitHub</a>
          <span className="footer-divider">|</span>
          <a href="https://github.com/LiventNick/prideprint.app/issues/new/choose" target="_blank" rel="noopener noreferrer">Report a Bug / Request a Feature</a>
          <span className="footer-divider">|</span>
          <a href="#" onClick={(e) => openLegal('tos', e)}>Terms of Service</a>
          <span className="footer-divider">|</span>
          <a href="#" onClick={(e) => openLegal('privacy', e)}>Privacy Policy</a>
          <span className="footer-divider">|</span>
          <span>Made by <a href="https://liventnick.xyz" target="_blank" rel="noopener noreferrer">LiventNick</a></span>
        </div>
      </footer>
      
      {showLegalModal && (
        <LegalModal
          onClose={() => setShowLegalModal(false)}
          defaultTab={legalTab}
        />
      )}
    </div>
  );
}
