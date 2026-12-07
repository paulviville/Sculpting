/**
 * reveal-three — declarative Three.js canvases for reveal.js
 *
 * From the Holocube deck. Changes: hidden fragments are undone in reverse order, `*` is the slide of the element, `rewind`.
 *
 *  - ONE shared WebGLRenderer for the whole deck (no "too many contexts" warnings).
 *    Each <canvas data-three="..."> is a plain 2D canvas; the shared renderer draws
 *    into an offscreen canvas and the result is blitted into the slide canvas.
 *    => several canvases per slide, overview mode, PDF export all work.
 *  - Rendering only runs for canvases on the current slide (rAF stops when none).
 *  - Scenes are ES modules, lazy-loaded the first time they're needed.
 *  - Events: Reveal.getPlugin('three').send(target, name, data)
 *            + declarative triggers on fragments / clickable elements.
 *
 * Canvas attributes
 *   data-three="./scenes/x.js"     scene module (required)
 *   data-three-options='{...}'     JSON passed to the scene as ctx.options
 *   data-three-preload             load module + draw a still frame at startup
 *   data-three-dispose             free the scene when leaving the slide
 *
 * Declarative event triggers (any element on the slide)
 *   data-three-target="canvasId"            (default: first canvas of the same slide)
 *   data-three-on-show="evt"  data-three-on-show-data='json'   (fragment shown)
 *   data-three-on-hide="evt"  data-three-on-hide-data='json'   (fragment hidden)
 *   data-three-click="evt"    data-three-click-data='json'     (element clicked)
 *   data-three-input="evt"    data-three-key="prop"            (range/checkbox/number input)
 *   data-three-target="*"                                      (all canvases on the slide of the element)
 */

const DEFAULTS = {
  THREE: null,                       // pass `import * as THREE from 'three'`
  selector: 'canvas[data-three]',
  maxPixelRatio: 2,
  maxSize: 4096,                     // max canvas side in device pixels
  renderer: { antialias: true, alpha: true, powerPreference: 'high-performance' },
  onRenderer: null,                  // (renderer) => void — tone mapping, shadows, ...
};

