import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Ban, Check, ChefHat, CircleCheck, ShoppingBag, X } from 'lucide-react';
import './orders.css';
import { tappedBackdrop } from './dialog.js';
import { validTable, tableHint } from '../shared/tables.js';

const send = (body, method = 'POST') => ({ method, body: JSON.stringify(body) });
const steps = { Placed: 'Preparing', Preparing: 'Ready', Ready: 'Served' };
const labels = { Preparing: 'Prepare', Ready: 'Mark ready', Served: 'Mark served' };
const icons = { Preparing: ChefHat, Ready: Check, Served: CircleCheck };

function Sheet({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  const swipeable = title === 'My orders' || title === 'Order placed' || title === 'Demo complete';
  const onDismiss = useRef(close);
  useEffect(() => { onDismiss.current = close; }, [close]);
  useEffect(() => {
    const sheet = ref.current;
    sheet.scrollTop = 0;
    if (!swipeable) return;
    let start, distance = 0;
    function reset() {
      start = null;
      distance = 0;
      sheet.removeAttribute('data-dragging');
      sheet.style.removeProperty('--pull');
    }
    function begin(event) {
      reset();
      if (event.touches.length === 1 && sheet.scrollTop <= 0 && !event.target.closest('input,textarea,select')) {
        start = event.touches[0];
      }
    }
    function move(event) {
      if (!start) return;
      const finger = event.touches[0];
      const dy = finger.clientY - start.clientY;
      if (!distance && Math.abs(dy) < 6) return;
      if (dy <= 0 || Math.abs(finger.clientX - start.clientX) > dy || sheet.scrollTop > 0) return reset();
      if (event.cancelable) event.preventDefault();
      distance = dy;
      sheet.dataset.dragging = 'true';
      sheet.style.setProperty('--pull', distance + 'px');
    }
    function end() {
      const dismiss = distance >= 72;
      reset();
      if (dismiss) onDismiss.current();
    }
    sheet.addEventListener('touchstart', begin);
    sheet.addEventListener('touchmove', move, { passive:false });
    sheet.addEventListener('touchend', end);
    sheet.addEventListener('touchcancel', reset);
    return () => {
      reset();
      sheet.removeEventListener('touchstart', begin);
      sheet.removeEventListener('touchmove', move);
      sheet.removeEventListener('touchend', end);
      sheet.removeEventListener('touchcancel', reset);
    };
  }, [title, swipeable]);
  return <dialog className="order-sheet" ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); close(); }}
    onClick={event => { if (tappedBackdrop(event)) close(); }}>
    {swipeable && <span className="sheet-grip" aria-hidden="true"/>}
    <div className="order-line"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={close}><X size={18}/></button></div>
    {children}
  </dialog>;
}

