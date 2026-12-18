import { validTable } from '../shared/tables.js';
import { periods, serviceAt, inService } from '../shared/meals.js';
import { useCart, Orders, useOrderFeed } from './orders.jsx';
import { useOrderSound } from './orderSound.js';
import { tappedBackdrop } from './dialog.js';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import {
  ArrowDownToLine, ArrowLeft, ArrowUpRight, BarChart3, Check, ChevronDown, CircleHelp,
  Clock3, Coffee, Copy, ExternalLink, Eye, ImagePlus, Leaf, LogOut, MapPin, Menu as MenuIcon,
  MoreHorizontal, Pencil, Plus, Search, Settings2, Share2, ShieldCheck, Sparkles, Star,
  Moon, Sun, ShoppingBag, Trash2, Upload, UtensilsCrossed, X, Volume2, VolumeX,
} from 'lucide-react';
import './styles.css';
import './details.css';
import './theme.css';
import './mobile.css';
import './menu.css';
import './workspace.css';

const sampleSlug = 'olive-table';
const samplePhotos = [
  [0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2],
];

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: response.status });
  return data;
}

function money(value) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
}

function DishMeta({ dish }) {
  return <div className="dish-meta">
    <span className={dish.veg ? 'diet-marker' : 'diet-marker meat'}>
      <i aria-hidden="true" />{dish.veg ? 'Veg' : 'Non-veg'}
    </span>
    <strong>{dish.available ? money(dish.price) : 'Sold out'}</strong>
  </div>;
}

function DishPhoto({ dish }) {
  const tile = dish.image?.match(/^tile:([0-8])$/);
  if (tile) {
    const [x, y] = samplePhotos[Number(tile[1])];
    return <div className="dish-photo"><div className="tile-crop" style={{ backgroundPosition: `${x * 50}% ${y * 50}%` }}/></div>;
  }
  return dish.image ? <div className="dish-photo" style={{ backgroundImage: `url(${dish.image})`, backgroundSize: 'cover' }}/>
    : <div className="dish-photo no-photo"><UtensilsCrossed size={24}/></div>;
}

function ThemeButton() {
  const [dark, setDark] = useState(() => getComputedStyle(document.documentElement).colorScheme === 'dark');
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: light)');
    const sync = () => {
      if (!document.documentElement.dataset.theme) setDark(!media.matches);
    };
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return <button type="button" className="theme-switch" role="switch" aria-checked={dark}
    aria-label="Dark mode" title={label} onClick={() => {
    try { localStorage.setItem('menulive-theme', dark ? 'light' : 'dark'); } catch {}
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    setDark(!dark);
  }}>
    <span className="theme-track" aria-hidden="true">
      <span className="theme-thumb" />
      <Sun size={17}/><Moon size={17}/>
    </span>
  </button>;
}

function App() {
  const isOwner = window.location.pathname.replace(/\/$/, '') === '/owner';
  const slug = window.location.pathname.match(/^\/m\/([^/]+)/)?.[1] || sampleSlug;
  return isOwner ? <OwnerApp /> : <CustomerMenu slug={slug} />;
}

