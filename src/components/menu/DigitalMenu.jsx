'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import axios from 'axios';
import { createRealtimeSocket } from '@/lib/realtime-client';
import { HOUSE_RULES } from '@/lib/house-rules';

// Indian rupees, Indian digit grouping: ₹174, ₹1,499, ₹14,399
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

// Category subtitles shown under each menu section
const CATEGORY_SUBTITLES = {
  'soup – veg': 'Warm, comforting bowls',
  'soup – non-veg': 'Rich broths & shorbas',
  'veg. starters': 'Paneer tikkas, kababs & crispy bites',
  'chicken & mutton starters': 'Fresh from the tandoor',
  'chinese – starter & main course': 'Indo-Chinese favourites',
  'chicken main course': 'Rich curries & gravies',
  'mughal darbar, mutton & egg': 'Royal Mughlai specialities',
  'veg. dawat special': 'Sizzlers & platters',
  'veg. main course': 'Classic vegetarian curries',
  'seafood main course': 'Fish & prawns, our way',
  'dawat special sizzler': 'Served sizzling hot',
  'dawat special raan': 'Our slow-cooked signature raan',
  'dawat special platter & signature dishes': 'Made for sharing',
  'seafood starters': 'Fresh catch from the tandoor & tawa',
  'noodles & rice – veg': 'Noodles, fried rice & biryani',
  'rice – non-veg': 'Fragrant biryanis',
  'roti & indian breads': 'Fresh from the tandoor',
  dessert: 'A sweet finish'
};

