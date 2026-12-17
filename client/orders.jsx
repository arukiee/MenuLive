import React, { useEffect, useRef, useState } from 'react';
import { ShoppingBag, X } from 'lucide-react';
import './orders.css';

const send = (body, method = 'POST') => ({ method, body: JSON.stringify(body) });
const steps = { Placed: ['Preparing', 'Declined'], Preparing: ['Ready'], Ready: ['Served'] };
const labels = { Preparing: 'Start preparing', Declined: 'Decline', Ready: 'Mark ready', Served: 'Mark served' };

function Sheet({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog className="order-sheet" ref={ref} aria-label={title} onCancel={e => { e.preventDefault(); close(); }}>
    <div className="order-line"><h2>{title}</h2><button className="icon-button" aria-label="Close" onClick={close}><X size={18}/></button></div>
    {children}
  </dialog>;
}

function Ticket({ order, money, update }) {
  return <article className="order-ticket">
    {!update && <b>{order.restaurantName || order.slug}</b>}
    <div className="order-line"><b>Table {order.table}</b><strong>{order.status}</strong></div>
    <small>#{order._id.slice(0, 8)} · {new Date(order.createdAt).toLocaleString()}</small>
    {order.items.map(line => <div key={line.id} className="order-line">
      <span>{line.quantity} × {line.name}</span><span>{money(line.quantity * line.price)}</span>
    </div>)}
    <div className="order-line"><b>Total</b><b>{money(order.total)}</b></div>
    {update && steps[order.status]?.map(status => <button className="order-btn" key={status}
      onClick={() => update(order._id, status)}>{labels[status]}</button>)}
  </article>;
}

export function Orders({ request, money, slug }) {
  const url = slug ? '/api/customer/orders' : '/api/owner/orders';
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
  async function update(id, status) {
    try { await request(url + '/' + id, send({ status }, 'PATCH')); refresh(v => v + 1); }
    catch (err) { setError(err.message); }
  }
  return <section className="order-list">
    {!slug && <><h2>Orders</h2><small>Active tables first · Refreshes every 8 seconds</small></>}
    {error && <p role="alert">{error}</p>}
    {!orders && !error && <p>Loading orders…</p>}
    {orders?.length === 0 && <p>No orders yet.</p>}
    <div className="ticket-grid">{orders?.map(order => <Ticket key={order._id} order={order} money={money} update={slug ? null : update}/>)}</div>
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
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkout, setCheckout] = useState(false);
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
  function login(fromCart) { setCheckout(fromCart); show('Customer login'); }
  async function run(action) {
    setBusy(true); setError('');
    try { await action(); }
    catch (err) { setError(err.message); if (err.message.includes('sign in as a customer')) setUser(''); }
    finally { setBusy(false); }
  }
  const auth = { intent: 'customer', email };
  function sendCode() {
    return run(async () => { await request('/api/email/send', send(auth)); open('Check your email'); });
  }
  function verify(event) {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get('code');
    run(async () => {
      const result = await request('/api/email/verify', send({ ...auth, code }));
      setUser(result.email); open(checkout ? 'Your cart' : 'My orders');
    });
  }
  function place(event) {
    event.preventDefault();
    if (!user) return login(true);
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
      {page && <Sheet title={page} close={() => show('')}>
        {page === 'Customer login' && <form onSubmit={e => { e.preventDefault(); sendCode(); }}>
          <p>New here? Your first code creates your customer account.</p>
          <label>Email address<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)}/></label>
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
          <p>{user}</p><button disabled={busy} onClick={() => run(async () => {
            await request('/api/customer/logout', send({})); setUser(''); setEmail(''); setCart({}); setTable(''); open('');
          })}>Sign out</button>
          <Orders {...{ slug, request, money }}/>
        </>}
        {page === 'Your cart' && (!count ? <p>Your cart is empty. Choose a dish to get started.</p> : <form onSubmit={place}>
          <p>{menu.name}</p>
          {lines.map(({ id, quantity, dish }) => <div key={id} className="cart-row">
            <b>{dish?.name || 'Removed dish'}</b>
            <div className="order-line">
              <span>{dish?.available ? money(dish.price * quantity) : 'Unavailable'}</span>
              <div><button disabled={busy} type="button" aria-label="Decrease quantity" onClick={() => change(id, -1)}>−</button>
              {quantity}<button type="button" disabled={busy || !dish?.available || quantity >= 20} aria-label="Increase quantity" onClick={() => change(id, 1)}>+</button>
              <button disabled={busy} type="button" onClick={() => change(id, -quantity)}>Remove</button></div>
            </div>
          </div>)}
          <div className="order-line"><b>Total</b><b>{money(total)}</b></div>
          <p>{demo ? 'Demo only · Receipt saved for 24 hours. No order goes to a restaurant.' : 'Dine in · Pay at the restaurant'}</p>
          {user && <label>Table number<input required maxLength={30} value={table} onChange={e => { setTable(e.target.value); id.current = newId(); }}/></label>}
          <button className="order-btn" disabled={busy || lines.some(l => !l.dish?.available)}>{!user ? 'Sign in to order' : demo ? 'Place demo order' : 'Place order'}</button>
        </form>)}
        {['Order placed', 'Demo complete'].includes(page) && <>
          <p>{demo ? 'Demo receipt saved for 24 hours. No order was sent to a restaurant.' : 'Your restaurant received the order. Check My orders for updates.'}</p>
          <Ticket order={receipt} money={money}/>
          <button className="order-btn" onClick={() => show('My orders')}>View my orders</button>
        </>}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className="continue-menu" onClick={() => show('')}>Back to menu</button>
      </Sheet>}
    </>,
  };
}
