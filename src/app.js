// The page around the crane: write a message, watch it fold, send the link.
// The message travels in the part of the link after "#", which browsers never send to a server.
import { Crane, THEMES, DONE, colorsOf, readCustom } from './crane.js';

const MAX = 180, MAX_NAME = 24, EXAMPLE = "Dinner on Friday? I'll cook.";
const NAMES = { ice: 'Ice', gold: 'Gold', rose: 'Rose', violet: 'Violet', mono: 'White' };

export function pack({ message, from, theme }) {
  const bytes = new TextEncoder().encode(JSON.stringify([message, from, theme]));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unpack(hash) {
  try {
    const raw = atob(hash.replace(/^#/, '').replace(/-/g, '+').replace(/_/g, '/'));
    const [message, from, theme] = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
    if (typeof message !== 'string' || !message.trim()) return null;
    return { message: message.trim().slice(0, MAX), from: typeof from === 'string' ? from.trim().slice(0, MAX_NAME) : '', theme: colorsOf(theme) ? theme : 'ice' };
  } catch {
    return null;
  }
}

const TEMPLATE = `
<section class="pc-stage">
  <canvas aria-hidden="true"></canvas>
  <p class="pc-hook"></p>
  <div class="pc-words"><p class="pc-message"></p><p class="pc-from"></p></div>
</section>
<form class="pc-panel pc-make" hidden>
  <a class="pc-back" hidden><span aria-hidden="true">←</span> About this project</a>
  <h1>Fold your words into a paper crane</h1>
  <label>Your message <span class="pc-count"></span>
    <textarea name="message" rows="3" maxlength="${MAX}" enterkeyhint="done"></textarea></label>
  <label>From <span>optional</span><input name="from" maxlength="${MAX_NAME}" autocomplete="off" /></label>
  <fieldset><legend>Color</legend><div class="pc-colors"></div></fieldset>
  <div class="pc-actions">
    <button class="pc-main" type="button" data-do="send">Send it</button>
    <button type="submit">Watch it fold</button>
    <button type="button" data-do="copy" hidden>Copy link</button>
  </div>
  <p class="pc-status" role="status"></p>
  <input class="pc-link" readonly hidden aria-label="Your link" />
  <p class="pc-note">Your message stays in the link. It isn't saved anywhere, and anyone with the link can read it.</p>
</form>
<div class="pc-panel pc-got" hidden>
  <button class="pc-main" type="button" data-do="reply">Send one back</button>
  <button type="button" data-do="again">Watch again</button>
</div>
<dialog class="pc-mix" aria-labelledby="pc-mix-title">
  <h2 id="pc-mix-title">Mix your own color</h2>
  <label>Paper <input type="range" name="main" min="0" max="360" /></label>
  <label>Edges <input type="range" name="edge" min="0" max="360" /></label>
  <label>Strength <input type="range" name="strength" min="0" max="100" /></label>
  <div class="pc-actions">
    <button class="pc-main" type="button" data-do="mixed">Use this color</button>
    <button type="button" data-do="unmix">Cancel</button>
  </div>
</dialog>`;

// Hue (0-360) and strength (0-100) of an RGB color, to start the sliders from the current one.
function hueOf([r, g, b]) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo, l = (hi + lo) / 510;
  if (!d) return [0, 0];
  const h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(h * 60), Math.min(100, Math.round((d / 255 / (1 - Math.abs(2 * l - 1))) * 100))];
}

export function mount(root, { openPath = '', makePath = '', about = '', track = () => {} } = {}) {
  root.classList.add('pc');
  root.innerHTML = TEMPLATE;
  const $ = (s) => root.querySelector(s);
  const form = $('.pc-make'), box = form.elements.message, name = form.elements.from;
  const gift = unpack(location.hash);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const now = gift ?? { message: EXAMPLE, from: '', theme: 'ice' };
  let crane = null, words = [];

  try {
    crane = new Crane($('canvas'));
  } catch {
    root.classList.add('pc-flat'); // no WebGL: the message still has to arrive
  }

  function write() {
    const p = $('.pc-message');
    p.replaceChildren();
    words = now.message.split(/\s+/).map((w) => {
      const s = document.createElement('span');
      s.textContent = w;
      p.append(s, ' ');
      return s;
    });
    p.classList.toggle('long', now.message.length > 70);
    $('.pc-from').textContent = now.from ? `- ${now.from}` : '';
    crane?.setText(now.message);
    crane?.setTheme(now.theme);
    const [, , light, accent] = colorsOf(now.theme);
    root.style.setProperty('--pc-light', `rgb(${light})`);
    root.style.setProperty('--pc-tint', `rgb(${accent})`);
    show();
  }

  function show() {
    const t = crane ? crane.time : 99, start = DONE + 0.5, each = Math.min(0.28, 2.6 / words.length);
    words.forEach((w, i) => w.classList.toggle('on', t > start + i * each));
    $('.pc-from').classList.toggle('on', t > start + words.length * each + 0.3);
    $('.pc-hook').classList.toggle('on', !!gift && t < 3.4);
  }

  function play() {
    if (crane) crane.time = calm ? DONE + 6 : 0;
    show();
  }

  write();
  play();
  $('.pc-hook').textContent = gift ? `${now.from || 'Someone'} folded this for you.` : '';
  $('.pc-got').hidden = !gift;
  form.hidden = !!gift;

  if (gift) {
    document.title = 'Someone folded this for you';
    $('[data-do=again]').onclick = () => play();
    $('[data-do=reply]').onclick = () => {
      track('crane-reply');
      const target = makePath || location.pathname;
      if (target === location.pathname) { history.replaceState(null, '', target); location.reload(); } else location.href = target;
    };
    track('crane-opened');
  } else {
    box.value = now.message;
    if (about) { $('.pc-back').href = about; $('.pc-back').hidden = false; }
    for (const [key, colors] of Object.entries(THEMES)) {
      const l = document.createElement('label'), i = document.createElement('input');
      Object.assign(i, { type: 'radio', name: 'theme', value: key, checked: key === now.theme });
      i.setAttribute('aria-label', NAMES[key]);
      l.title = NAMES[key];
      l.style.setProperty('--a', `rgb(${colors[1]})`);
      l.style.setProperty('--b', `rgb(${colors[3]})`);
      l.append(i);
      $('.pc-colors').append(l);
    }
    // The rainbow swatch opens a small window with sliders. The crane behind it changes as you drag.
    const own = document.createElement('button'), mix = $('.pc-mix');
    own.type = 'button';
    own.className = 'pc-own';
    own.title = 'Your own color';
    own.setAttribute('aria-label', 'Your own color');
    own.setAttribute('aria-haspopup', 'dialog');
    $('.pc-colors').append(own);
    const sliders = Object.fromEntries([...mix.querySelectorAll('input')].map((i) => [i.name, i]));
    let before = now.theme;
    const mark = () => {
      const custom = !!readCustom(now.theme);
      own.setAttribute('aria-pressed', custom);
      own.style.setProperty('--a', custom ? `rgb(${colorsOf(now.theme)[1]})` : 'transparent');
      for (const i of form.querySelectorAll('[name=theme]')) i.checked = i.value === now.theme;
    };
    const dye = (theme) => {
      now.theme = theme;
      if (crane) crane.time = Math.max(crane.time, DONE + 3.2);
      write();
      mark();
      $('.pc-link').hidden = true;
      $('.pc-status').textContent = '';
    };
    const tint = () => {
      for (const k of ['main', 'edge']) mix.style.setProperty(`--${k}`, `hsl(${sliders[k].value} ${sliders.strength.value}% 60%)`);
    };
    own.onclick = () => {
      before = now.theme;
      const [, main, , accent] = colorsOf(now.theme), was = readCustom(now.theme);
      const start = was ?? { main: hueOf(main)[0], edge: hueOf(accent)[0], strength: hueOf(main)[1] };
      for (const k of Object.keys(sliders)) sliders[k].value = start[k];
      tint();
      mix.showModal();
      dye(`${start.main}.${start.edge}.${start.strength}`);
    };
    mix.addEventListener('input', () => {
      tint();
      dye(`${sliders.main.value}.${sliders.edge.value}.${sliders.strength.value}`);
    });
    $('[data-do=mixed]').onclick = () => { mix.close(); track('crane-custom-color'); };
    $('[data-do=unmix]').onclick = () => { mix.close(); dye(before); };
    mix.addEventListener('cancel', () => dye(before)); // the Escape key
    mix.addEventListener('click', (e) => e.target === mix && mix.close()); // a tap outside keeps the color
    mark();
    const count = () => ($('.pc-count').textContent = `${box.value.length}/${MAX}`);
    count();
    let edited = false;
    form.addEventListener('input', () => {
      now.message = box.value.trim() || EXAMPLE;
      now.from = name.value.trim();
      now.theme = form.elements.theme.value || now.theme; // empty while a custom color is on
      // The first keystroke skips to the finished crane, so typing shows up on it right away.
      if (!edited && crane) crane.time = Math.max(crane.time, DONE + 3.2);
      edited = true;
      count();
      write();
      mark();
      $('.pc-link').hidden = true;
      $('.pc-status').textContent = '';
    });
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      document.activeElement?.blur();
      play();
      track('crane-fold');
    });
    const link = () => new URL(`${openPath || location.pathname}#${pack(now)}`, location.origin).href;
    const say = (s) => ($('.pc-status').textContent = s);
    const ready = () => {
      if (box.value.trim()) return true;
      say('Write a message first.');
      box.focus();
      return false;
    };
    const copy = async () => {
      if (!ready()) return;
      const url = link();
      try {
        await navigator.clipboard.writeText(url);
        say('Link copied. Paste it in a message to them.');
      } catch {
        // Some in-app browsers block copying: show the link so it can be copied by hand.
        const out = $('.pc-link');
        out.hidden = false;
        out.value = url;
        out.focus();
        out.select();
        say('Copy this link and send it to them.');
      }
      track('crane-copy');
    };
    const canShare = !!navigator.share && matchMedia('(pointer: coarse)').matches;
    $('[data-do=copy]').hidden = !canShare;
    $('[data-do=copy]').onclick = copy;
    $('[data-do=send]').onclick = async () => {
      if (!canShare) return copy();
      if (!ready()) return;
      try {
        await navigator.share({ url: link() });
        track('crane-share');
      } catch (e) {
        if (e.name !== 'AbortError') copy();
      }
    };
  }
  addEventListener('hashchange', () => location.reload());

  if (crane) {
    let last = performance.now();
    const loop = (at) => {
      const dt = Math.min(0.05, Math.max(0, (at - last) / 1000));
      last = at;
      if (!root.pcHold) {
        if (!calm) crane.time += dt;
        crane.draw();
        show();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  return { crane, now, show, play };
}
