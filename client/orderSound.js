import { useEffect, useRef, useState } from 'react';

function chime(context) {
  for (const [offset, frequency] of [[0, 659], [0.17, 988]]) {
    const tone = context.createOscillator();
    const volume = context.createGain();
    const start = context.currentTime + offset;
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.18, start + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
    tone.connect(volume).connect(context.destination);
    tone.start(start);
    tone.stop(start + 0.66);
  }
}

export function useOrderSound(orders) {
  const [enabled, setEnabled] = useState(() => {
    try { return localStorage.getItem('menulive-order-sound') !== 'off'; }
    catch { return true; }
  });
  const audio = useRef(null);
  const previous = useRef(null);

  // Browsers require a user gesture before audio can start, including after reload.
  async function unlock(preview = false) {
    try {
      const context = audio.current ??= new AudioContext();
      if (context.state !== 'running') await context.resume();
      if (preview) chime(context);
    } catch { setEnabled(false); }
  }
  useEffect(() => {
    if (!enabled) return;
    function activate() {
      if (audio.current?.state !== 'running') unlock();
    }
    window.addEventListener('click', activate);
    window.addEventListener('keydown', activate);
    return () => {
      window.removeEventListener('click', activate);
      window.removeEventListener('keydown', activate);
    };
  }, [enabled]);
  useEffect(() => () => { audio.current?.close(); }, []);
  useEffect(() => {
    if (!orders) { previous.current = null; return; }
    const seen = previous.current;
    previous.current = new Set(orders.map(order => order._id));
    if (seen && enabled && audio.current?.state === 'running' &&
        orders.some(order => order.status === 'Placed' && !seen.has(order._id))) {
      chime(audio.current);
    }
  }, [orders, enabled]);

  function toggle() {
    try { localStorage.setItem('menulive-order-sound', enabled ? 'off' : 'on'); } catch {}
    setEnabled(!enabled);
    if (!enabled) unlock(true);
  }
  return { enabled, toggle };
}