// Regular function (not arrow) so reveal can `new` it.
export default function RevealThree() {
  let deck, cfg, THREE, renderer;
  let raf = 0, last = 0, uid = 0;
  const entries = new Map();         // canvas element -> entry
  let active = new Set();            // entries on the current slide

  /* ------------------------------------------------------------ helpers */

  const parse = (s) => {
    if (s == null || s === '') return undefined;
    try { return JSON.parse(s); } catch { return s; }
  };

  function disposeObject(root) {
    root?.traverse?.((o) => {
      o.geometry?.dispose?.();
      const m = o.material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        for (const v of Object.values(mat)) if (v?.isTexture) v.dispose();
        mat.dispose();
      }
    });
  }

  /* ------------------------------------------------------ shared renderer */

  function getRenderer() {
    if (!renderer) {
      renderer = new THREE.WebGLRenderer(cfg.renderer);
      renderer.setPixelRatio(1);               // we size everything in device pixels
      renderer.setScissorTest(true);           // lets several canvases share the buffer
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
      cfg.onRenderer?.(renderer);
    }
    return renderer;
  }

  function ensureSize(w, h) {
    const r = getRenderer();
    const cur = r.getSize(new THREE.Vector2());
    if (w > cur.x || h > cur.y) r.setSize(Math.max(w, cur.x), Math.max(h, cur.y), false);
    return r;
  }

  /* --------------------------------------------------------------- entries */

  function register(canvas) {
    if (entries.has(canvas) || !canvas.dataset.three) return;
    if (!canvas.id) canvas.id = `three-${++uid}`;
    const opts = parse(canvas.dataset.threeOptions);
    entries.set(canvas, {
      canvas,
      id: canvas.id,
      src: canvas.dataset.three,
      options: opts && typeof opts === 'object' ? opts : {},
      ctx2d: canvas.getContext('2d'),
      inst: null, promise: null, pending: [],
      active: false, entered: false, failed: false, time: 0,
      dispose: 'threeDispose' in canvas.dataset,
      preload: 'threePreload' in canvas.dataset,
    });
  }

  function scan() {
    for (const [canvas, e] of entries) {
      if (!canvas.isConnected) { destroy(e); entries.delete(canvas); active.delete(e); }
    }
    deck.getRevealElement().querySelectorAll(cfg.selector).forEach(register);
  }

  function load(e) {
    if (e.promise) return e.promise;
    e.promise = (async () => {
      const url = new URL(e.src, document.baseURI).href;
      const mod = await import(/* @vite-ignore */ url);
      const factory = mod.default ?? mod.setup ?? mod.create;
      if (typeof factory !== 'function') throw new Error(`${e.src}: no default export function`);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, e.canvas.width / e.canvas.height || 1, 0.1, 100);
      camera.position.z = 5;

      const ctx = {
        THREE, canvas: e.canvas, id: e.id, options: e.options, deck, scene, camera,
        send: (target, name, data) => send(target, name, data),
      };
      const inst = (await factory(ctx)) ?? {};
      inst.scene ??= scene;
      inst.camera ??= camera;
      e.inst = inst;
      e.canvas.width = e.canvas.height = 0;     // force a resize() on first draw

      const queued = e.pending.splice(0);       // events sent before the scene existed
      for (const [name, data] of queued) deliver(e, name, data);
    })().catch((err) => {
      e.failed = true;
      e.promise = null;
      console.error(`[reveal-three] failed to load ${e.src}`, err);
      throw err;
    });
    return e.promise;
  }

  function destroy(e) {
    if (!e.inst) return;
    try { e.inst.dispose?.(); } catch (err) { console.error(err); }
    disposeObject(e.inst.scene);
    e.inst = null; e.promise = null; e.entered = false; e.time = 0;
  }

  /* ------------------------------------------------------------- rendering */

  function layout(e) {
    const k = (deck.getScale?.() || 1) * Math.min(window.devicePixelRatio || 1, cfg.maxPixelRatio);
    const w = Math.min(cfg.maxSize, Math.round(e.canvas.offsetWidth * k));
    const h = Math.min(cfg.maxSize, Math.round(e.canvas.offsetHeight * k));
    if (!w || !h) return null;                  // slide not laid out
    if (e.canvas.width !== w || e.canvas.height !== h) {
      e.canvas.width = w; e.canvas.height = h;
      const cam = e.inst.camera;
      if (cam?.isPerspectiveCamera) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
      e.inst.resize?.(w, h);
    }
    return [w, h];
  }

  function draw(e, dt) {
    if (!e.inst || e.failed) return;
    try {
      const size = layout(e);
      if (!size) return;
      const [w, h] = size;
      const r = ensureSize(w, h);
      r.setViewport(0, 0, w, h);
      r.setScissor(0, 0, w, h);
      e.inst.update?.(dt, e.time);
      if (e.inst.render) e.inst.render(r, { width: w, height: h });  // custom path (composer…)
      else r.render(e.inst.scene, e.inst.camera);
      // WebGL origin is bottom-left → copy the bottom w×h region
      e.ctx2d.clearRect(0, 0, w, h);
      e.ctx2d.drawImage(r.domElement, 0, r.domElement.height - h, w, h, 0, 0, w, h);
    } catch (err) {
      e.failed = true;
      console.error(`[reveal-three] render error in ${e.src}`, err);
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    for (const e of active) {
      if (!e.entered) continue;
      e.time += dt;
      draw(e, dt);
    }
  }
  const start = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } };

  /* ------------------------------------------------- slide enter / leave */

  async function activate(e) {
    e.active = true;
    try { await load(e); } catch { return; }
    if (!e.active || e.entered) return;
    e.entered = true;
    e.inst.enter?.();
    draw(e, 0);                                 // immediate first frame
  }

  function deactivate(e) {
    e.active = false;
    if (e.entered) { e.entered = false; e.inst.leave?.(); }
    if (e.dispose) destroy(e);
  }

  function sync() {
    scan();
    const next = new Set();
    if (deck.isPrintingPDF?.()) {
      entries.forEach((e) => next.add(e));
    } else if (!deck.isOverview() && !deck.isPaused()) {
      const cur = deck.getCurrentSlide();
      if (cur) for (const e of entries.values()) if (cur.contains(e.canvas)) next.add(e);
    }
    for (const e of active) if (!next.has(e)) deactivate(e);
    for (const e of next) if (!active.has(e)) activate(e);
    active = next;
    active.size ? start() : stop();
  }

  /* ---------------------------------------------------------------- events */

  function deliver(e, name, data) {
    const i = e.inst;
    try {
      const h = i.events?.[name];
      if (typeof h === 'function') h.call(i, data, name);
      else if (typeof i.onEvent === 'function') i.onEvent(name, data);
      else console.warn(`[reveal-three] ${e.id}: no handler for "${name}"`);
    } catch (err) {
      console.error(`[reveal-three] handler "${name}" threw`, err);
    }
  }

  function resolveTargets(target) {
    if (target == null || target === '*' || target === 'active') return [...active];
    if (Array.isArray(target)) return target.flatMap(resolveTargets);
    if (target instanceof Element) { const e = entries.get(target); return e ? [e] : []; }
    return [...entries.values()].filter((e) => e.id === target);
  }

  /** Send an event to canvas(es). target: canvas id | element | '*' / null (= current slide). */
  function send(target, name, data) {
    const list = resolveTargets(target);
    for (const e of list) {
      if (!e.inst) {
        e.pending.push([name, data]);
        load(e).then(() => { if (!e.active) draw(e, 0); }).catch(() => {});
      } else {
        deliver(e, name, data);
        if (!e.active) draw(e, 0);
      }
    }
    return list.length;
  }

  // '*' is resolved from the slide of the element: it may not be the current one when its fragments are hidden
  const targetOf = (el) => {
    const { threeTarget: target } = el.dataset, slide = el.closest('section');
    return target === '*' ? [...slide.querySelectorAll(cfg.selector)] : target || slide?.querySelector(cfg.selector);
  };

  const onFragment = (kind) => (ev) => {
    const key = kind === 'show' ? 'threeOnShow' : 'threeOnHide';
    // several fragments may be hidden at once: undo the last one first
    const fragments = [...(ev.fragments || [])];
    if (kind === 'hide') fragments.reverse();
    for (const f of fragments) {
      const name = f.dataset[key];
      if (name) send(targetOf(f), name, parse(f.dataset[key + 'Data']));
    }
  };

  /** Undo the triggers of all the fragments of a slide: its scenes go back to their first step. */
  const rewind = (slide) =>
    onFragment('hide')({ fragments: slide.querySelectorAll('.fragment[data-three-on-hide]') });

  /* ---------------------------------------------------------------- plugin */

  return {
    id: 'three',

    init(reveal) {
      deck = reveal;
      cfg = { ...DEFAULTS, ...(deck.getConfig().three || {}) };
      cfg.renderer = { ...DEFAULTS.renderer, ...(deck.getConfig().three?.renderer || {}) };
      THREE = cfg.THREE || window.THREE;
      if (!THREE) throw new Error('[reveal-three] pass THREE via Reveal.initialize({ three: { THREE } })');

      const css = document.createElement('style');
      css.textContent = ':where(canvas[data-three]){display:block;width:100%;aspect-ratio:16/9}';
      document.head.prepend(css);

      for (const ev of ['ready', 'slidechanged', 'overviewshown', 'overviewhidden', 'paused', 'resumed'])
        deck.on(ev, sync);
      deck.on('fragmentshown', onFragment('show'));
      deck.on('fragmenthidden', onFragment('hide'));

      deck.getRevealElement().addEventListener('click', (ev) => {
        const el = ev.target.closest?.('[data-three-click]');
        if (el) send(targetOf(el), el.dataset.threeClick, parse(el.dataset.threeClickData));
      });

      // <input type="range" data-three-input="settings" data-three-key="size">
      // sends settings({ size: <number> }); without data-three-key it sends the bare value.
      deck.getRevealElement().addEventListener('input', (ev) => {
        const el = ev.target.closest?.('[data-three-input]');
        if (!el) return;
        const v = el.type === 'checkbox' ? el.checked
                : el.type === 'range' || el.type === 'number' ? Number(el.value)
                : el.value;
        send(targetOf(el), el.dataset.threeInput, el.dataset.threeKey ? { [el.dataset.threeKey]: v } : v);
      });

      deck.on('ready', () => {
        scan();
        for (const e of entries.values())
          if (e.preload) load(e).then(() => draw(e, 0)).catch(() => {});
      });
    },

    send,
    rewind,
    /** Scene instance (the object your factory returned) for a canvas id/element. */
    get: (target) => resolveTargets(target)[0]?.inst ?? null,
  };
}
