/**
 * Retro analog renderer: 1970s control-board instruments for the same
 * screen descriptions as the modern HMI. Widgets without an analog
 * equivalent (trends, mimic, rods, composites) fall back to the modern
 * widgets, restyled by retro.css.
 */
import type { InputDef, TagDef } from '../../engine/types';
import type { UiContext } from '../context';
import { h, svg } from '../dom';
import { formatValue } from '../format';
import type { Widget } from '../layout/types';
import { PERMISSIVES, type Rendered } from '../modern/widgets';
import { afdText, axialValues } from '../modern/axialWidget';
import { AXIAL_NODES } from '../../sim/params';

const NOOP = () => {};

function tagDef(ctx: UiContext, id: string): TagDef {
  return ctx.tags.get(id) ?? { id, label: id, group: '' };
}
function inputDef(ctx: UiContext, id: string): InputDef {
  const d = ctx.inputs.get(id);
  if (!d) throw new Error(`Unknown input in layout: ${id}`);
  return d;
}
/** Engraved black label plate. */
const plate = (text: string) => h('div', { className: 'rw-plate' }, text);

export function retroWidget(w: Widget, ctx: UiContext): Rendered | undefined {
  switch (w.kind) {
    case 'value': {
      const def = tagDef(ctx, w.tag);
      return def.min !== undefined && def.max !== undefined ? dial(w, ctx) : counter(w, ctx);
    }
    case 'bar':
      return edgewise(w, ctx);
    case 'lamp':
      return lamp(w, ctx);
    case 'switch':
      return toggle(w, ctx);
    case 'select':
      return rotary(w, ctx);
    case 'button':
      return pushbutton(w, ctx);
    case 'slider':
      return setpoint(w, ctx);
    case 'rods':
      return rodPositions(ctx);
    case 'reactivity':
      return reactivityMeters(ctx);
    case 'trips':
      return tripPanel(ctx);
    case 'permissives':
      return permissiveLights(ctx);
    case 'axialShape':
      return axialMeters(ctx);
    default:
      return undefined;
  }
}

// ---------------------------------------------------------------- Scale helpers

interface Scale {
  min: number;
  max: number;
  log: boolean;
  /** 0..1 position of a value on the scale (clamped). */
  frac(v: number): number;
  ticks: { v: number; major: boolean }[];
  label(v: number): string;
}

export function scaleFor(min: number, max: number, log: boolean, divisions = 5): Scale {
  const tf = (v: number) => (log ? Math.log10(Math.max(v, 1e-30)) : v);
  const lo = tf(min);
  const hi = tf(max);
  const frac = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, (tf(v) - lo) / (hi - lo))) : 0);
  const ticks: { v: number; major: boolean }[] = [];
  let decimals = 0;
  if (log) {
    for (let e = Math.ceil(lo); e <= Math.floor(hi); e++) ticks.push({ v: 10 ** e, major: true });
  } else {
    const span = max - min;
    const raw = span / divisions;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
    const minor = step / 5;
    // Enough decimals to tell neighbouring major ticks apart (0.025 → 3).
    for (let k = step; decimals < 6 && Math.abs(k - Math.round(k)) > 1e-9; k *= 10) decimals++;
    for (let v = Math.ceil(min / minor) * minor; v <= max + minor * 1e-6; v += minor) {
      const major = Math.abs(v / step - Math.round(v / step)) < 1e-6;
      ticks.push({ v, major });
    }
  }
  const label = (v: number) => {
    if (log) return `1e${Math.round(Math.log10(v))}`;
    const a = Math.abs(v);
    return a >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(decimals)}`;
  };
  return { min, max, log, frac, ticks, label };
}

// ---------------------------------------------------------------- Dial

const DIAL_SWEEP = 240; // degrees
const polar = (cx: number, cy: number, r: number, deg: number): [number, number] => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
const angleFor = (f: number) => -DIAL_SWEEP / 2 + f * DIAL_SWEEP;

function arcPath(cx: number, cy: number, r: number, f0: number, f1: number): string {
  const [x0, y0] = polar(cx, cy, r, angleFor(f0));
  const [x1, y1] = polar(cx, cy, r, angleFor(f1));
  const large = (f1 - f0) * DIAL_SWEEP > 180 ? 1 : 0;
  return `M${x0} ${y0} A${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
}