function TableCorrection({ order, move }) {
  const [value, setValue] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event) {
    event.preventDefault();
    const table = value.trim();
    if (!validTable(table) || table === order.table) return setError('Enter a different positive table number.');
    if (!window.confirm('Move order #' + order._id.slice(0, 8) + ' from table ' + order.table + ' to table ' + table + '?')) return;
    setBusy(true);
    try { await move(order, table); setValue(null); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return value === null ?
    <button className="change-seat" onClick={() => { setValue(''); setError(''); }}>Change table</button> :
    <form className="change-seat-form" onSubmit={submit}>
      <label>New table number<input inputMode="numeric" required value={value}
        onChange={e => { setValue(e.target.value); setError(''); }}/></label>
      {error && <p role="alert">{error}</p>}
      <button className="change-seat" type="button" disabled={busy} onClick={() => setValue(null)}>Cancel</button>
      <button className="order-btn" disabled={busy}>Review change</button>
    </form>;
}

const progress = ['Placed', 'Preparing', 'Ready', 'Served'];

function OrderProgress({ status }) {
  if (!progress.includes(status)) return null;
  return <ol className="order-progress" aria-label="Order progress">
    {progress.map((step, index) => <li key={step}
      aria-current={step === status ? 'step' : undefined}
      className={index <= progress.indexOf(status) ? 'reached' : ''}>{step}</li>)}
  </ol>;
}

function Ticket({ order, money, update, move }) {
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const next = update && steps[order.status];
  const Icon = icons[next];
  const shortId = order._id.slice(0, 8);
  useEffect(() => { setError(''); }, [order.status, order.table]);
  async function advance(status) {
    if (saving) return;
    setSaving(status);
    setError('');
    try { await update(order._id, status, order.table); }
    catch (err) { setError(err.message); }
    finally { setSaving(''); }
  }
  return <article className="order-ticket">
    {!update && <b>{order.restaurantName || order.slug}</b>}
    <div className="order-line"><b>Table {order.table}</b><strong aria-live="polite">{order.status}</strong>
    </div>
    {!update && <OrderProgress status={order.status}/>}
    {next === 'Preparing' && <button className="ticket-decline" disabled={!!saving}
      onClick={() => advance('Declined')}><Ban size={16}/>{saving === 'Declined' ? 'Declining…' : 'Decline'}</button>}
    <small>#{shortId} · {new Date(order.createdAt).toLocaleString()}</small>
    {order.previousTable && <p role="status">Moved from table {order.previousTable} to {order.table}</p>}
    {move && (next || order.status === 'Placed') && <TableCorrection key={order.table} order={order} move={move}/>}
    {!update && ['Preparing', 'Ready'].includes(order.status) && <p>Wrong table? Ask staff to change it.</p>}
    {order.items.map(line => <div key={line.id} className="order-line">
      <span>{line.quantity} × {line.name}</span><span>{money(line.quantity * line.price)}</span>
    </div>)}
    <div className="order-line"><b>Total</b><b>{money(order.total)}</b></div>
    {error && <p role="alert">{error}</p>}
    {next && <div className="ticket-action">
      <button className="order-btn" disabled={!!saving} onClick={() => advance(next)}>
        <Icon size={18}/>{saving === next ? 'Saving…' : labels[next]}
      </button>
    </div>}
  </article>;
}

function useOrderFeed(request, url, watch = true) {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!url) {
      setOrders(null);
      setError('');
      return;
    }
    let active = true;
    let loading = false;
    async function load() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const data = await request(url);
        if (active) { setOrders(data); setError(''); }
      } catch (err) { if (active) setError(err.message); }
      finally { loading = false; }
    }
    load();
    const timer = watch && setInterval(load, 8000);
    document.addEventListener('visibilitychange', load);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', load); };
  }, [url, version, watch, request]);
  async function move(order, table) {
    const result = await request(url + '/' + order._id + '/table', send({ previous: order.table, table }, 'PATCH'));
    setOrders(list => list.map(item => item._id === order._id ? { ...item, ...result } : item));
    refresh(v => v + 1);
  }
  return { orders, setOrders, error, refresh, move, url };
}

export function Orders({ request, money }) {
  const feed = useOrderFeed(request, '/api/owner/orders');
  return <OrderList feed={feed} money={money} request={request}/>;
}

