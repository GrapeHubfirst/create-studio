// Liquid (DESIGN.md "Liquid", approved 2026-11-11): the moving parts of the look. liquid.css carries the styles; this
// file adds the cursor, the two lacquer loops, the sliding tab pill, the spring on settings and buttons, ratio shapes in
// the Ratio menu and the Dot wave loader on tiles being made. Every part checks that its element is on the page, so the
// same file serves the studio, the login, join and upload pages and the landing page. One look since 2026-12-08 (D-339):
// the Midnight look, its switch, Appearance in the account menu and the one-time "new look" note are gone.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement;
const SHAPE = '/media/squircle.webp';

/* ===== Cursor: the faceted glossy arrow, in black chrome ===== */
function setCursor() {
  const P = 'M5.6 5.1C4.4 4.6 3.6 5.6 4.1 6.8L12.4 27.6C13 29 14.8 28.9 15.2 27.4C16 24.4 16.9 21.4 19.6 20.1C22.6 18.7 26.5 17.9 28.2 16.9C29.6 16 29.3 14.3 27.8 13.8Z';
  const top = ['#6A6A70', '#3A3A3F', '#232326'];
  const low = ['#1C1C1F', '#060607', '#000000'];
  const g3 = (id, c, x2, y2) => `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${c[0]}"/><stop offset=".55" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 32 32"><defs>`
    + g3('t', top, '1', '.6') + g3('l', low, '.4', '1')
    + `<clipPath id="c"><path d="${P}"/></clipPath></defs>`
    + `<path d="${P}" transform="translate(.8 1.4)" fill="#000" fill-opacity=".3"/>`
    + `<g clip-path="url(#c)"><path d="${P}" fill="url(#l)"/><path d="M1 1H32V17.3L19.7 20L5.3 6.4L1 4.6Z" fill="url(#t)"/>`
    + `<path d="M5.3 6.4L19.7 20" stroke="#fff" stroke-opacity=".12" stroke-width=".6"/></g>`
    + `<path d="${P}" fill="none" stroke="#FFFFFF" stroke-opacity=".35" stroke-width=".9"/>`
    + `<path d="M6.2 5.6C11.5 7.5 19 10.3 26.6 13.4" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="1.1" stroke-linecap="round"/>`
    + `<circle cx="27.4" cy="15.2" r=".9" fill="#fff" fill-opacity=".6"/></svg>`;
  root.style.setProperty('--cur', `url("data:image/svg+xml,${encodeURIComponent(svg)}") 5 5, auto`);
}

/* ===== Two lacquer loops, one in each corner, that catch the light under the pointer ===== */
function addShapes() {
  if (document.querySelector('.lq-shape') || document.body.dataset.noShapes !== undefined) return;
  for (const c of ['tl', 'br']) {
    const el = document.createElement('div');
    el.className = `lq-shape ${c}`; el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--m', `url("${SHAPE}")`);
    el.innerHTML = `<img src="${SHAPE}" alt=""><div class="shine"></div>`;
    document.body.prepend(el);
  }
  addEventListener('pointermove', (e) => {
    for (const s of document.querySelectorAll('.lq-shape')) {
      const r = s.getBoundingClientRect();
      const inside = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom;
      s.classList.toggle('lit', inside);
      if (!inside) continue;
      let x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.height) * 100;
      if (s.classList.contains('br')) { x = 100 - x; y = 100 - y; }
      s.style.setProperty('--sx', `${x.toFixed(1)}%`); s.style.setProperty('--sy', `${y.toFixed(1)}%`);
    }
  }, { passive: true });
}

/* ===== Tabs: the chrome pill stretches across to the new tab, then settles. It looks for the active tab on a click
   and a few times a second, and never watches the bar for changes (an observer here fed on its own updates). ===== */
