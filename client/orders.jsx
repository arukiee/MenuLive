import React, { useEffect, useRef, useState } from 'react';
import { Ban, Check, ChefHat, CircleCheck, Ellipsis, ShoppingBag, X } from 'lucide-react';
import './orders.css';
import { validTable, tableHint } from '../shared/tables.js';

const send = (body, method = 'POST') => ({ method, body: JSON.stringify(body) });
const steps = { Placed: 'Preparing', Preparing: 'Ready', Ready: 'Served' };
const labels = { Preparing: 'Start preparing', Declined: 'Decline order', Ready: 'Mark ready', Served: 'Mark served' };
const icons = { Preparing: ChefHat, Ready: Check, Served: CircleCheck, Declined: Ban };

function Sheet({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog className="order-sheet" ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); close(); }}>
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

function Ticket({ order, money, update, move }) {
  const [review, setReview] = useState(null);
  const [armed, setArmed] = useState(false);
  // Ignore a second tap when a confirmation opens under the same finger.
  useEffect(() => {
    setArmed(false);
    if (!review || review === 'options') return;
    const timer = setTimeout(() => setArmed(true), 650);
    return () => clearTimeout(timer);
  }, [review]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const next = update && steps[order.status];
  const Icon = icons[next];
  const decline = review === 'Declined';
  const shortId = order._id.slice(0, 8);
  useEffect(() => { setReview(null); setError(''); }, [order.status, order.table]);
  async function confirm() {
    if (saving || !armed || !review) return;
    setSaving(true);
    try {
      await update(order._id, review, order.table);
      setReview(null);
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  }
  return <article className="order-ticket">
    {!update && <b>{order.restaurantName || order.slug}</b>}
    <div className="order-line"><b>Table {order.table}</b><strong>{order.status}</strong>
      {next === 'Preparing' && <button className="ticket-options" disabled={saving} aria-haspopup="dialog"
        aria-label={'More options for table ' + order.table} title="More order options"
        onClick={() => setReview('options')}><Ellipsis size={21}/></button>}
    </div>
    <small>#{shortId} · {new Date(order.createdAt).toLocaleString()}</small>
    {order.previousTable && <p role="status">Moved from table {order.previousTable} to {order.table}</p>}
    {move && (next || order.status === 'Placed') && <TableCorrection key={order.table} order={order} move={move}/>}
    {!update && ['Preparing', 'Ready'].includes(order.status) && <p>Wrong table? Ask staff to change it.</p>}
    {order.items.map(line => <div key={line.id} className="order-line">
      <span>{line.quantity} × {line.name}</span><span>{money(line.quantity * line.price)}</span>
    </div>)}
    <div className="order-line"><b>Total</b><b>{money(order.total)}</b></div>
    {next && <div className="ticket-action">
      <button className="order-btn" disabled={saving} aria-haspopup="dialog" onClick={() => setReview(next)}>
        <Icon size={18}/>{labels[next]}
      </button>
    </div>}
    {review && <Sheet key={review} title={review === 'options' ? 'Order options' : labels[review] + '?'}
      close={() => { if (!saving) { setReview(null); setError(''); } }}>
      <div className="ticket-review">
        <b>Table {order.table} · #{shortId}</b>
        {order.items.map(item => <div key={item.id}>{item.quantity} × {item.name}</div>)}
        <b>Total {money(order.total)}</b>
      </div>
      {review === 'options' ?
        <button className="review-decline" onClick={() => setReview('Declined')}><Ban size={17}/>Decline order…</button>
        : <>
          <p>{decline ? 'The customer will see this order as declined. This cannot be undone.' :
            'The customer will see the status change to ' + review + '.'}</p>
          {error && <p role="alert">{error}</p>}
          <button className="review-cancel" disabled={saving} onClick={() => { setReview(null); setError(''); }}>
            {decline ? 'Keep order' : 'Cancel'}
          </button>
          <button className={decline ? 'review-danger' : 'order-btn review-confirm'} disabled={!armed || saving || !!error} onClick={confirm}>
            {saving ? 'Saving…' : decline ? 'Confirm decline' : labels[review] + ' · Table ' + order.table}
          </button>
        </>}
    </Sheet>}
  </article>;
}

export function Orders({ request, money, slug }) {
  const url = slug ? '/api/customer/orders/' + slug : '/api/owner/orders';
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');
  const [version, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await request(url);
        if (active) { setOrders(data); setError(''); }
      } catch (err) { if (active) setError(err.message); }
    }
    load();
    const timer = setInterval(load, 8000);
    return () => { active = false; clearInterval(timer); };
  }, [url, version]);
  async function move(order, table) {
    const result = await request(url + '/' + order._id + '/table', send({ previous: order.table, table }, 'PATCH'));
    setOrders(list => list.map(item => item._id === order._id ? { ...item, ...result } : item));
    refresh(v => v + 1);
  }
  async function update(id, status, table) {
    await request(url + '/' + id, send({ status, table }, 'PATCH'));
    setOrders(list => list.map(order => order._id === id ? { ...order, status } : order));
    refresh(v => v + 1);
  }
  return <section className="order-list">
    {!slug && <><h2>Orders</h2><small>Active tables first · Refreshes every 8 seconds</small></>}
    {error && <p role="alert">{error}</p>}
    {!orders && !error && <p>Loading orders…</p>}
    {orders?.length === 0 && <p>{slug ? 'No orders at this café during this visit.' : 'No orders yet.'}</p>}
    <div className="ticket-grid">{orders?.map(order => <Ticket key={order._id} order={order} money={money} move={move} update={slug ? null : update}/>)}</div>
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
  function place(event) {
    event.preventDefault();
    if (!user) return login(true);
    if (invalidTable) return setError(tableHint(menu.tableLimit));
    if (!demo && !window.confirm('Place this order at ' + menu.name + ' for table ' + table.trim() + '?\nTotal ' + money(total) + '\nCheck the number on your table before confirming.')) return;
    run(async () => {
      const items = lines.map(l => ({ id: l.id, quantity: l.quantity, price: l.dish.price }));
      const result = await request('/api/customer/orders/' + slug, send({ id: id.current, table, items }));
      setReceipt(result); setCart({}); id.current = newId(); open(demo ? 'Demo complete' : 'Order placed');
    });
  }
  const cartButton = <button className="order-btn" onClick={() => show('Your cart')}><ShoppingBag size={15}/> Cart ({count})</button>;
  return {
    add: dish => { change(dish.id, 1); show('Your cart'); },
    header: <div className="cart-nav">
      <button onClick={() => user ? show('My orders') : login(false)}>{user ? 'My orders' : 'Customer login'}</button>{cartButton}
    </div>,
    panel: <>
      {!!count && !page && <button className="order-btn cart-float" onClick={() => show('Your cart')}>View cart ({count}) · {money(total)}</button>}
      {page && <Sheet title={page} close={() => { setOfferStatus(''); show(''); }}>
        {offerStatus && <p role="status">{offerStatus === 'sent' ? 'Offer emailed separately.' :
          offerStatus === 'limited' ? 'One offer email per café per day.' : 'Signed in. Offer email unavailable.'}</p>}
        {page === 'Customer login' && <form onSubmit={e => { e.preventDefault(); sendCode(); }}>
          <p>New here? Your first code creates your customer account.</p>
          <label>Email address<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}/></label>
          {!demo && menu.offer && <label className="offer-choice">
            <input type="checkbox" checked={offerOptIn} disabled={busy} onChange={e => setOfferOptIn(e.target.checked)}/>
            <span>Email me the current offer from {menu.name} once after sign-in. <small>Optional · One email per day at most</small></span>
          </label>}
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
            await request('/api/customer/logout', send({})); setUser(''); setEmail(''); setCart({}); setTable(''); open('');
          })}>Sign out</button>
          <Orders {...{ slug, request, money }}/>
        </>}
        {page === 'Your cart' && (!count ? <p>Your cart is empty. Choose a dish to get started.</p> : <form onSubmit={place}>
          <p>{menu.name}</p>
          {lines.map(({ id, quantity, dish }) => <div key={id} className="cart-row">
            <b>{dish?.name || 'No longer on this menu'}</b>
            <div className="order-line">
              <span>{dish?.available ? money(dish.price * quantity) : 'Unavailable'}</span>
              <div><button disabled={busy} type="button" aria-label="Decrease quantity" onClick={() => change(id, -1)}>−</button>
              {quantity}<button type="button" disabled={busy || !dish?.available || quantity >= 20} aria-label="Increase quantity" onClick={() => change(id, 1)}>+</button>
              <button disabled={busy} type="button" onClick={() => change(id, -quantity)}>Remove</button></div>
            </div>
          </div>)}
          <div className="order-line"><b>Total</b><b>{money(total)}</b></div>
          <p>{demo ? 'Demo only · Receipt available during this visit. No order goes to a restaurant.' : 'Dine in · Pay at the restaurant'}</p>
          {user && <label>Table number
            <input required inputMode="numeric" maxLength={30} value={table} aria-describedby="table-hint"
              aria-invalid={!!table && invalidTable} onChange={e => { setTable(e.target.value); setError(''); id.current = newId(); }}/>
            <small id="table-hint" role={table && invalidTable ? 'alert' : undefined}>{tableHint(menu.tableLimit)}</small>
          </label>}
          <button className="order-btn" disabled={busy || (user && invalidTable) || lines.some(l => !l.dish?.available)}>{!user ? 'Sign in to order' : demo ? 'Place demo order' : 'Place order'}</button>
        </form>)}
        {['Order placed', 'Demo complete'].includes(page) && <>
          <p>{demo ? 'Demo receipt saved for this visit. No order was sent to a restaurant.' : 'Your restaurant received the order. Check My orders for updates.'}</p>
          <Ticket order={receipt} money={money}/>
          <button className="order-btn" onClick={() => show('My orders')}>View my orders</button>
        </>}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="continue-menu" onClick={() => show('')}>Back to menu</button>
      </Sheet>}
    </>,
  };
}