function CustomerMenu({ slug }) {
  const [menu, setMenu] = useState(null);
  const [category, setCategory] = useState('All');
  const chooser = React.useRef(null);
  const categoryBar = React.useRef(null);
  const [diet, setDiet] = useState('All');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [selected, setSelected] = useState('');
  const cart = useCart(slug, menu, request, money, slug === sampleSlug);
  const current = menu?.dishes.find(dish => dish.id === selected);

  useEffect(() => {
    let active = true;
    let boundary, stream, timer, version = 0;
    async function load() {
      const attempt = ++version;
      try {
        const data = await request('/api/menus/' + slug);
        if (!active || attempt !== version) return;
        setMenu(data);
        setCategory(previous => data.categories.includes(previous) ? previous : 'All');
        setSelected(previous => data.dishes.some(d => d.id === previous) ? previous : '');
        setError('');
        setLive(true);
        clearTimeout(boundary);
        if (data.service) boundary = setTimeout(load, data.service.refreshIn + 100);
      } catch (err) {
        if (active && attempt === version) { setLive(false); setError(err.message); }
      }
    }
    load();
    window.addEventListener('focus', load);
    if (import.meta.env.VITE_POLL_MENU === 'true') {
      timer = setInterval(load, 15000);
    } else {
      stream = new EventSource('/api/menus/' + slug + '/events');
      stream.onopen = load;
      stream.onerror = () => setLive(false);
      stream.onmessage = load;
    }
    request('/api/menus/' + slug + '/views', { method: 'POST', body: JSON.stringify({}) }).catch(() => {});
    return () => {
      active = false;
      window.removeEventListener('focus', load);
      clearInterval(timer);
      clearTimeout(boundary);
      stream?.close();
    };
  }, [slug]);

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = terms.length > 0 || diet !== 'All' || availableOnly || category !== 'All';
  const matches = (menu?.dishes || []).filter(dish => {
    if (availableOnly && !dish.available) return false;
    if (diet !== 'All' && (diet === 'Veg') !== dish.veg) return false;
    const text = [dish.name, dish.description, dish.category].join(' ').toLowerCase();
    return terms.every(term => text.includes(term));
  });
  function resetFilters() {
    setQuery('');
    setCategory('All');
    setDiet('All');
    setAvailableOnly(false);
    categoryBar.current?.scrollTo(0, 0);
  }
  const visible = matches.filter(dish => category === 'All' || dish.category === category);
  function chooseCategory(item) {
    setCategory(item);
    chooser.current.close();
    requestAnimationFrame(() => {
      const bar = categoryBar.current;
      bar?.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
      bar?.parentElement?.querySelector('.menu-results')?.scrollIntoView({ block: 'start' });
    });
  }
  const sections = category === 'All' ? menu?.categories || [] : [category];

  function recordDish(dish) {
    setSelected(dish.id);
    request(`/api/menus/${slug}/views`, { method: 'POST', body: JSON.stringify({ dishId: dish.id }) }).catch(() => {});
  }

  if (!menu && !error) return <div className="menu-loading"><span className="brand-mark">m</span><span>Setting the table...</span></div>;
  if (error) return <main className="not-found"><span className="brand-mark">m</span><h1>Menu unavailable</h1><p>{error}</p><a href="/">Back to MenuLive</a></main>;

  return <main className="customer-page">
    <div className="public-scroll">
    <header className="public-nav">
      <a className="brand-lockup" href="/"><span className="brand-mark">m</span><span>MenuLive</span></a>
      <div className="live-indicator"><span className={live ? 'live-dot' : 'live-dot offline'} />{live ? 'Live menu' : 'Menu'}</div>
      {cart.header}<ThemeButton/>
    </header>

    <section className="restaurant-hero">
      <div className="hero-image" style={menu.cover ? { backgroundImage: `url(${menu.cover})` } : undefined}/>

      <div className="hero-copy">
        <div className="hero-kicker"><span /> {menu.tagline || 'Our menu'}</div>
        <h1>{menu.name}</h1>
        {menu.location && <div className="hero-details"><span><MapPin size={14} />{menu.location}</span></div>}
      </div>
      {menu.logo ? <img className="restaurant-logo" src={menu.logo} alt={`${menu.name} logo`} /> : <div className="restaurant-monogram">{menu.name.slice(0, 1)}</div>}
    </section>

    <div className="menu-shell">
      <div className="menu-toolbar">
        <div className="menu-heading"><span className="eyebrow">{menu.service ? menu.service.label + ' IST' : 'Made fresh every day'}</span><h2>{menu.service?.name || 'The'} menu</h2></div>
        <div className="menu-controls">
          <label className="search-box"><Search size={17} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find something delicious" aria-label="Search the menu" />{query && <button className="clear-search" onClick={() => setQuery('')} aria-label="Clear search"><X size={15} /></button>}</label>
          <div className="diet-controls" role="group" aria-label="Dietary filter">
            <button aria-pressed={diet === 'All'} className={diet === 'All' ? 'selected' : ''} onClick={() => setDiet('All')}>All</button>
            <button aria-pressed={diet === 'Veg'} className={diet === 'Veg' ? 'selected' : ''} onClick={() => setDiet('Veg')}><span className="veg-dot" /> Veg</button>
            <button aria-pressed={diet === 'Non-veg'} className="nonveg-filter" onClick={() => setDiet('Non-veg')}><span className="nonveg-dot" /> Non-veg</button>
          </div>
        </div>
      </div>

      {menu.offer && <div className="offer-ribbon"><Sparkles size={17} /><span><b>Something special</b> {menu.offer}</span><ArrowUpRight size={16} /></div>}

      <nav ref={categoryBar} className="category-nav" aria-label="Menu categories">
        {['All', ...menu.categories].map(item => <button key={item} aria-pressed={category === item} className={category === item ? 'active' : ''} onClick={() => setCategory(item)}>{item}</button>)}
      </nav>
      <div className="spread menu-results">
        <button aria-pressed={availableOnly} onClick={() => setAvailableOnly(value => !value)}>
          {availableOnly && <Check size={14}/>} Available now
        </button>
        <small role="status">{visible.length} {visible.length === 1 ? 'dish' : 'dishes'}</small>
        {filtered && <button onClick={resetFilters}>Clear filters</button>}
      </div>

      <dialog className="category-picker" ref={chooser} aria-label="Browse menu"
        onClick={event => { if (tappedBackdrop(event)) chooser.current.close(); }}>
        <div className="picker-body">
          <div className="picker-heading"><h2>Browse menu</h2>
            <button aria-label="Close menu" onClick={() => chooser.current.close()}><X size={20}/></button>
          </div>
          {['All', ...menu.categories].map(item => {
            const count = item === 'All' ? matches.length : matches.filter(d => d.category === item).length;
            if (!count && item !== 'All') return null;
            return <button key={item} className="picker-row" aria-pressed={category === item}
              onClick={() => chooseCategory(item)}>
              {item === 'All' ? 'All dishes' : item}<span>{count}</span>
            </button>;
          })}
          {filtered && <button className="picker-row" onClick={() => {
            resetFilters(); chooseCategory('All');
          }}>Clear filters</button>}
        </div>
      </dialog>

      {sections.map(section => {
        const dishes = visible.filter(dish => dish.category === section);
        if (!dishes.length) return null;
        return <section className="category-section" key={section}>
          <div className="section-title"><div><h3>{section}</h3></div><span className="section-note">{dishes.length} {dishes.length === 1 ? 'dish' : 'dishes'}</span></div>
          <div className="dish-grid">{dishes.map(dish => (
            <article className="cart-card" key={dish.id}>
              <button className={dish.available ? 'dish-card' : 'dish-card sold-out'}
                onClick={() => recordDish(dish)} aria-label={'View details for ' + dish.name}>
                <div className="dish-card-copy">
                  <DishMeta dish={dish} />
                  <h4>{dish.name}</h4>
                  {dish.featured && <span className="featured-label"><Star size={13} fill="currentColor"/> House favourite</span>}
                  <p>{dish.description}</p>
                </div>
                <DishPhoto dish={dish} />
              </button>
              {dish.available && cart.controls(dish)}
            </article>
          ))}</div>
        </section>;
      })}

      {!visible.length && <div className="empty-menu"><Search size={22} />
        <h3>{filtered ? 'No matching dishes' : 'No dishes listed yet'}</h3>
        <p>{filtered ? 'Try another search or clear your filters.' : 'Ask the restaurant when the next menu starts.'}</p>
      </div>}
      {!live && <small role="status">Reconnecting to the menu…</small>}
    </div>
    </div>
    {cart.floating}
    <button className="browse-menu" aria-label="Menu" aria-haspopup="dialog" onClick={() => chooser.current.showModal()}>
      <MenuIcon size={19}/><span>Menu</span>
    </button>
    {cart.panel}
    {current && <DishDetails add={cart.add} dish={current} close={() => setSelected('')}/>}
  </main>;
}