function tabPill() {
  const tabs = document.querySelector('.topbar .tabs');
  if (!tabs) return;
  const pill = document.createElement('span');
  pill.className = 'lq-pill'; pill.setAttribute('aria-hidden', 'true');
  tabs.prepend(pill);
  let cur = null;
  const check = (animate) => {
    const t = tabs.querySelector('.tab-trigger.on') || [...tabs.children].find((c) => c.classList.contains('tab') && c.classList.contains('active'));
    if (!t || !t.offsetWidth) { if (cur) { pill.style.opacity = '0'; cur = null; } return; }
    // Measured against the bar, not offsetLeft: a lit menu trigger sits inside its own positioned group, so its
    // offsetLeft is 0 and the pill landed on Create (sweep, 2026-11-28).
    const L = Math.round(t.getBoundingClientRect().left - tabs.getBoundingClientRect().left - tabs.clientLeft), W = t.offsetWidth, curL = pill.offsetLeft, curW = pill.offsetWidth;
    if (t === cur && curL === L && curW === W) return;
    const move = animate && cur && t !== cur && !reduce;
    cur = t;
    pill.style.opacity = '1'; pill.style.left = `${L}px`; pill.style.width = `${W}px`;
    if (!tabs.classList.contains('has-pill')) tabs.classList.add('has-pill');
    if (!move) return;
    const right = L > curL, fromR = curL + curW, toR = L + W, lead = 220, trail = 400, kf = [];
    for (let i = 0; i <= 24; i++) {
      const p = i / 24, e = (d) => 1 - Math.pow(1 - Math.min(1, (p * trail) / d), 3);
      const l = curL + (L - curL) * (right ? e(trail) : e(lead)), r = fromR + (toR - fromR) * (right ? e(lead) : e(trail));
      kf.push({ left: `${l}px`, width: `${r - l}px`, offset: p });
    }
    pill.animate(kf, { duration: trail, easing: 'linear' });
  };
  tabs.addEventListener('click', () => requestAnimationFrame(() => check(true)));
  addEventListener('hashchange', () => requestAnimationFrame(() => check(true)));
  addEventListener('resize', () => check(false));
  setInterval(() => check(true), 200);
  check(false);
}

/* ===== Spring: settings and buttons squash and spring back when pressed ===== */
export function jelly(el, k = 1) {
  if (reduce || !el.animate) return;
  el.animate([{ scale: '1 1' }, { scale: `${1 - 0.1 * k} ${1 + 0.08 * k}`, offset: 0.22 }, { scale: `${1 + 0.07 * k} ${1 - 0.06 * k}`, offset: 0.48 },
    { scale: `${1 - 0.02 * k} ${1 + 0.02 * k}`, offset: 0.74 }, { scale: '1 1' }], { duration: 560, easing: 'ease-out' });
}
function springs() {
  document.addEventListener('click', (e) => {
    const big = e.target.closest('.generate, .btn.plat, .pill-btn.primary');
    if (big && !big.disabled) return jelly(big, 1);
    const small = e.target.closest('.control > button, .stepper button, .segmented button, .tab');
    if (small) jelly(small, 0.6);
  }, true);
}