function OrderList({ feed, request, money, slug }) {
  const { orders, setOrders, error, refresh, move, url } = feed;
  const [history, setHistory] = useState(false);
  const current = orders?.filter(order => steps[order.status]) ?? [];
  const past = orders?.filter(order => !steps[order.status]) ?? [];
  const visible = history ? past : current;
  // The next ticket can shift under a finger after a decline.
  const lastTap = useRef(0);
  async function update(id, status, table) {
    if (Date.now() - lastTap.current < 600) return;
    lastTap.current = Date.now();
    await request(url + '/' + id, send({ status, table }, 'PATCH'));
    setOrders(list => list.map(order => order._id === id ? { ...order, status } : order));
    refresh(v => v + 1);
  }
  return <section className="order-list">
    {!slug && <><h1>Orders</h1><small>Refreshes every 8 seconds</small></>}
    <div className="order-views" role="group" aria-label="Order view">
      <button type="button" aria-pressed={!history} onClick={() => setHistory(false)}>Current ({current.length})</button>
      <button type="button" aria-pressed={history} onClick={() => setHistory(true)}>History ({past.length})</button>
    </div>
    {history && !slug && <small>Latest 30 served or declined orders</small>}
    {error && <p role="alert">{error}</p>}
    {!orders && !error && <p>Loading orders…</p>}
    {orders && !visible.length && <p role="status">{history ? 'Completed orders will appear here. Check Current for active orders.' : slug ? 'Choose a dish from the menu to start an order.' : 'Share your live menu to start receiving orders.'}
      {!history && past.length > 0 && ' See History for past orders.'}</p>}
    <div className="ticket-grid">{visible.map(order => <Ticket key={order._id} order={order} money={money} move={move} update={slug ? null : update}/>)}</div>
  </section>;
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), n => n.toString(16).padStart(2, '0')).join('');
}