function dial(w: Extract<Widget, { kind: 'value' }>, ctx: UiContext): Rendered {
  const def = tagDef(ctx, w.tag);
  const sc = scaleFor(def.min!, def.max!, Boolean(def.log), 4);
  const cx = 60;
  const cy = 60;
  const r = 44;
  const face = svg('svg', { viewBox: '0 0 120 120', class: 'rw-dial-svg', role: 'img', 'aria-label': w.label ?? def.label });
  face.append(svg('circle', { cx, cy, r: 54, class: 'rw-bezel' }), svg('circle', { cx, cy, r: 50, class: 'rw-face' }));
  // Coloured zones from the widget's warn/alarm ranges.
  const zone = (range: [number, number] | undefined, cls: string) => {
    if (!range) return;
    const [lo, hi] = range;
    const fLo = sc.frac(lo);
    const fHi = sc.frac(hi);
    if (lo > sc.min && fLo > 0.001) face.append(svg('path', { d: arcPath(cx, cy, r - 3, 0, fLo), class: cls }));
    if (hi < sc.max && fHi < 0.999) face.append(svg('path', { d: arcPath(cx, cy, r - 3, fHi, 1), class: cls }));
  };
  zone(w.warn, 'rw-zone warn');
  zone(w.alarm, 'rw-zone alarm');
  face.append(svg('path', { d: arcPath(cx, cy, r, 0, 1), class: 'rw-arc' }));
  for (const t of sc.ticks) {
    const ang = angleFor(sc.frac(t.v));
    const [x0, y0] = polar(cx, cy, r, ang);
    const [x1, y1] = polar(cx, cy, r - (t.major ? 8 : 4), ang);
    face.append(svg('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: t.major ? 'rw-tick major' : 'rw-tick' }));
    if (t.major) {
      const [lx, ly] = polar(cx, cy, r - 16, ang);
      face.append(svg('text', { x: lx, y: ly + 3, class: 'rw-tick-label', 'text-anchor': 'middle' }, sc.label(t.v)));
    }
  }
  face.append(svg('text', { x: cx, y: cy + 22, class: 'rw-dial-unit', 'text-anchor': 'middle' }, def.unit ?? ''));
  const needle = svg('g', { class: 'rw-needle' });
  needle.append(svg('line', { x1: cx, y1: cy + 8, x2: cx, y2: cy - r + 4 }), svg('circle', { cx, cy, r: 4.5 }));
  face.append(needle);
  const readout = h('div', { className: 'rw-window' });
  const el = h('div', { className: 'rw-dial', title: w.tag }, plate(w.label ?? def.label), face, readout);
  return {
    el,
    update() {
      const v = ctx.num(w.tag);
      needle.style.transform = `rotate(${angleFor(sc.frac(v))}deg)`;
      readout.textContent = formatValue(ctx.value(w.tag), def);
      const out = (rg?: [number, number]) => rg !== undefined && Number.isFinite(v) && (v < rg[0] || v > rg[1]);
      readout.classList.toggle('alarm', out(w.alarm));
      readout.classList.toggle('warn', !out(w.alarm) && out(w.warn));
    },
  };
}

// ---------------------------------------------------------------- Digital counter (values without a range)

function counter(w: Extract<Widget, { kind: 'value' }>, ctx: UiContext): Rendered {
  const def = tagDef(ctx, w.tag);
  const win = h('div', { className: 'rw-window big' });
  const el = h('div', { className: 'rw-counter', title: w.tag }, plate(w.label ?? def.label), win, def.unit ? h('div', { className: 'rw-unit' }, def.unit) : null);
  return {
    el,
    update() {
      const v = ctx.value(w.tag);
      const text = formatValue(v, def);
      if (text === win.textContent) return;
      win.textContent = text;
      win.classList.toggle('text', typeof v === 'string');
      fitText(win);
    },
  };
}

// ---------------------------------------------------------------- Edgewise meter

function edgewise(w: Extract<Widget, { kind: 'bar' }>, ctx: UiContext): Rendered {
  const def = tagDef(ctx, w.tag);
  const sc = scaleFor(w.min ?? def.min ?? 0, w.max ?? def.max ?? 100, w.log ?? def.log ?? false);
  const W = 300;
  const x = (f: number) => 12 + f * (W - 24);
  const face = svg('svg', { viewBox: `0 0 ${W} 50`, class: 'rw-edge-svg', role: 'img', 'aria-label': w.label ?? def.label });
  face.append(svg('rect', { x: 2, y: 2, width: W - 4, height: 46, rx: 4, class: 'rw-face' }));
  for (const t of sc.ticks) {
    const xx = x(sc.frac(t.v));
    face.append(svg('line', { x1: xx, y1: 8, x2: xx, y2: t.major ? 20 : 14, class: t.major ? 'rw-tick major' : 'rw-tick' }));
    if (t.major) face.append(svg('text', { x: xx, y: 31, class: 'rw-tick-label', 'text-anchor': 'middle' }, sc.label(t.v)));
  }
  const marks = (w.marks ?? []).map((m) => {
    const tri = svg('path', { d: 'M-5 48 L5 48 L0 40 Z', class: 'rw-mark' }, svg('title', {}, m.label));
    face.append(tri);
    return { m, tri };
  });
  const pointer = svg('path', { d: 'M-6 4 L6 4 L0 16 Z', class: 'rw-pointer' });
  face.append(pointer);
  const readout = h('div', { className: 'rw-window' });
  const el = h('div', { className: 'rw-edge rw-wide', title: w.tag }, h('div', { className: 'rw-edge-head' }, plate(w.label ?? def.label), readout), face);
  return {
    el,
    update() {
      const v = ctx.num(w.tag);
      pointer.style.transform = `translateX(${x(sc.frac(v))}px)`;
      readout.textContent = `${formatValue(ctx.value(w.tag), def)}${def.unit ? ` ${def.unit}` : ''}`;
      for (const { m, tri } of marks) {
        const mv = m.value ?? (m.tag ? ctx.num(m.tag) : m.input ? Number(ctx.input(m.input)) : NaN);
        tri.style.display = Number.isFinite(mv) ? '' : 'none';
        tri.setAttribute('transform', `translate(${x(sc.frac(mv))} 0)`);
      }
    },
  };
}

// ---------------------------------------------------------------- Lamp

function lamp(w: Extract<Widget, { kind: 'lamp' }>, ctx: UiContext): Rendered {
  const lens = h('div', { className: `rw-lamp-lens ${w.bad ? 'red' : 'green'}` });
  const text = h('div', { className: 'rw-lamp-text' });
  const el = h('div', { className: 'rw-lamp', title: w.tag }, lens, text);
  return {
    el,
    update() {
      const on = Boolean(ctx.value(w.tag)) !== Boolean(w.invert);
      lens.classList.toggle('on', on);
      text.textContent = on ? (w.on ?? w.label ?? tagDef(ctx, w.tag).label) : (w.off ?? w.label ?? tagDef(ctx, w.tag).label);
    },
  };
}

// ---------------------------------------------------------------- Bat-handle toggle

function toggle(w: Extract<Widget, { kind: 'switch' }>, ctx: UiContext): Rendered {
  const def = inputDef(ctx, w.input);
  // The bat is drawn pointing up from the pivot; OFF mirrors it through the pivot, so the
  // animation reads as the lever swinging towards and past the viewer.
  const handle = svg('g', { class: 'rw-bat' });
  handle.append(
    svg('path', { d: 'M26 40 L27.5 16 L32.5 16 L34 40 Z', class: 'rw-bat-shaft' }),
    svg('ellipse', { cx: 30, cy: 15, rx: 6.5, ry: 5.5, class: 'rw-bat-tip' }),
    svg('ellipse', { cx: 28.2, cy: 13.4, rx: 2.2, ry: 1.5, class: 'rw-bat-shine' }),
  );
  const face = svg('svg', { viewBox: '0 0 60 80', class: 'rw-toggle-svg' });
  const onLabel = svg('text', { x: 30, y: 7, class: 'rw-pos-label', 'text-anchor': 'middle' }, 'ON');
  const offLabel = svg('text', { x: 30, y: 78, class: 'rw-pos-label', 'text-anchor': 'middle' }, 'OFF');
  face.append(
    onLabel,
    svg('rect', { x: 10, y: 28, width: 40, height: 24, rx: 4, class: 'rw-escutcheon' }),
    handle,
    svg('circle', { cx: 30, cy: 40, r: 7, class: 'rw-pivot' }),
    svg('circle', { cx: 30, cy: 40, r: 3, class: 'rw-pivot-nut' }),
    offLabel,
  );
  const btn = h('button', { type: 'button', className: 'rw-toggle-btn', role: 'switch', ariaLabel: w.label ?? def.label }, face);
  btn.onclick = () => ctx.set(w.input, !ctx.input(w.input));
  const el = h('div', { className: 'rw-toggle', title: w.input }, plate(w.label ?? def.label), btn);
  return {
    el,
    update() {
      const on = Boolean(ctx.input(w.input));
      btn.setAttribute('aria-checked', String(on));
      handle.classList.toggle('off', !on);
      offLabel.classList.toggle('on', !on);
      onLabel.classList.toggle('on', on);
      btn.classList.toggle('on', on);
    },
  };
}

// ---------------------------------------------------------------- Rotary selector

function rotary(w: Extract<Widget, { kind: 'select' }>, ctx: UiContext): Rendered {
  const def = inputDef(ctx, w.input);
  const opts = def.options ?? [];
  const n = opts.length;
  const spread = n <= 2 ? 90 : 120;
  const angles = opts.map((_, i) => (n === 1 ? 0 : -spread / 2 + (i * spread) / (n - 1)));
  const cx = 70;
  const cy = 62;
  const face = svg('svg', { viewBox: '0 0 140 100', class: 'rw-rotary-svg' });
  const labels = opts.map((o, i) => {
    const [lx, ly] = polar(cx, cy, 44, angles[i]!);
    // Long position names wrap onto two engraved lines ("Control / banks").
    const lines = wrapLabel(o.label);
    const t = svg('text', { x: lx, y: ly - (lines.length - 1) * 4.5, class: 'rw-pos-label clickable', 'text-anchor': 'middle' });
    lines.forEach((line, k) => t.append(svg('tspan', { x: lx, dy: k ? 9 : 0 }, line)));
    t.append(svg('title', {}, o.label));
    t.addEventListener('click', () => ctx.set(w.input, o.value));
    const [dx, dy] = polar(cx, cy, 30, angles[i]!);
    face.append(svg('circle', { cx: dx, cy: dy, r: 1.8, class: 'rw-dot' }), t);
    return t;
  });
  const knob = svg('g', { class: 'rw-knob' });
  knob.append(svg('circle', { cx, cy, r: 22 }), svg('path', { d: `M${cx - 5} ${cy + 18} L${cx} ${cy - 24} L${cx + 5} ${cy + 18} Z`, class: 'rw-knob-bar' }));
  face.append(knob);
  knob.addEventListener('click', () => {
    const cur = opts.findIndex((o) => o.value === Number(ctx.input(w.input)));
    const next = opts[(cur + 1) % n];
    if (next) ctx.set(w.input, next.value);
  });
  const el = h('div', { className: `rw-rotary${n > 2 ? ' rw-span2' : ''}`, title: `${w.input}: click a position (or the knob to step)` }, plate(w.label ?? def.label), face);
  return {
    el,
    update() {
      const i = Math.max(0, opts.findIndex((o) => o.value === Number(ctx.input(w.input))));
      knob.style.transform = `rotate(${angles[i] ?? 0}deg)`;
      knob.style.transformOrigin = `${cx}px ${cy}px`;
      labels.forEach((t, k) => t.classList.toggle('on', k === i));
    },
  };
}

// ---------------------------------------------------------------- Pushbutton

function pushbutton(w: Extract<Widget, { kind: 'button' }>, ctx: UiContext): Rendered {
  const def = inputDef(ctx, w.input);
  const legend = w.input.endsWith('.OUT') ? '▲' : w.input.endsWith('.IN') ? '▼' : '';
  const cap = h('span', { className: 'rw-cap' }, legend);
  const btn = h('button', { type: 'button', className: `rw-push ${w.style ?? 'normal'}`, ariaLabel: w.label ?? def.label }, cap);
  if (def.kind === 'button') ctx.bindHold(btn, w.input);
  else btn.onclick = () => ctx.set(w.input, !ctx.input(w.input));
  if (w.style === 'danger' && def.kind === 'button') return guarded(w, def.label, btn);
  const el = h('div', { className: 'rw-button', title: w.input }, plate(w.label ?? def.label), btn);
  return { el, update: NOOP };
}

/**
 * Emergency buttons sit under a hinged clear cover: lift it first (it drops
 * back after a few seconds), then press. The keyboard shortcut is not guarded.
 */
function guarded(w: Extract<Widget, { kind: 'button' }>, label: string, btn: HTMLButtonElement): Rendered {
  const cover = h('button', { type: 'button', className: 'rw-guard-cover', ariaLabel: `Lift the cover over ${w.label ?? label}`, title: 'Lift the cover' });
  const well = h('div', { className: 'rw-guard' }, btn, cover);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    well.classList.remove('open');
    btn.tabIndex = -1;
  };
  cover.onclick = () => {
    well.classList.add('open');
    btn.tabIndex = 0;
    btn.focus();
    clearTimeout(timer);
    timer = setTimeout(close, 6000);
  };
  close();
  const el = h('div', { className: 'rw-button guarded', title: w.input }, plate(w.label ?? label), well);
  return { el, update: NOOP };
}

// ---------------------------------------------------------------- Reactor trip breakers

/** Breaker position lamps (red closed, green open, as on the board), with first-out and trip-signal windows. */
function tripPanel(ctx: UiContext): Rendered {
  const closed = h('div', { className: 'rw-lamp-lens red' });
  const open = h('div', { className: 'rw-lamp-lens green' });
  const first = h('div', { className: 'rw-window text' });
  const signals = h('div', { className: 'rw-window text' });
  const el = h(
    'div',
    { className: 'rw-trips rw-wide' },
    plate('Reactor trip breakers'),
    h('div', { className: 'rw-breaker' }, h('div', { className: 'rw-lamp' }, closed, h('div', { className: 'rw-lamp-text' }, 'CLOSED')), h('div', { className: 'rw-lamp' }, open, h('div', { className: 'rw-lamp-text' }, 'OPEN (TRIPPED)'))),
    h('div', { className: 'rw-trip-row' }, plate('First out'), first),
    h('div', { className: 'rw-trip-row' }, plate('Trip signals'), signals),
  );
  return {
    el,
    update() {
      const tripped = Boolean(ctx.value('RPS.TRIPPED'));
      closed.classList.toggle('on', !tripped);
      open.classList.toggle('on', tripped);
      first.textContent = tripped ? String(ctx.value('RPS.TRIP_CAUSE') ?? '—') : '—';
      const a = String(ctx.value('RPS.ACTIVE') ?? '—');
      signals.textContent = a;
      signals.classList.toggle('warn', a !== '—');
    },
  };
}

// ---------------------------------------------------------------- Permissive status lights

/** Backlit permissive status windows: the legend lights white when the permissive is in. */
function permissiveLights(ctx: UiContext): Rendered {
  const tiles = PERMISSIVES.map(([tag, name, desc]) => {
    const el = h('div', { className: 'rw-perm', title: tag }, h('div', { className: 'rw-perm-name' }, name), h('div', { className: 'rw-perm-desc' }, desc));
    return { tag, el };
  });
  return {
    el: h('div', { className: 'rw-perms rw-wide' }, ...tiles.map((t) => t.el)),
    update() {
      for (const t of tiles) t.el.classList.toggle('on', Boolean(ctx.value(t.tag)));
    },
  };
}

// ---------------------------------------------------------------- Setpoint station

function stepDecimals(step: number | undefined): number {
  if (!step) return 2;
  return Math.max(0, Math.min(4, Math.ceil(-Math.log10(step) - 1e-9)));
}

function setpoint(w: Extract<Widget, { kind: 'slider' }>, ctx: UiContext): Rendered {
  const def = inputDef(ctx, w.input);
  const step = def.step ?? 1;
  const decimals = stepDecimals(def.step);
  const win = h('div', { className: 'rw-window big amber' });
  const readback = w.readback ? h('div', { className: 'rw-readback' }) : null;
  const range = h('input', { type: 'range', className: 'rw-range', min: String(def.min ?? 0), max: String(def.max ?? 100), step: String(step) });
  const lo = def.min ?? 0;
  const hi = def.max ?? 100;
  const scaleLabels = [lo, (lo + hi) / 2, hi].map((v) => h('span', {}, formatValue(v, { precision: Math.abs(hi - lo) < 20 ? 1 : 0 })));
  const fader = h('div', { className: 'rw-fader' }, h('div', { className: 'rw-fader-slot' }), range, h('div', { className: 'rw-fader-ticks' }), h('div', { className: 'rw-fader-scale' }, ...scaleLabels));
  let dragging = false;
  range.addEventListener('pointerdown', () => (dragging = true));
  range.addEventListener('pointerup', () => (dragging = false));
  range.oninput = () => ctx.set(w.input, Number(range.value));
  const nudge = (k: number) => (e: MouseEvent) => {
    const big = e.shiftKey ? 10 : 1;
    ctx.set(w.input, Number(ctx.input(w.input)) + k * step * big);
  };
  const minus = h('button', { type: 'button', className: 'rw-nudge', title: 'Decrease (Shift: ×10)' }, '−');
  const plus = h('button', { type: 'button', className: 'rw-nudge', title: 'Increase (Shift: ×10)' }, '+');
  minus.onclick = nudge(-1);
  plus.onclick = nudge(1);
  win.title = 'Click to type a value';
  win.onclick = () => {
    const v = prompt(`${w.label ?? def.label}${def.unit ? ` (${def.unit})` : ''}`, String(ctx.input(w.input)));
    if (v !== null && Number.isFinite(Number(v))) ctx.set(w.input, Number(v));
  };
  const el = h(
    'div',
    { className: 'rw-setpoint rw-wide', title: w.input },
    plate(w.label ?? def.label),
    h('div', { className: 'rw-sp-row' }, minus, win, def.unit ? h('span', { className: 'rw-unit' }, def.unit) : null, plus),
    fader,
    readback,
  );
  return {
    el,
    update() {
      const v = Number(ctx.input(w.input));
      win.textContent = formatValue(v, { precision: decimals });
      if (!dragging) range.value = String(v);
      if (readback && w.readback) {
        const rd = tagDef(ctx, w.readback);
        readback.textContent = `Actual ${formatValue(ctx.value(w.readback), rd)}${rd.unit ? ` ${rd.unit}` : ''}`;
      }
    },
  };
}

// ---------------------------------------------------------------- Text fitting

/** Shrink a window's font until its text fits (status words such as "Rolling → 1800 rpm"). */
function fitText(el: HTMLElement): void {
  el.style.fontSize = '';
  if (!el.isConnected || !el.clientWidth) {
    requestAnimationFrame(() => el.isConnected && el.clientWidth && fitText(el));
    return;
  }
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (el.scrollWidth > el.clientWidth + 1 && size > 9) {
    size -= 1;
    el.style.fontSize = `${size}px`;
  }
}

// ---------------------------------------------------------------- Rod position indicators

const ROD_BANKS = [
  ['SA', 'SA'],
  ['SB', 'SB'],
  ['CA', 'A'],
  ['CB', 'B'],
  ['CC', 'C'],
  ['CD', 'D'],
] as const;
const ROD_STEPS = 228;

/** One vertical edgewise indicator per bank (0 at the bottom, 228 fully withdrawn) with a step counter. */
function rodPositions(ctx: UiContext): Rendered {
  const top = 8;
  const bottom = 132;
  const y = (p: number) => bottom - (Math.min(ROD_STEPS, Math.max(0, p)) / ROD_STEPS) * (bottom - top);
  const banks = ROD_BANKS.map(([id, label]) => {
    const face = svg('svg', { viewBox: '0 0 44 140', class: 'rw-rodpi-svg', role: 'img', 'aria-label': `Bank ${label} position` });
    face.append(svg('rect', { x: 1, y: 1, width: 42, height: 138, rx: 3, class: 'rw-face' }));
    for (let p = 0; p <= ROD_STEPS; p += 12) {
      const major = p % 48 === 0 || p === ROD_STEPS;
      face.append(svg('line', { x1: 6, x2: major ? 16 : 12, y1: y(p), y2: y(p), class: major ? 'rw-tick major' : 'rw-tick' }));
      if (major && p < ROD_STEPS) face.append(svg('text', { x: 18, y: y(p) + 3, class: 'rw-tick-label' }, String(p)));
    }
    face.append(svg('line', { x1: 6, x2: 16, y1: y(ROD_STEPS), y2: y(ROD_STEPS), class: 'rw-tick major' }));
    const pointer = svg('path', { d: 'M40 0 L30 -5 L30 5 Z', class: 'rw-pointer' });
    face.append(pointer);
    const count = h('div', { className: 'rw-odometer' });
    const bottomLamp = h('div', { className: 'rw-lamp-lens mini green', title: 'Rod bottom' });
    const el = h('div', { className: 'rw-rodpi' }, h('div', { className: 'rw-plate' }, label), face, count, bottomLamp);
    return { id, el, pointer, count, bottomLamp, last: NaN };
  });
  const overlap = h('div', { className: 'rw-window' });
  const limit = h('div', { className: 'rw-window' });
  const rilLamp = h('div', { className: 'rw-lamp-lens mini amber-lens' });
  const el = h(
    'div',
    { className: 'rw-rods rw-wide' },
    h('div', { className: 'rw-rodpi-row' }, ...banks.map((b) => b.el)),
    h(
      'div',
      { className: 'rw-rod-foot' },
      h('div', { className: 'rw-rod-stat' }, plate('Bank overlap'), overlap),
      h('div', { className: 'rw-rod-stat' }, plate('Insertion limit'), limit),
      h('div', { className: 'rw-rod-stat lamp' }, rilLamp, h('span', { className: 'rw-lamp-text' }, 'Below limit')),
    ),
  );
  return {
    el,
    update() {
      for (const b of banks) {
        const p = ctx.num(`ROD.${b.id}.POS`);
        if (p === b.last) continue;
        b.last = p;
        b.pointer.style.transform = `translateY(${y(p)}px)`;
        b.count.textContent = String(Math.round(p)).padStart(3, '0');
        b.bottomLamp.classList.toggle('on', p < 1);
      }
      const c = ctx.num('ROD.OVERLAP.COUNTER');
      const l = ctx.num('ROD.INSERTION_LIMIT');
      overlap.textContent = String(Math.round(c));
      limit.textContent = String(Math.round(l));
      rilLamp.classList.toggle('on', c < l && !ctx.value('RPS.TRIPPED'));
    },
  };
}

// ---------------------------------------------------------------- Reactivity balance meters

const RHO_TERMS = [
  ['RODS', 'Rods'],
  ['BORON', 'Boron'],
  ['DOPPLER', 'Doppler'],
  ['MOD', 'Moderator'],
  ['XENON', 'Xenon'],
  ['SAMARIUM', 'Samarium'],
] as const;

/** Centre-zero meters on a square-root scale (so a −2 pcm term still moves next to −15 000 pcm of boron). */
function reactivityMeters(ctx: UiContext): Rendered {
  const W = 220;
  const pad = 10;
  const sq = (v: number) => Math.sign(v) * Math.min(1, Math.sqrt(Math.abs(v) / 16000));
  const x = (v: number) => W / 2 + sq(v) * (W / 2 - pad);
  const marks = [-16000, -4000, -1000, 0, 1000, 4000, 16000];
  const rows = RHO_TERMS.map(([k, label]) => {
    const face = svg('svg', { viewBox: `0 0 ${W} 26`, class: 'rw-rho-svg' });
    face.append(svg('rect', { x: 1, y: 1, width: W - 2, height: 24, rx: 3, class: 'rw-face' }));
    for (const m of marks) face.append(svg('line', { x1: x(m), x2: x(m), y1: 4, y2: m === 0 ? 22 : 10, class: m === 0 ? 'rw-tick major' : 'rw-tick' }));
    const pointer = svg('path', { d: 'M0 24 L-5 13 L5 13 Z', class: 'rw-pointer' });
    face.append(pointer);
    const val = h('div', { className: 'rw-window' });
    const row = h('div', { className: 'rw-rho-row' }, h('div', { className: 'rw-plate' }, label), face, val);
    return { k, row, pointer, val };
  });
  const scale = h('div', { className: 'rw-rho-scale' }, h('span', {}, '−16k'), h('span', {}, '−4k'), h('span', {}, '0'), h('span', {}, '+4k'), h('span', {}, '+16k'));
  const total = h('div', { className: 'rw-window big' });
  const el = h(
    'div',
    { className: 'rw-rho rw-wide' },
    ...rows.map((r) => r.row),
    h('div', { className: 'rw-rho-row foot' }, h('span'), scale, h('span')),
    h('div', { className: 'rw-rho-total' }, plate('Total reactivity, pcm'), total),
  );
  return {
    el,
    update() {
      for (const r of rows) {
        const v = ctx.num(`RX.RHO.${r.k}`);
        r.pointer.style.transform = `translateX(${x(v)}px)`;
        r.val.textContent = `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(0)}`;
      }
      const t = ctx.num('RX.RHO.TOTAL');
      total.textContent = `${t >= 0 ? '+' : '−'}${Math.abs(t).toFixed(1)}`;
      total.classList.toggle('warn', Math.abs(t) > 50);
    },
  };
}

/** Split a label into at most two lines of about 12 characters, at the space nearest the middle. */
function wrapLabel(label: string): string[] {
  if (label.length <= 12 || !label.includes(' ')) return [label.length > 14 ? `${label.slice(0, 13)}…` : label];
  const mid = label.length / 2;
  let best = -1;
  for (let i = 0; i < label.length; i++) if (label[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
  return [label.slice(0, best), label.slice(best + 1)].map((l) => (l.length > 14 ? `${l.slice(0, 13)}…` : l));
}

// ---------------------------------------------------------------- Axial power meter bank (M11)

/** One horizontal edgewise meter per axial node on a single face, with axial offset and ΔI windows. */
function axialMeters(ctx: UiContext): Rendered {
  const N = AXIAL_NODES;
  const W = 300;
  const ROW = 208 / N;
  const top = 26;
  const H = top + N * ROW + 8;
  const x0 = 46;
  const x1 = W - 14;
  const MAX = 2;
  const x = (v: number) => x0 + (Math.max(0, Math.min(MAX, v)) / MAX) * (x1 - x0);
  const face = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'rw-axial-svg', role: 'img', 'aria-label': 'Axial power shape' });
  face.append(svg('rect', { x: 2, y: 2, width: W - 4, height: H - 4, rx: 4, class: 'rw-face' }));
  for (let v = 0; v <= MAX + 1e-9; v += 0.25) {
    const major = Math.abs(v * 2 - Math.round(v * 2)) < 1e-9;
    face.append(svg('line', { x1: x(v), x2: x(v), y1: top - (major ? 10 : 6), y2: top - 2, class: major ? 'rw-tick major' : 'rw-tick' }));
    if (major) face.append(svg('text', { x: x(v), y: top - 13, class: 'rw-tick-label', 'text-anchor': 'middle' }, v.toFixed(1)));
  }
  face.append(svg('line', { x1: x(1), x2: x(1), y1: top, y2: top + N * ROW, class: 'rw-axial-avg' }));
  face.append(svg('rect', { x: x(1.6), y: top, width: x(MAX) - x(1.6), height: N * ROW, class: 'rw-zone alarm-band faint' }));
  const pointers = Array.from({ length: N }, (_, k) => {
    const y = top + (N - 1 - k) * ROW + ROW / 2;
    face.append(svg('line', { x1: x0, x2: x1, y1: y, y2: y, class: 'rw-axial-track' }));
    if (k % 2 === 1) face.append(svg('text', { x: x0 - 6, y: y + 3, class: 'rw-tick-label', 'text-anchor': 'end' }, String(k + 1)));
    const p = svg('rect', { x: -1.5, y: y - ROW / 2 + 1, width: 3, height: Math.max(2, ROW - 2), class: 'rw-pointer' });
    face.append(p);
    return p;
  });
  face.append(svg('text', { x: 8, y: top + 8, class: 'rw-axial-end' }, 'TOP'), svg('text', { x: 8, y: top + N * ROW - 2, class: 'rw-axial-end' }, 'BTM'));
  const ao = h('div', { className: 'rw-window' });
  const afd = h('div', { className: 'rw-window' });
  const el = h(
    'div',
    { className: 'rw-axial rw-wide' },
    plate('Axial power (relative to average)'),
    face,
    h('div', { className: 'rw-axial-foot' }, plate('Axial offset'), ao, plate('ΔI'), afd),
  );
  return {
    el,
    update() {
      const shape = axialValues(ctx);
      pointers.forEach((p, k) => p.setAttribute('transform', `translate(${x(shape[k] ?? 0)} 0)`));
      ao.textContent = `${formatValue(ctx.value('NI.AO'), { precision: 1 })} %`;
      afd.textContent = afdText(ctx);
      const off = Math.abs(ctx.num('NI.AFD') - ctx.num('NI.AFD.TARGET')) > 5 && ctx.num('NI.PR.PCT') > 50;
      afd.classList.toggle('warn', off);
    },
  };
}