/* ===== Ratio menus: each ratio gets its shape ===== */
function ratioShapes() {
  const add = (menu) => menu.querySelectorAll('.option').forEach((o) => {
    if (o.querySelector('.ri')) return;
    const m = (o.textContent || '').trim().match(/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)/);
    if (!m) return;
    const w = +m[1], h = +m[2], k = 16 / Math.max(w, h);
    const ri = document.createElement('span');
    ri.className = 'ri'; ri.style.width = `${(w * k).toFixed(1)}px`; ri.style.height = `${(h * k).toFixed(1)}px`;
    o.prepend(ri);
  });
  new MutationObserver((list) => {
    for (const r of list) {
      const t = r.target;
      if (t.classList?.contains('menu') && !t.hidden) add(t);
      r.addedNodes?.forEach((n) => n.nodeType === 1 && n.querySelectorAll?.('.menu').forEach(add));
    }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
}

/* ===== Dot wave: one flow across every tile being made. A band of light dots sweeps through them in order and back,
   and a slow liquid flow rides under it. Drawn by one small shader, only inside those tiles, 30 times a second. ===== */
const DOTS = `
precision highp float;
uniform vec2 uR, uOff, uSpan; uniform float uT, uInk, uK;
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1.,0.)),u.x), mix(h21(i+vec2(0.,1.)),h21(i+vec2(1.,1.)),u.x), u.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<3;i++){ v+=a*noise(p); p=p*2.02+vec2(3.1,1.7); a*=.5; } return v; }
float field(vec2 p,float t){ vec2 q=vec2(fbm(p+vec2(0.,t*.16)), fbm(p+vec2(4.3,1.9)-vec2(t*.13,0.))); return fbm(p+1.9*q); }
float tri(float x){ return abs(fract(x)*2.-1.); }
void main(){
  vec2 css=vec2(gl_FragCoord.x, uR.y-gl_FragCoord.y)/uK+uOff;
  float base=mix(.035,.79,uInk);
  float pos=mix(-.3,1.3,smoothstep(0.,1.,1.-tri(uT*.16)));
  float cell=11.; vec2 g=css/cell; vec2 id=floor(g); vec2 f=fract(g)-.5;
  vec2 cc=(id+.5)*cell; vec2 cg=cc/max(uSpan,vec2(1.));
  float lq=field(cc/250.+vec2(1.3,4.1),uT*1.3);
  float d=(cg.x*.8+cg.y*.2)-pos+(lq-.5)*.16;
  float wv=clamp(exp(-d*d*55.)*(.75+.6*lq),0.,1.);
  float rad=mix(.12,.38,wv);
  float m=smoothstep(rad,rad-.13,length(f));
  gl_FragColor=vec4(vec3(mix(base,mix(1.,.07,uInk),m*mix(.13,1.,wv))),1.);
}`;
function dotWave() {
  const glc = document.createElement('canvas');
  const gl = glc.getContext('webgl', { alpha: false, antialias: false });
  if (!gl) return;
  const sh = (ty, src) => { const o = gl.createShader(ty); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, DOTS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; ['uR', 'uOff', 'uSpan', 'uT', 'uInk', 'uK'].forEach((n) => (U[n] = gl.getUniformLocation(pr, n)));
  let last = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    if (now - last < 33 || document.hidden) return; last = now;
    // The Create tab's pending tiles, the Home chat's (web/home.js tileHtml; home.css fits the canvas to .hm-tile) and the
    // viewer's loader while its picture or clip comes down (web/viewer.js; theme.css fits the canvas to .viewer-skel).
    const tiles = [...document.querySelectorAll('.tile.pending, .hm-tile.pending, .viewer-skel')].filter((t) => t.offsetWidth);
    if (!tiles.length) return;
    // A tile is redrawn as its status changes, so its canvas is put back whenever it is missing.
    const cvs = tiles.map((t) => t.querySelector(':scope > .ld-gl') || t.insertBefore(Object.assign(document.createElement('canvas'), { className: 'ld-gl' }), t.firstChild));
    const rects = cvs.map((c) => c.getBoundingClientRect());
    const L0 = Math.min(...rects.map((r) => r.left)), T0 = Math.min(...rects.map((r) => r.top));
    const W0 = Math.max(...rects.map((r) => r.right)) - L0, H0 = Math.max(...rects.map((r) => r.bottom)) - T0;
    const t = reduce ? 3 : now / 1000, ink = 1;
    cvs.forEach((cv, i) => {
      const r = rects[i]; if (r.bottom < 0 || r.top > innerHeight || !r.width) return;
      const k = Math.min(devicePixelRatio || 1, 1.25), w = Math.round(r.width * k), h = Math.round(r.height * k);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      if (glc.width < w || glc.height < h) { glc.width = Math.max(glc.width, w); glc.height = Math.max(glc.height, h); }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(U.uR, w, h); gl.uniform2f(U.uOff, r.left - L0, r.top - T0); gl.uniform2f(U.uSpan, W0, H0);
      gl.uniform1f(U.uT, t); gl.uniform1f(U.uInk, ink); gl.uniform1f(U.uK, k);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      (cv._x || (cv._x = cv.getContext('2d'))).drawImage(glc, 0, glc.height - h, w, h, 0, 0, w, h);
    });
  };
  requestAnimationFrame(frame);
}

// A glowing dot starts in the middle of the screen, swoops up to the avatar, circles it once and sinks in, and the
// avatar pulses. With reduced motion, only the pulse. `onDone` runs once it has landed (a pop-up's ×
// uses it to show its tip at the avatar, web/app.js).
export function pointToAvatar(onDone) {
  const av = document.getElementById('avatar');
  if (!av) return;
  const pulse = () => { av.classList.add('lq-pulse'); setTimeout(() => av.classList.remove('lq-pulse'), 5800); };
  const r = av.getBoundingClientRect();
  if (reduce || !r.width || !document.body.animate) { pulse(); onDone?.(); return; }
  const ex = r.left + r.width / 2, ey = r.top + r.height / 2, R = r.width / 2 + 12;
  const sx = innerWidth / 2, sy = innerHeight / 2;
  const ax = ex - R, ay = ey; // where the swoop meets the circle: the avatar's left side
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const bez = (t, a, b, c, d) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
  const pts = [];
  for (let i = 0; i <= 36; i++) { // the swoop: up out of the middle, then over to the avatar
    const t = ease(i / 36);
    pts.push([bez(t, sx, sx - 60, ax - 220, ax), bez(t, sy, sy - 260, ay + 90, ay), 1]);
  }
  for (let i = 1; i <= 28; i++) { // once around the avatar, clockwise from its left side
    const a = Math.PI + (i / 28) * Math.PI * 2;
    pts.push([ex + Math.cos(a) * R, ey + Math.sin(a) * R, 1]);
  }
  for (let i = 1; i <= 6; i++) { const k = i / 6; pts.push([ax + (ex - ax) * k, ay, 1 - 0.8 * k]); } // into the avatar
  const dot = document.createElement('div');
  dot.className = 'lq-dot'; dot.setAttribute('aria-hidden', 'true');
  document.body.append(dot);
  const kf = pts.map(([x, y, s], i) => ({ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s})`, opacity: i === pts.length - 1 ? 0 : 1, offset: i < 37 ? (i / 36) * 0.55 : i < 65 ? 0.55 + ((i - 36) / 28) * 0.35 : 0.9 + ((i - 64) / 6) * 0.1 }));
  const anim = dot.animate(kf, { duration: 2200, easing: 'linear', fill: 'forwards' });
  anim.onfinish = () => { dot.remove(); pulse(); onDone?.(); };
}

/* ===== How focus arrived (round 7, W10): a text field draws no ring on a click and a thin neutral one on a tab =====
   liquid.css reads html[data-nav]: "key" while the keyboard moves focus (Tab, the arrows), "pointer" after a click or a tap. */
function focusWay() {
  const set = (how) => { if (root.dataset.nav !== how) root.dataset.nav = how; };
  // Inside a text field the arrow keys move the caret, not focus, so they never flip the page to the ring (round 7 skeptic:
  // click the Video prompt, press ArrowLeft, and the neutral ring appeared on the field).
  addEventListener('keydown', (e) => { const inText = e.target?.closest?.('[contenteditable="true"], textarea, input'); if (e.key === 'Tab' || (e.key.startsWith('Arrow') && !inText)) set('key'); }, true);
  addEventListener('pointerdown', () => set('pointer'), true);
}

setCursor();
addShapes();
focusWay();
tabPill();
springs();
ratioShapes();
dotWave();