export function useCart(slug, menu, request, money, demo) {
  const key = 'bag:' + slug;
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(key)) || {}; } catch { return {}; }
  });
  const [page, open] = useState('');
  const [user, setUser] = useState('');
  const [email, setEmail] = useState('');
  const [table, setTable] = useState('');
  const invalidTable = !validTable(table.trim(), menu?.tableLimit);
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkout, setCheckout] = useState(false);
  const [offerOptIn, setOfferOptIn] = useState(false);
  const [offerStatus, setOfferStatus] = useState('');
  const [tracking, setTracking] = useState(false);
  const feed = useOrderFeed(request, user ? '/api/customer/orders/' + slug : null,
    tracking || page === 'My orders');
  const active = feed.orders?.filter(order => steps[order.status]) || [];
  const latest = feed.orders?.find(order => order._id === receipt?._id) || receipt;
  useEffect(() => {
    if (feed.orders) setTracking(active.length > 0);
  }, [feed.orders, active.length]);
  const id = useRef(newId());
  useEffect(() => { request('/api/customer/me').then(r => setUser(r.email)).catch(() => {}); }, []);
  useEffect(() => { try { sessionStorage.setItem(key, JSON.stringify(cart)); } catch {} }, [cart, key]);
  const lines = Object.entries(cart).map(([id, quantity]) => ({
    id, quantity, dish: menu?.dishes.find(d => d.id === id),
  }));
  const count = lines.reduce((sum, l) => sum + l.quantity, 0);
  const total = lines.reduce((sum, l) => sum + (l.dish?.available ? Math.round(l.dish.price * 100) * l.quantity : 0), 0) / 100;
  function change(item, amount) {
    id.current = newId();
    setCart(old => {
      const next = { ...old, [item]: Math.min(20, (old[item] || 0) + amount) };
      if (next[item] <= 0) delete next[item];
      return next;
    });
  }
  function show(value) { if (!busy) { setError(''); open(value); } }
  function login(fromCart) {
    setOfferOptIn(false);
    setOfferStatus('');
    setCheckout(fromCart);
    show('Customer login');
  }
  async function run(action) {
    setBusy(true); setError('');
    try { await action(); }
    catch (err) { setError(err.message); if (err.message.includes('sign in as a customer')) setUser(''); }
    finally { setBusy(false); }
  }
  const auth = { intent: 'customer', email, slug, offerOptIn: !!menu?.offer && !demo && offerOptIn };
  function sendCode() {
    return run(async () => { await request('/api/email/send', send(auth)); open('Check your email'); });
  }
  function verify(event) {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get('code');
    run(async () => {
      const result = await request('/api/email/verify', send({ ...auth, code }));
      setOfferStatus(result.offerStatus || '');
      setUser(result.email); open(checkout ? 'Your cart' : 'My orders');
    });
  }
  function selectTable(value) {
    if (busy || value === table) return;
    setTable(value);
    setError('');
    id.current = newId();
  }
  function place(event) {
    event.preventDefault();
    if (busy || !count || lines.some(line => !line.dish?.available)) return;
    if (!user) {
      setCheckout(true);
      return sendCode();
    }
    if (invalidTable) return setError(tableHint(menu.tableLimit));
    run(async () => {
      const items = lines.map(l => ({ id: l.id, quantity: l.quantity, price: l.dish.price }));
      const result = await request('/api/customer/orders/' + slug, send({ id: id.current, table, items }));
      feed.setOrders(list => [result, ...(list || []).filter(item => item._id !== result._id)]);
      feed.refresh(v => v + 1);
      setReceipt(result); setCart({}); id.current = newId(); open(demo ? 'Demo complete' : 'Order placed');
    });
  }
  const cartButton = <button className="order-btn" onClick={() => show('Your cart')}><ShoppingBag size={15}/> Cart ({count})</button>;
  const emailFields = <>
    <label>Email address<input type="email" required autoComplete="email" disabled={busy} value={email} onChange={e => setEmail(e.target.value)}/></label>
    {!demo && menu?.offer && <label className="offer-choice">
      <input type="checkbox" checked={offerOptIn} disabled={busy} onChange={e => setOfferOptIn(e.target.checked)}/>
      <span>Email me the current offer from {menu.name} once after sign-in. <small>Optional · One email per day at most</small></span>
    </label>}
  </>;
  const limit = menu?.tableLimit;
  const unavailable = lines.some(line => !line.dish?.available);
  return {
    add: dish => {
      if (cart[dish.id] >= 20) return;
      change(dish.id, 1);
    },
    controls: dish => {
      const quantity = cart[dish.id] || 0;
      return quantity ? <div className="dish-quantity" role="group" aria-label={dish.name}>
        <button aria-label={'Decrease quantity for ' + dish.name} onClick={() => change(dish.id, -1)}>−</button>
        <span aria-live="polite">{quantity}</span>
        <button disabled={quantity >= 20} aria-label={'Increase quantity for ' + dish.name} onClick={() => change(dish.id, 1)}>+</button>
      </div> : <button className="quick-add" aria-label={'Add to cart: ' + dish.name} onClick={() => change(dish.id, 1)}>Add <span aria-hidden="true">+</span></button>;
    },
    header: <div className="cart-nav">
      <button onClick={() => user ? show('My orders') : login(false)}>{user ? 'My orders' : 'Sign in'}</button>{cartButton}
    </div>,
    floating: !page && (count > 0 ?
      <button className="order-btn cart-float" onClick={() => show('Your cart')}>
        <span aria-live="polite">{count} {count === 1 ? 'item' : 'items'}<b>{money(total)}</b></span>
        <strong>View cart <ArrowRight size={16}/></strong>
      </button> : user && active.length > 0 &&
      <button className="order-btn cart-float" onClick={() => show('My orders')}>
        <span aria-live="polite">{feed.error ? 'Reconnecting' : active.length > 1 ? active.length + ' orders' : active[0].status}</span>
        <strong>Track order <ArrowRight size={16}/></strong>
      </button>),
    panel: <>
      {page && <Sheet title={page} close={() => { setOfferStatus(''); show(''); }}>
        {offerStatus && <p role="status">{offerStatus === 'sent' ? 'Offer emailed separately.' :
          offerStatus === 'limited' ? 'One offer email per café per day.' : 'Signed in. Offer email unavailable.'}</p>}
        {page === 'Customer login' && <form onSubmit={e => { e.preventDefault(); sendCode(); }}>
          <p>New here? Your first code creates your customer account.</p>
          {emailFields}
          <button className="order-btn" disabled={busy}>Email me a code</button>
        </form>}
        {page === 'Check your email' && <form onSubmit={verify}>
          <p>Enter the code sent to {email}. It expires in five minutes.</p>
          <input required aria-label="Six-digit code" placeholder="Six-digit code" name="code" pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code"/>
          <button className="order-btn" disabled={busy}>Verify and sign in</button>
          <button type="button" disabled={busy} onClick={sendCode}>Resend</button>
          <button type="button" onClick={() => show('Customer login')}>Change email</button>
        </form>}
        {page === 'My orders' && <>
          <p>{menu.name} · Current visit<br/>{user}</p><button disabled={busy} onClick={() => run(async () => {
            await request('/api/customer/logout', send({})); setUser(''); setEmail(''); setOfferOptIn(false); setReceipt(null); setCart({}); setTable(''); open('');
          })}>Sign out</button>
          <OrderList {...{ slug, request, money, feed }}/>
        </>}
        {page === 'Your cart' && (!count ? <p>Your cart is empty. Choose a dish to get started.</p> : <form onSubmit={place}>
          <p>{menu.name}</p>
          {lines.map(({ id, quantity, dish }) => <div key={id} className="cart-row">
            <b>{dish?.name || 'No longer on this menu'}</b>
            <div className="order-line">
              <span>{dish?.available ? money(dish.price * quantity) : 'Unavailable'}</span>
              <div><button disabled={busy} type="button" aria-label={'Decrease quantity for ' + (dish?.name || 'unavailable dish')} onClick={() => change(id, -1)}>−</button>
              {quantity}<button type="button" disabled={busy || !dish?.available || quantity >= 20} aria-label={'Increase quantity for ' + (dish?.name || 'unavailable dish')} onClick={() => change(id, 1)}>+</button>
              <button disabled={busy} type="button" aria-label={'Remove ' + (dish?.name || 'unavailable dish') + ' from cart'} onClick={() => change(id, -quantity)}>Remove</button></div>
            </div>
          </div>)}
          <div className="order-line"><b>Total</b><b>{money(total)}</b></div>
          <p>{demo ? 'Demo only · Receipt available during this visit. No order goes to a restaurant.' : 'Dine in · Pay at the restaurant'}</p>
          {limit > 0 && limit <= 20 ? <fieldset disabled={busy} className="table-picker">
            <legend>Choose your table</legend>
            {Array.from({ length: limit }, (_, i) => String(i + 1)).map(number =>
              <button type="button" key={number} aria-label={'Table ' + number} aria-pressed={table === number}
                onClick={() => selectTable(number)}>{number}</button>)}
          </fieldset> : <label>Table number
            <input required={!!user} disabled={busy} inputMode="numeric" maxLength={30} value={table} aria-describedby="table-hint"
              aria-invalid={!!table && invalidTable} onChange={e => selectTable(e.target.value)}/>
            <small id="table-hint" role={table && invalidTable ? 'alert' : undefined}>{tableHint(limit)}</small>
          </label>}
          {!user && <><small>Verify your email to order. Your cart and table will be saved.</small>{emailFields}</>}
          {unavailable && <p role="alert">Remove unavailable dishes to continue.</p>}
          <button type="submit" className="order-btn" disabled={busy || (user && invalidTable) || unavailable}>
            {!user ? (busy ? 'Sending code…' : 'Email me a code') : busy ? 'Placing order…' :
              (demo ? 'Place demo order' : 'Place order') + (invalidTable ? '' : ' · Table ' + table.trim()) + ' · ' + money(total)}
          </button>
        </form>)}
        {['Order placed', 'Demo complete'].includes(page) && <>
          <p>{demo ? 'Demo receipt saved for this visit. No order was sent to a restaurant.' : 'Your order updates here every 8 seconds.'}</p>
          {feed.error && <p role="alert">{feed.error}</p>}
          <Ticket order={latest} money={money} move={demo ? null : feed.move}/>
          <button className="order-btn" onClick={() => show('My orders')}>View my orders</button>
        </>}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="continue-menu" onClick={() => show('')}>Back to menu</button>
      </Sheet>}
    </>,
  };
}
