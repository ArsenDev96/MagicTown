// Shared by the landscape phone tests: what the HUD covers on screen (Phase 3.21.7A). `measure` runs in the page (give it to page.evaluate).
//   informational HUD: every painted piece under #app that is not a screen, a menu or a touch control (text, bars, panels, the minimap)
//   touch controls: the buttons and the joystick's resting ring
// "perm" leaves out what comes and goes (feed, power-up chips, banners, toasts); "info" is everything up at that moment.
// The union of the boxes (overlaps counted once) as a share of the screen, the share of the middle of the screen (where you and your foes
// are), and a sample of the camera-gesture area: what is on top of the finger there.
/** Runs in the page. Boxes of the permanent informational HUD and of the touch controls; their union areas; the middle's share. */
export function measure({ MIDDLE }) {
  const vw = innerWidth, vh = innerHeight;
  const vis = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getBoundingClientRect().width > 0;
  const app = document.getElementById('app');
  const SKIP = '#touch, #welcome, #lobby, #results, #esc-menu, #scoreboard, #settings-sheet, #map-full, .up-picker, #ko, #lock-hint, #labels, .st-card';
  const inSkip = (e) => !!e.closest(SKIP);
  const grid = (boxes) => {
    const cells = new Uint8Array(vw * vh);
    for (const b of boxes) {
      const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y)), x1 = Math.min(vw, Math.ceil(b.x + b.w)), y1 = Math.min(vh, Math.ceil(b.y + b.h));
      for (let y = y0; y < y1; y++) cells.fill(1, y * vw + x0, y * vw + x1);
    }
    return cells;
  };
  const count = (cells, x0 = 0, y0 = 0, x1 = vw, y1 = vh) => { let n = 0; for (let y = Math.floor(y0); y < Math.ceil(y1); y++) for (let x = Math.floor(x0); x < Math.ceil(x1); x++) n += cells[y * vw + x]; return n; };
  // Informational pieces: any visible element under #app that paints (a background or its own text) and is not a screen, a menu or a touch control.
  const info = [];
  for (const e of app.querySelectorAll('*')) {
    if (inSkip(e) || e.tagName === 'CANVAS' || e.tagName === 'STYLE' || e.tagName === 'SCRIPT') continue;
    if (!vis(e)) continue;
    const cs = getComputedStyle(e);
    if (cs.position !== 'fixed' && cs.position !== 'absolute' && cs.position !== 'sticky' && !e.closest('.hud, .round-bar, .sv-panel, .sv-health, .sv-boss, .sv-banner, .minimap, .kit, .abilities, .snowballs, .feed, .notice, .rotate-hint, .round-alert, .round-count, .snow-toast, .crosshair, #crosshair, .refill-prompt')) continue;
    const bg = cs.backgroundColor, paints = (bg && !/rgba?\(0, 0, 0, 0\)|transparent/.test(bg)) || cs.backgroundImage !== 'none' || cs.borderTopWidth !== '0px' && cs.borderTopColor !== 'rgba(0, 0, 0, 0)';
    const ownText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!paints && !ownText && !['IMG', 'SVG', 'svg'].includes(e.tagName) && !(e instanceof HTMLCanvasElement)) continue;
    // Only the outermost painting box of a piece: its children lie inside it.
    const b = e.getBoundingClientRect();
    if (b.width * b.height > vw * vh * 0.5) continue; // a full-screen tint is not a panel
    info.push({ el: e, name: (e.id ? '#' + e.id : '') + '.' + [...e.classList].slice(0, 2).join('.'), x: b.x, y: b.y, w: b.width, h: b.height, pe: cs.pointerEvents, root: e.closest('[id], [class]') });
  }
  // Group by the piece's top-level HUD ancestor so the report names pieces, not spans.
  const topOf = (e) => { let t = e; while (t.parentElement && t.parentElement !== app) t = t.parentElement; return t; };
  const pieces = new Map();
  for (const i of info) {
    const t = topOf(i.el), key = (t.id ? '#' + t.id : '.' + [...t.classList].slice(0, 2).join('.'));
    const p = pieces.get(key) ?? { key, boxes: [], pe: false };
    p.boxes.push({ x: i.x, y: i.y, w: i.w, h: i.h });
    if (i.pe !== 'none' && !i.el.closest('[style*="pointer-events: none"]')) p.pe = p.pe || i.pe;
    pieces.set(key, p);
  }
  const pieceList = [...pieces.values()].map((p) => {
    const g = grid(p.boxes);
    let x0 = vw, y0 = vh, x1 = 0, y1 = 0;
    for (const b of p.boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    return { key: p.key, x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0), px: count(g), catches: p.pe };
  });
  const infoCells = grid(info.map((i) => i));
  // The permanent part: what is up all through play. Events come and go (a pick-up message, a power-up's chip, a banner, a toast).
  const EVENT = /feed|abilities|alert|count|toast|banner|notice|rotate|refill/;
  const permCells = grid(info.filter((i) => { const t = topOf(i.el); return !EVENT.test((t.id ? '#' + t.id : '') + '.' + [...t.classList].join('.')); }));
  // Touch controls: the buttons, and the stick's resting ring.
  const tbox = [];
  const touch = document.getElementById('touch');
  if (touch && vis(touch)) {
    for (const b of touch.querySelectorAll('button')) if (vis(b)) { const r = b.getBoundingClientRect(); tbox.push({ x: r.x, y: r.y, w: r.width, h: r.height, name: b.className.split(' ').slice(0, 2).join('.') }); }
    const cs = getComputedStyle(touch, '::before');
    if (cs.content !== 'none' && cs.opacity !== '0') { const w = parseFloat(cs.width), h = parseFloat(cs.height); tbox.push({ x: parseFloat(cs.left), y: vh - parseFloat(cs.bottom) - h, w, h, name: 'stick-ring' }); }
  }
  const touchCells = grid(tbox);
  const all = new Uint8Array(vw * vh);
  for (let i = 0; i < all.length; i++) all[i] = infoCells[i] | touchCells[i];
  const mid = { x0: vw * MIDDLE.x0, x1: vw * MIDDLE.x1, y0: vh * MIDDLE.y0, y1: vh * MIDDLE.y1 };
  const midArea = (mid.x1 - mid.x0) * (mid.y1 - mid.y0);
  // A "gesture" area: the part of the screen outside the touch buttons where a finger drags the camera. Sample it: what is on top?
  const blockers = new Map();
  let samples = 0, caught = 0;
  for (let y = 6; y < vh; y += 14) for (let x = 6; x < vw; x += 14) {
    if (tbox.some((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)) continue;
    samples++;
    const top = document.elementFromPoint(x, y);
    if (!top) continue;
    if (top === document.documentElement || top === document.body || top === app || top.tagName === 'CANVAS' || top.closest('#touch')) continue;
    if (top.closest('#minimap')) continue; // keeps its tap, forwards a drag to the camera (tested in the touch scenario)
    caught++;
    const k = (top.closest('[id]')?.id ? '#' + top.closest('[id]').id : '') + '.' + [...top.classList].slice(0, 2).join('.');
    blockers.set(k, (blockers.get(k) ?? 0) + 1);
  }
  return {
    vw, vh,
    infoPct: 100 * count(infoCells) / (vw * vh), permPct: 100 * count(permCells) / (vw * vh), touchPct: 100 * count(touchCells) / (vw * vh), totalPct: 100 * count(all) / (vw * vh),
    midInfoPct: 100 * count(infoCells, mid.x0, mid.y0, mid.x1, mid.y1) / midArea,
    midAllPct: 100 * count(all, mid.x0, mid.y0, mid.x1, mid.y1) / midArea,
    pieces: pieceList.sort((a, b) => b.px - a.px),
    touch: tbox,
    gesture: { samples, caught, blockers: Object.fromEntries(blockers) },
    scroll: { x: scrollX, y: scrollY, sw: document.scrollingElement.scrollWidth, sh: document.scrollingElement.scrollHeight }, zoom: visualViewport?.scale ?? 1,
  };
}

export const MIDDLE = { x0: 0.3, x1: 0.7, y0: 0.36, y1: 0.74 };