function DishDetails({ dish, close, add }) {
  const ref = React.useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog className={dish.available ? 'dish-details' : 'dish-details sold-out'} ref={ref} onCancel={close} aria-labelledby="detail-title"
    onClick={event => { if (tappedBackdrop(event)) close(); }}>
    <DishPhoto dish={dish}/>
    <button className="icon-button" onClick={close} aria-label="Close dish"><X size={18}/></button>
    <section>
      <span className="eyebrow">{dish.category} · {dish.veg ? 'Vegetarian' : 'Non-vegetarian'}</span>
      <h2 id="detail-title">{dish.name}</h2>
      <p>{dish.description}</p>
      <strong>{money(dish.price)} · {dish.available ? 'Available' : 'Sold out'}</strong>
      {dish.available && <button className="order-btn detail-add" onClick={() => { close(); add(dish); }}>Add to cart</button>}
    </section>
  </dialog>;
}

function OwnerApp() {
  const [owner, setOwner] = useState(null);
  const feed = useOrderFeed(request, owner ? '/api/owner/orders' : null);
  const sound = useOrderSound(feed.orders);
  const pending = feed.orders?.filter(order => order.status === 'Placed').length || 0;
  const [session, setSession] = useState('checking');
  const [sessionError, setSessionError] = useState('');
  const generation = React.useRef(0);
  const [authMode, setAuthMode] = useState('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authError, setAuthError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('overview');
  const [notice, setNotice] = useState('');
  const [dishModal, setDishModal] = useState(null);
  const [qr, setQr] = useState('');

  async function loadOwner() {
    const attempt = generation.current;
    const data = await request('/api/owner');
    if (generation.current === attempt) setOwner(data);
    return data;
  }

  async function checkSession() {
    setSession('checking');
    setSessionError('');
    try {
      await request('/api/owner', { signal: AbortSignal.timeout(15000) });
      setSession('saved');
    } catch (error) {
      setSession(error.status === 401 ? 'login' : 'unavailable');
    }
  }
  useEffect(() => { checkSession(); }, []);

  async function resume() {
    setBusy(true);
    setSessionError('');
    try { await loadOwner(); }
    catch (error) {
      if (error.status === 401) setSession('login');
      else setSessionError('Could not open your dashboard. Try again.');
    } finally { setBusy(false); }
  }

  // Keep analytics fresh without replacing edits or restoring a signed-out owner.
  useEffect(() => {
    if (tab !== 'overview' || !owner?.slug) return;
    let active = true;
    async function refreshStats() {
      if (document.hidden) return;
      try {
        const { slug, stats } = await request('/api/owner');
        if (active) setOwner(current => current?.slug === slug ? { ...current, stats } : current);
      } catch { /* Keep the last successful counts until the next refresh. */ }
    }
    refreshStats();
    window.addEventListener('focus', refreshStats);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshStats);
    };
  }, [tab, owner?.slug]);
  useEffect(() => {
    if (!owner?.slug) return;
    let current = true;
    QRCode.toDataURL(`${import.meta.env.VITE_PUBLIC_URL || window.location.origin}/m/${owner.slug}`, { width: 720, margin: 4, color: { dark: getComputedStyle(document.documentElement).getPropertyValue('--qr-dark').trim(), light: getComputedStyle(document.documentElement).getPropertyValue('--qr-light').trim() } }).then(value => { if (current) setQr(value); });
    return () => { current = false; };
  }, [owner?.slug]);

  async function sendEmailOtp(payload) {
    setBusy(true); setAuthError('');
    try { return await request('/api/email/send', { method: 'POST', body: JSON.stringify(payload) }); }
    catch (error) { setAuthError(error.message); return null; }
    finally { setBusy(false); }
  }

  async function verifyEmailOtp(payload) {
    setBusy(true); setAuthError('');
    try { await request('/api/email/verify', { method: 'POST', body: JSON.stringify(payload) }); await loadOwner(); return true; }
    catch (error) { setAuthError(error.message); return false; }
    finally { setBusy(false); }
  }

  async function save(path, method, body, message = 'Changes saved') {
    setNotice('');
    try { await request(path, { method, body: JSON.stringify(body) }); await loadOwner(); setNotice(message); setTimeout(() => setNotice(''), 2800); return true; }
    catch (error) { setNotice(error.message); setTimeout(() => setNotice(''), 4500); return false; }
  }

  async function logout() {
    generation.current++;
    setBusy(true);
    setSessionError('');
    try {
      const result = await request('/api/logout', { method:'POST', body:'{}', signal:AbortSignal.timeout(15000) });
      if (!result.ok) throw new Error('Sign out failed');
      setOwner(null);
      setSession('login');
      setAuthMode('login');
      setAuthError('');
      setTab('overview');
      setNotice('');
      setQr('');
    } catch {
      setSessionError('Sign out failed. You may still be signed in. Try again.');
    } finally { setBusy(false); }
  }

  if (!owner && session !== 'login') return <main className="auth-page">
    <header className="spread"><span className="mobile-brand">MenuLive</span><ThemeButton/></header>
    <section className="auth-form-wrap" aria-live="polite">
      {session === 'checking' ? <p>Checking your sign-in…</p> : session === 'saved' ? <>
        <h1>Welcome back</h1>
        <p>This browser has an active restaurant session.</p>
        <button className="primary-button" disabled={busy} onClick={resume}>Continue to dashboard</button>
        <button disabled={busy} onClick={logout}>Sign out and switch accounts</button>
      </> : <>
        <p>We couldn’t check your sign-in. Check your connection and try again.</p>
        <button className="primary-button" onClick={checkSession}>Try again</button>
      </>}
      {sessionError && <p role="alert">{sessionError}</p>}
    </section>
  </main>;

  if (!owner) return <AuthScreen mode={authMode} initialEmail={authEmail} setMode={(mode, email) => { setAuthMode(mode); setAuthError(''); if (email) setAuthEmail(email); }} onEmailSend={sendEmailOtp} onEmailVerify={verifyEmailOtp} error={authError} busy={busy} />;

  const dishes = owner.dishes || [];
  const service = serviceAt();
  const availableCount = dishes.filter(dish => dish.available && inService(dish, service)).length;
  const menuUrl = `${import.meta.env.VITE_PUBLIC_URL || window.location.origin}/m/${owner.slug}`;

  return <div className="dashboard">
    <aside className="sidebar" inert={dishModal ? true : undefined}>
      <nav className="side-nav" aria-label="Restaurant workspace">
        <button aria-current={tab === 'overview' ? 'page' : undefined} className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}><BarChart3 size={17} />Overview</button>
        <button aria-current={tab === 'menu' ? 'page' : undefined} className={tab === 'menu' ? 'active' : ''} onClick={() => setTab('menu')}><UtensilsCrossed size={17} />Your menu <span className="nav-count">{dishes.length}</span></button>
        <button aria-current={tab === 'orders' ? 'page' : undefined} className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}><ShoppingBag size={17}/>Orders{pending > 0 && <span className="pending-count">{pending}</span>}</button>
        <button aria-current={tab === 'restaurant' ? 'page' : undefined} className={tab === 'restaurant' ? 'active' : ''} onClick={() => setTab('restaurant')}><Settings2 size={17} />Restaurant</button>
      </nav>
    </aside>

    <main className="dashboard-main" key={tab} inert={dishModal ? true : undefined}>
      <header className="dashboard-topbar"><div className="mobile-brand"><span className="brand-mark">m</span>MenuLive</div><div className="topbar-actions">
        <button className="icon-button sound-toggle" role="switch" aria-label="New order sound"
          aria-checked={sound.enabled} title={sound.enabled ? 'Mute new orders' : 'Enable new order sound'}
          onClick={sound.toggle}>
          {sound.enabled ? <Volume2 size={18}/> : <VolumeX size={18}/>}
          <span>Sound {sound.enabled ? 'on' : 'off'}</span>
        </button>
        <ThemeButton/><a className="icon-button" aria-label="Open live menu" title="Open live menu" href={menuUrl} target="_blank" rel="noreferrer"><ExternalLink size={17}/></a><button className="icon-button mobile-logout" disabled={busy} onClick={logout} title="Sign out"><LogOut size={16}/></button></div></header>
      <div className="dashboard-content" data-section={tab}>
        {sessionError && <p role="alert">{sessionError}</p>}
        {notice && <div className="toast" role="status"><Check size={16} />{notice}</div>}
        {tab === 'overview' && <Overview owner={owner} dishes={dishes} availableCount={availableCount} qr={qr} menuUrl={menuUrl} />}
        {tab === 'menu' && <MenuManager owner={owner} dishes={dishes} save={save} setDishModal={setDishModal} />}
        {tab === 'orders' && <Orders request={request} money={money} feed={feed}/>}
        {tab === 'restaurant' && <RestaurantSettings owner={owner} save={save} qr={qr} menuUrl={menuUrl} />}
      </div>
    </main>
    {dishModal && <DishEditor dish={dishModal === 'new' ? null : dishModal} categories={owner.categories} onClose={() => setDishModal(null)} onDelete={async id => {
      const saved = await save(`/api/dishes/${id}`, 'DELETE', {}, 'Dish removed');
      if (saved) setDishModal(null);
      return saved;
    }} onSave={async (dish, id) => {
      const saved = await save(id ? `/api/dishes/${id}` : '/api/dishes', id ? 'PATCH' : 'POST', dish, id ? 'Dish updated' : 'Dish added');
      if (saved) setDishModal(null);
      return saved;
    }} />}
  </div>;
}