export default function DigitalMenu({ viewOnly = true }) {
  const [menuItems, setMenuItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const sectionRefs = useRef({});

  // Fetch Menu from Backend API
  const fetchMenu = async () => {
    try {
      const res = await axios.get('/api/menu');
      // Only show available items
      const activeItems = (res.data || []).filter(item => item.available !== false);
      setMenuItems(activeItems);
    } catch (err) {
      console.warn('Error fetching digital menu items:', err.message);
    } finally {
      setLoading(false);
    }
  };

  // Fetch Categories from Backend API
  const fetchCategories = async () => {
    try {
      const res = await axios.get('/api/categories');
      if (res.data && res.data.length > 0) {
        setCategories(res.data);
      }
    } catch (err) {
      console.warn('Error fetching digital menu categories:', err.message);
    }
  };

  useEffect(() => {
    fetchMenu();
    fetchCategories();

    // Setup Realtime connection to receive live updates from Admin -> Menu
    let socket;
    try {
      socket = createRealtimeSocket();
      socket.on('menu-updated', fetchMenu);
      socket.on('categories-updated', () => {
        fetchMenu();
        fetchCategories();
      });
    } catch (e) {
      console.warn('Realtime socket not initialized:', e);
    }

    // Polling fallback every 15 seconds to ensure live sync
    const interval = setInterval(() => {
      fetchMenu();
      fetchCategories();
    }, 15000);

    // Refetch when tab becomes visible
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchMenu();
        fetchCategories();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (socket) socket.disconnect();
    };
  }, []);

  // Compute category list from admin categories and items
  const categoryList = useMemo(() => {
    const list = [];
    const used = new Set();

    // From admin categories table
    categories.forEach(cat => {
      const name = cat.name.trim();
      const lower = name.toLowerCase();
      // Only include if there are dishes for this category
      const hasItems = menuItems.some(i => (i.category || '').trim().toLowerCase() === lower);
      if (hasItems && !used.has(lower)) {
        list.push({ id: lower, name: name });
        used.add(lower);
      }
    });

    // Plus any categories on items not yet in categories list
    menuItems.forEach(item => {
      const cat = (item.category || '').trim();
      if (!cat) return;
      const lower = cat.toLowerCase();
      if (!used.has(lower)) {
        list.push({ id: lower, name: cat });
        used.add(lower);
      }
    });

    return list;
  }, [categories, menuItems]);

  // Welcome page → "Today's Special" (/menu?special): open on that category. Without one
  // (or with no dish in it) the full menu stays open.
  const openedSpecial = useRef(false);
  useEffect(() => {
    if (openedSpecial.current || !categoryList.length) return;
    openedSpecial.current = true;
    if (!new URLSearchParams(window.location.search).has('special')) return;
    const special = categoryList.find(c => /^today.?s special/.test(c.id));
    if (special) setSelectedCategory(special.id);
  }, [categoryList]);

  // Group items by category
  const groupedItems = useMemo(() => {
    const groups = {};
    categoryList.forEach(c => {
      groups[c.id] = [];
    });

    menuItems.forEach(item => {
      const catKey = (item.category || '').trim().toLowerCase();
      if (groups[catKey]) {
        groups[catKey].push(item);
      } else {
        // Fallback for unmapped category
        groups[catKey] = [item];
      }
    });

    return groups;
  }, [categoryList, menuItems]);

  // Active categories to display
  const activeCategoriesToDisplay = useMemo(() => {
    if (selectedCategory === 'all') {
      return categoryList;
    }
    return categoryList.filter(c => c.id === selectedCategory);
  }, [selectedCategory, categoryList]);

  // Handle category pill click
  const handleCategoryClick = (catId) => {
    setSelectedCategory(catId);
    if (catId === 'all') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setTimeout(() => {
        const el = sectionRefs.current[catId];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 50);
    }
  };

  return (
    <div className="digital-menu-root">
      <div className="digital-menu-container">
        {/* ─── HEADER ─── */}
        <header className="dm-header">
          <a href="/welcome" style={{ display: 'inline-block', alignSelf: 'flex-start', fontSize: 14, fontWeight: 600, color: 'inherit', textDecoration: 'none', marginBottom: 10 }}>‹ Back</a>
          <img
            src="/brand/dawat-hero.webp"
            alt="Dawat Restaurant"
            width="941"
            height="472"
            style={{ display: 'block', width: '100%', height: 'auto', borderRadius: 16 }}
          />
          <h1 className="dm-cafe-name">Our Menu</h1>
        </header>

        {/* ─── CATEGORY PILL NAVIGATION ─── */}
        {categoryList.length > 0 && (
          <div className="dm-category-nav-wrapper">
            <nav className="dm-category-nav" aria-label="Menu categories">
              <button
                type="button"
                className={`dm-category-pill ${selectedCategory === 'all' ? 'active' : ''}`}
                onClick={() => handleCategoryClick('all')}
              >
                All
              </button>
              {categoryList.map(cat => (
                <button
                  key={cat.id}
                  type="button"
                  className={`dm-category-pill ${selectedCategory === cat.id ? 'active' : ''}`}
                  onClick={() => handleCategoryClick(cat.id)}
                >
                  {cat.name}
                </button>
              ))}
            </nav>
          </div>
        )}

        {/* ─── MENU CONTENT ─── */}
        {loading ? (
          <div className="dm-loading">
            <div className="dm-spinner" />
            <p>Brewing our menu for you...</p>
          </div>
        ) : categoryList.length === 0 ? (
          <div className="dm-empty">
            <p>Our kitchen is currently preparing the menu. Please check back shortly.</p>
          </div>
        ) : (
          <div className="dm-cards-list">
            {activeCategoriesToDisplay.map(cat => {
              const items = groupedItems[cat.id] || [];
              if (items.length === 0) return null;

              const subtitle =
                CATEGORY_SUBTITLES[cat.id] ||
                CATEGORY_SUBTITLES[cat.name.toLowerCase()] ||
                'Freshly prepared for you';

              return (
                <section
                  key={cat.id}
                  className="dm-menu-card"
                  ref={el => { sectionRefs.current[cat.id] = el; }}
                  id={`cat-${cat.id}`}
                >
                  <div className="dm-card-header">
                    <h2 className="dm-card-title">{cat.name}</h2>
                    <p className="dm-card-subtitle">{subtitle}</p>
                    <div className="dm-card-divider" />
                  </div>

                  <div className="dm-items-wrap">
                    {items.map(item => (
                      <div key={item._id} className="dm-item-row">
                        <span className="dm-item-left">
                          <span className={`dm-veg-mark ${item.isVeg === false ? 'non-veg' : 'veg'}`}
                            title={item.isVeg === false ? 'Non-vegetarian' : 'Vegetarian'}
                            aria-label={item.isVeg === false ? 'Non-vegetarian' : 'Vegetarian'}>
                            <span className="dm-veg-mark-dot" />
                          </span>
                          <span className="dm-item-name">{item.name}</span>
                        </span>
                        <span className="dm-item-price">{inr.format(Number(item.price) || 0)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* ─── PLEASE NOTE (the Note from the printed menu) ─── */}
        <section className="dm-note" id="note" aria-labelledby="dm-note-title">
          <h2 className="dm-note-title" id="dm-note-title">Please Note</h2>
          <ul className="dm-note-list">
            {HOUSE_RULES.map(rule => <li key={rule}>{rule}</li>)}
          </ul>
          <div className="dm-note-sign">— Management</div>
        </section>

        {/* ─── FOOTER ─── */}
        <footer className="dm-footer">
          <div className="dm-footer-tagline">DAWAT RESTAURANT</div>
          <p className="dm-footer-fine">
            All prices are in Indian Rupees (INR). GST extra as applicable.
            Please tell us about any allergies.
          </p>
          <div className="dm-footer-links">
            <a className="dm-footer-link" href="/terms">Note &amp; Terms</a>
            <a className="dm-footer-link" href="/privacy">Privacy Policy</a>
          </div>
          <div className="dm-footer-powered"><span>Powered by <a href="https://www.noortechnolab.online/" target="_blank" rel="noopener noreferrer" style={{ color: 'inherit', textDecoration: 'none' }}><strong>NoorTechnolab</strong></a></span></div>
        </footer>
      </div>
    </div>
  );
}