function AuthScreen({ mode, initialEmail, setMode, onEmailSend, onEmailVerify, error, busy }) {

  const [pending, setPending] = useState(null);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState('');

  async function sendCode(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = { email: form.get('email').trim(), intent: mode };
    if (mode === 'register') Object.assign(payload, {
      phone: form.get('phone'), name: form.get('name'), sample: form.has('sample'),
    });
    const result = await onEmailSend(payload);
    if (mode === 'login' && result?.accountExists === false) {
      setPending(null);
      setCode('');
      setNotice('No restaurant account was found for this email. Create one below.');
      setMode('register', payload.email);
      return;
    }
    if (result) {
      setPending(payload);
      setCode('');
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    await onEmailVerify({ email: pending.email, intent: mode, code });
  }

  return <main className="auth-page">
    <section className="auth-visual"><div className="auth-visual-overlay" /><a className="brand-lockup auth-brand" href="/"><span className="brand-mark">m</span><span>MenuLive</span></a></section>
    <section className="auth-form-side"><ThemeButton/><div className="auth-form-wrap"><span className="eyebrow">{mode === 'login' ? 'Welcome back' : 'Get started'}</span><h1>{mode === 'login' ? 'Sign in' : 'Create an account'}</h1><p className="auth-intro" role={notice ? 'status' : undefined}>{notice || (mode === 'login' ? 'Sign in to keep your menu fresh.' : 'Set up your restaurant in just a moment.')}</p>

      {!pending ? <form key={mode} className="auth-form" onSubmit={sendCode}>
        {mode === 'register' && <label>Restaurant name<input name="name" placeholder="e.g. The Olive Table" required maxLength="80" /></label>}
        <label>Email address<input name="email" type="email" autoComplete="email" required maxLength="254" placeholder="you@restaurant.com" defaultValue={mode === 'register' ? initialEmail : undefined} /></label>
        {mode === 'register' && <>
          <label>Phone number<input name="phone" type="tel" autoComplete="tel" placeholder="+91 98765 43210" required maxLength="32" /></label>
          <label className="sample-choice"><input type="checkbox" name="sample" /><span>Start with the sample Italian menu</span></label>
        </>}
        {error && <div className="form-error">{error}</div>}
        <button className="primary-button auth-submit" disabled={busy}>{busy ? 'One moment...' : 'Email me a code'}<ArrowUpRight size={16} /></button>
      </form> : <form className="auth-form" onSubmit={verifyCode}>
        <div className="email-code-intro"><span>{mode === 'login' ? 'If registered, check your inbox at' : 'Check your inbox at'}</span><b>{pending.email}</b>
          <button type="button" disabled={busy} onClick={() => { setPending(null); setMode(mode); }}>Change details</button></div>
        <small>Use the latest code within five minutes.</small>
        <label>Six-digit code<input type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" required pattern="[0-9]{6}" /></label>
        {error && <div className="form-error">{error}</div>}

        <button className="primary-button auth-submit" disabled={busy || code.length !== 6}>{busy ? 'Verifying...' : mode === 'login' ? 'Verify and sign in' : 'Verify and create account'}<ArrowUpRight size={16} /></button>
        <button type="button" className="resend-code" disabled={busy} onClick={async () => { if (await onEmailSend(pending)) setCode(''); }}>Resend code</button>
      </form>}
      <div className="auth-switch">{mode === 'login' ? 'New to MenuLive?' : 'Already have an account?'} <button disabled={busy} onClick={() => { setPending(null); setCode(''); setNotice(''); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button></div>
      <div className="auth-security"><ShieldCheck size={15} /> Your restaurant data stays yours.</div>
    </div></section>
  </main>;
}

function Overview({ owner, dishes, availableCount, qr, menuUrl }) {
  const views = owner.stats?.views || 0;
  const hours = owner.stats?.hours || {};
  const maxHour = Math.max(1, ...Array.from({ length: 12 }, (_, i) => (hours[2 * i] || 0) + (hours[2 * i + 1] || 0)));
  const bestHours = Object.entries(hours).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const popular = dishes.filter(dish => owner.stats?.dishes?.[dish.id])
    .sort((a, b) => owner.stats.dishes[b.id] - owner.stats.dishes[a.id]);
  const maxDishViews = popular.length ? owner.stats.dishes[popular[0].id] : 0;
  const tied = popular.length > 1 && owner.stats.dishes[popular[1].id] === maxDishViews;
  const service = serviceAt();
  return <>
    <div className="page-heading">
      <span className="eyebrow">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      <h1>{owner.name}</h1>
    </div>
    <section className="hero">
      <div className="spread"><span>Menu views</span><span className="live-indicator"><i className="live-dot"/> Live</span></div>
      <strong className="hero-number">{views.toLocaleString('en-IN')}</strong>
      <p>All menu opens, including repeat visits</p>
      <a className="primary-button" href={menuUrl} target="_blank" rel="noreferrer">Open live menu <ArrowUpRight size={18}/></a>
    </section>
    <div className="stats-grid">
      <article className="stat-card">
        <span>On your menu</span><strong>{dishes.length} <small>{dishes.length === 1 ? 'dish' : 'dishes'}</small></strong>
        <small>{owner.categories.length} {owner.categories.length === 1 ? 'category' : 'categories'}</small>
      </article>
      <article className="stat-card">
        <span>Available now</span><strong>{availableCount} <small>of {dishes.length}</small></strong>
        <small>{service.name === 'All day' ? 'All-day menu' : service.name + ' service'}</small>
      </article>
    </div>
    {!!dishes.length && <section className="panel">
      <div className="spread"><h2>Availability</h2><small>{dishes.length - availableCount} unavailable</small></div>
      <div className="segments" aria-hidden="true">{dishes.map(dish =>
        <i key={dish.id} className={dish.available && inService(dish, service) ? 'stocked' : ''}/>)}</div>
    </section>}
    <section className="panel">
      <h2>Dish details opened</h2>
      <small>Counts each tap to open a dish. Adding directly to the cart skips this step.</small>
      {popular.length ? popular.map(dish => {
        const count = owner.stats.dishes[dish.id];
        return <div className="popular-row" key={dish.id}>
          <DishPhoto dish={dish}/>
          <div><b>{dish.name}</b>
            <div className="spread"><small>{count} {count === 1 ? 'open' : 'opens'}</small>{count === maxDishViews && <span className="tag">{tied ? 'Tied for most opens' : 'Most opened'}</span>}</div>
            <div className="meter"><i style={{ width: count / maxDishViews * 100 + '%' }}/></div>
          </div>
        </div>;
      }) : <p>{dishes.length ? 'Share your menu to see which dishes guests open most.' : 'Add a dish in Your menu to start tracking views.'}</p>}
    </section>
    <section className="panel">
      <h2>Browsing hours</h2>
      {bestHours.length ? <>
        <small>Visits by time of day in India</small>
        {Array.from({ length: 12 }, (_, index) => {
          const hour = (index * 2 + 8) % 24;
          const count = Number(hours[hour] || 0) + Number(hours[hour + 1] || 0);
          const time = h => (h % 12 || 12) + (h % 24 < 12 ? ' am' : ' pm');
          return count > 0 && <div className="hour-row" key={hour}>
            <small>{time(hour)} – {time(hour + 2)}</small>
            <div className="meter"><i style={{ width: count / maxHour * 100 + '%' }}/></div><span>{count}</span>
          </div>;
        })}
      </> : <p>Share your menu to see when guests visit.</p>}
    </section>
    <section className="panel qr-card">
      <h2>Menu QR code</h2>
      <p>{/127\.0\.0\.1|localhost/.test(menuUrl) ? 'Use your public address before printing.' : 'Print this code for your tables. It stays the same when you edit your menu.'}</p>
      {qr && <a className="qr-download" href={qr} download={owner.slug + '-menu-qr.png'}>
        <img src={qr} alt="Menu QR code"/><span><ArrowDownToLine size={16}/>Download QR code</span>
      </a>}
    </section>
  </>;
}

function MenuManager({ owner, dishes, save, setDishModal }) {
  const [filter, setFilter] = useState('All dishes');
  const [saving, setSaving] = useState('');
  const [undo, setUndo] = useState(null);

  async function changeAvailability(dish, available, restoring = false) {
    if (saving) return;
    setSaving(dish.id);
    try {
      const ok = await save('/api/dishes/' + dish.id, 'PATCH', { available },
        dish.name + (available ? ' is available' : ' marked sold out'));
      if (ok) setUndo(restoring ? null : { id: dish.id, available: !available });
    } finally {
      setSaving('');
    }
  }
  const last = dishes.find(d => d.id === undo?.id && d.available !== undo.available);
  const [search, setSearch] = useState('');
  const stocked = dishes.filter(dish => dish.available).length;
  const filters = [['All dishes', dishes.length], ['Available', stocked], ['Sold out', dishes.length - stocked]];
  const shown = dishes.filter(dish => (filter === 'All dishes' || (filter === 'Available' ? dish.available : !dish.available)) && `${dish.name} ${dish.category}`.toLowerCase().includes(search.toLowerCase()));
  return <>
    <div className="page-heading"><div><h1>Your menu</h1><p>Manage dishes, prices and availability.</p></div><button className="primary-button" onClick={() => setDishModal('new')}><Plus size={17} />Add a dish</button></div>
    <div className="menu-summary-strip"><div><span className="live-dot" /><b>Live menu</b><span>Customers see changes on their next menu refresh</span></div><a href={`/m/${owner.slug}`} target="_blank" rel="noreferrer">Open live menu <ArrowUpRight size={14} /></a></div>
    <section className="panel menu-table-panel"><div className="table-toolbar"><div className="table-tabs" role="group" aria-label="Dish availability">
        {filters.map(([item, count]) => (
          <button key={item} aria-pressed={filter === item} className={filter === item ? 'active' : ''} onClick={() => setFilter(item)}>
            {item} <span>{count}</span>
          </button>
        ))}
      </div><label className="table-search"><Search size={15} /><input aria-label="Search dishes" placeholder="Search dishes" value={search} onChange={event => setSearch(event.target.value)} /></label></div>
      {last && <div className="availability-undo" role="status">
        <span>{last.name} · {last.available ? 'Available' : 'Sold out'}</span>
        <button disabled={!!saving} onClick={() => changeAvailability(last, undo.available, true)}>Undo</button>
      </div>}
      <div className="dish-table">
        {shown.map((dish, index) => <div className="table-row" key={dish.id}><div className="table-dish"><DishPhoto dish={dish} index={dishes.indexOf(dish)} /><span><b>{dish.name}</b><small>{dish.veg ? 'Vegetarian' : 'Non-vegetarian'}{dish.featured ? ' · House favourite' : ''} · {dish.meals?.length ? dish.meals.join(' / ') : 'All day'}</small></span></div><strong className="table-price">{money(dish.price)}</strong>
          <div className="stock-control" data-available={dish.available}>
            <span>{dish.available ? 'Available' : 'Sold out'}</span>
            <button type="button" disabled={!!saving} className={dish.available ? 'stop-sale' : 'resume-sale'}
              aria-label={(dish.available ? 'Mark sold out' : 'Make available') + ' – ' + dish.name}
              onClick={() => changeAvailability(dish, !dish.available)}>
              {saving === dish.id ? 'Saving…' : dish.available ? 'Mark sold out' : 'Make available'}
            </button>
          </div>
          <button className="icon-button edit-dish" onClick={() => setDishModal(dish)} title={`Edit ${dish.name}`}><Pencil size={15} /></button></div>)}
        {!shown.length && <div className="table-empty"><Search size={20} /><span>{dishes.length ? 'Try a different filter or search.' : 'Choose Add a dish to start your menu.'}</span></div>}
      </div>
      <div className="table-footer"><span>Showing {shown.length} of {dishes.length} dishes</span><span><span className="live-dot" /> Changes save directly to your live menu</span></div>
    </section>
  </>;
}

function RestaurantSettings({ owner, save, qr, menuUrl }) {
  const [categories, setCategories] = useState(owner.categories.join(', '));
  const [logo, setLogo] = useState('');
  const [cover, setCover] = useState('');
  const [profile, setProfile] = useState({ name: owner.name, location: owner.location, tagline: owner.tagline, offer: owner.offer, tableLimit: String(owner.tableLimit ?? '') });
  useEffect(() => { setProfile({ name: owner.name, location: owner.location, tagline: owner.tagline, offer: owner.offer, tableLimit: String(owner.tableLimit ?? '') }); setCategories(owner.categories.join(', ')); }, [owner]);
  async function submit(event) {
    event.preventDefault();
    const names = categories.split(',').map(name => name.trim()).filter(Boolean);
    if (!names.length) { window.alert('Add at least one category.'); return; }
    if (profile.tableLimit && !validTable(profile.tableLimit)) { window.alert('Enter a positive whole number of tables.'); return; }
    const tableLimit = profile.tableLimit ? Number(profile.tableLimit) : null;
    const saved = await save('/api/owner', 'PATCH', { ...profile, tableLimit, categories: names, ...(logo ? { logo } : {}), ...(cover ? { cover } : {}) }, 'Restaurant details saved');
    if (saved) { setLogo(''); setCover(''); }
  }
  return <>
    <div className="page-heading"><div><h1>Your restaurant</h1><p>Update the details guests see on your menu.</p></div><a className="secondary-button" href={menuUrl} target="_blank" rel="noreferrer"><Eye size={16} />Open live menu</a></div>
    <div className="settings-layout">
      <form className="panel settings-panel" onSubmit={submit}><div className="panel-heading settings-heading"><div><h2>Restaurant details</h2></div><span className="settings-lock"><ShieldCheck size={14} /> Saved securely</span></div>
        <div className="settings-fields"><label>Restaurant name<input value={profile.name} maxLength="80" required onChange={event => setProfile({ ...profile, name: event.target.value })} /></label><label>Location<input value={profile.location || ''} maxLength="120" placeholder="Neighbourhood, city" onChange={event => setProfile({ ...profile, location: event.target.value })} /></label>
          <label className="full-field">Number of tables
            <input inputMode="numeric" pattern="[1-9][0-9]*" placeholder="e.g. 10" value={profile.tableLimit}
              onChange={event => setProfile({ ...profile, tableLimit: event.target.value })}/>
            <small>Tables start at 1. Leave blank for no upper limit.</small>
          </label>
          <label className="full-field">A little about your place<input value={profile.tagline || ''} maxLength="120" placeholder="Italian kitchen & bar" onChange={event => setProfile({ ...profile, tagline: event.target.value })} /></label><label className="full-field">Special offer<input value={profile.offer || ''} maxLength="160" placeholder="e.g. 20% off all pastas, every Tuesday" onChange={event => setProfile({ ...profile, offer: event.target.value })} /><small>Appears at the top of your customer menu.</small></label><label className="full-field">Menu categories<input value={categories} onChange={event => setCategories(event.target.value)} /><small>Comma-separated. Move dishes out of a category before removing it.</small></label></div>
        <div className="upload-row"><UploadField label="Restaurant logo" value={owner.logo} onChange={setLogo} /><UploadField label="Cover photograph" value={owner.cover} onChange={setCover} /></div>
        <div className="settings-submit"><span>PNG, JPEG or WebP · up to 2 MB</span><button className="primary-button"><Check size={15} />Save changes</button></div>
      </form>
      <aside className="settings-aside"><section className="panel qr-settings"><span className="eyebrow">Print ready</span><h3>Your menu QR</h3><p>One code, forever. Even when the menu changes.</p>{qr && <img src={qr} alt="Permanent QR code for your menu" />}<a className="secondary-button" href={qr || '#'} download={`${owner.slug}-menu-qr.png`}><ArrowDownToLine size={15} />Download QR</a><div className="slug-row"><span>Menu address</span><button onClick={() => navigator.clipboard?.writeText(menuUrl)} title="Copy menu address"><Copy size={14} /></button><small>{menuUrl.replace(window.location.origin, '')}</small></div></section>
      <section className="permanent-note"><span><ShieldCheck size={16} /></span><div><b>Your QR stays the same.</b><p>Your guests always land on the latest version of your menu.</p></div></section></aside>
    </div>
  </>;
}

function UploadField({ label, value, onChange }) {
  const [preview, setPreview] = useState('');
  function handle(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { window.alert('Choose a PNG, JPEG or WebP up to 2 MB.'); event.target.value = ''; return; }
    const reader = new FileReader();
    reader.onload = () => { setPreview(reader.result); onChange(reader.result); };
    reader.readAsDataURL(file);
  }
  return <label className="upload-field"><span>{label}</span><div className="upload-box">{preview || value ? <img src={preview || value} alt="Upload preview" /> : <span className="upload-icon"><ImagePlus size={18} /></span>}<div><b>{preview || value ? 'Replace image' : 'Choose an image'}</b><small>PNG, JPG or WebP</small></div><input type="file" accept="image/png,image/jpeg,image/webp" onChange={handle} /></div></label>;
}

function DishEditor({ dish, categories, onClose, onSave, onDelete }) {
  const [form, setForm] = useState(dish ? { ...dish } : { name: '', description: '', category: categories[0] || '', price: '', veg: true, featured: false, available: true, image: '' });
  const [imagePreview, setImagePreview] = useState(dish?.image || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  function set(key, value) { setForm(previous => ({ ...previous, [key]: value })); }
  function photo(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { setError('Choose a PNG, JPEG or WebP image up to 2 MB.'); return; }
    const reader = new FileReader(); reader.onload = () => { set('image', reader.result); setImagePreview(reader.result); }; reader.readAsDataURL(file);
  }
  async function submit(event) {
    event.preventDefault(); setSaving(true); setError('');
    const { id, ...fields } = form;
    const ok = await onSave({ ...fields, price: Number(form.price) }, id);
    if (!ok) setError('We couldn’t save that dish. Check the details and try again.');
    setSaving(false);
  }
  async function remove() {
    if (!window.confirm(`Remove ${dish.name} from your menu?`)) return;
    setSaving(true);
    const ok = await onDelete(dish.id);
    if (!ok) setError('We couldn’t remove that dish. Please try again.');
    setSaving(false);
  }
  return <div className="modal-backdrop" onKeyDown={e => { if (e.key === "Escape") onClose(); }} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="dish-modal" role="dialog" aria-modal="true" aria-labelledby="dish-modal-title"><div className="modal-head"><div><h2 id="dish-modal-title">{dish ? 'Edit dish' : 'New dish'}</h2></div><button autoFocus className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <form onSubmit={submit}><label className="photo-upload"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={photo} /><span className="photo-preview">{imagePreview ? <DishPhoto dish={{ image: imagePreview }}/>  : <ImagePlus size={21} />}</span><span><b>{imagePreview ? 'Change dish photo' : 'Add a food photograph'}</b><small>PNG, JPEG or WebP · up to 2 MB</small></span><Upload size={15} /></label>
      <div className="editor-grid"><label>Dish name<input value={form.name} onChange={event => set('name', event.target.value)} maxLength="80" required placeholder="e.g. Wild mushroom risotto" /></label><label>Price (₹)<input type="number" value={form.price} onChange={event => set('price', event.target.value)} min="0" max="999999.99" step="0.01" required placeholder="395" /></label><label>Category<select value={form.category} onChange={event => set('category', event.target.value)}>{categories.map(category => <option key={category}>{category}</option>)}</select></label><label>Description<textarea rows={3} value={form.description} onChange={event => set('description', event.target.value)} maxLength="400" placeholder="A few words about what makes it special" /></label></div>
      <fieldset className="meal-options">
        <legend>Serving times · IST</legend>
        <button type="button" aria-pressed={!form.meals?.length} onClick={() => set('meals', [])}>All day</button>
        {periods.map(({ name, label }) => {
          const meals = form.meals || [];
          const selected = meals.includes(name);
          return <button key={name} type="button" aria-pressed={selected}
            onClick={() => set('meals', selected ? meals.filter(m => m !== name) : [...meals, name])}>
            {name}<small>{label}</small>
          </button>;
        })}
      </fieldset>
      <div className="editor-options"><label className="check-option"><input type="checkbox" checked={form.veg} onChange={event => set('veg', event.target.checked)} /><span className="veg-dot" />Vegetarian</label><label className="check-option"><input type="checkbox" checked={form.featured} onChange={event => set('featured', event.target.checked)} /><Star size={15} />House favourite</label><label className="check-option"><input type="checkbox" checked={form.available} onChange={event => set('available', event.target.checked)} /><span className="live-dot" />Available now</label></div>
      {error && <div className="form-error">{error}</div>}
      <div className="modal-actions">{dish && <button type="button" className="delete-button" onClick={remove} disabled={saving}><Trash2 size={15} />Remove dish</button>}<span /><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving...' : dish ? 'Save changes' : 'Add to menu'}<ArrowUpRight size={15} /></button></div>
    </form></section></div>;
}

createRoot(document.getElementById('root')).render(<App />);
