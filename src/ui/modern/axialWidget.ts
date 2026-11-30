/** Axial power shape (M11): one bar per axial node, the core average marked, with the axial offset and ΔI against its band. */
import type { UiContext } from '../context';
import { h, svg } from '../dom';
import { formatValue } from '../format';
import type { Rendered } from './widgets';

export const axialValues = (ctx: UiContext): number[] => {
  const v = ctx.value('CORE.AXIAL');
  if (typeof v !== 'string' || !v) return [];
  try {
    return JSON.parse(v) as number[];
  } catch {
    return [];
  }
};

/** ΔI against its band: "−9.8 % (target −10.0 ± 5)". */
export function afdText(ctx: UiContext): string {
  return `${formatValue(ctx.value('NI.AFD'), { precision: 1 })} % (target ${formatValue(ctx.value('NI.AFD.TARGET'), { precision: 1 })} ± 5)`;
}

export function axialShapeWidget(ctx: UiContext): Rendered {
  const W = 260;
  const H = 230;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'axial', role: 'img', 'aria-label': 'Axial power shape' });
  let bars: SVGRectElement[] = [];
  const build = (n: number) => {
    for (const b of bars) b.remove();
    const rowH = 200 / n;
    bars = Array.from({ length: n }, (_, k) => {
      const y = H - 20 - (k + 1) * rowH;
      const b = svg('rect', { x: 40, y: y + 0.5, height: Math.max(1, rowH - 1), width: 0, class: 'axial-bar' });
      root.append(b);
      return b;
    });
  };
  root.append(
    svg('line', { x1: 140, x2: 140, y1: 0, y2: H - 20, class: 'axial-avg' }),
    svg('text', { x: 4, y: 12, class: 'axial-label' }, 'Top'),
    svg('text', { x: 4, y: H - 24, class: 'axial-label' }, 'Bottom'),
    svg('text', { x: 140, y: H - 4, class: 'axial-label', 'text-anchor': 'middle' }, 'average'),
  );
  const ao = h('span', { className: 'w-val' });
  const afd = h('span', { className: 'w-val' });
  const el = h(
    'div',
    { className: 'w-axial' },
    root,
    h('div', { className: 'w-value' }, h('span', { className: 'w-label' }, 'Axial offset'), h('span', { className: 'w-readout' }, ao)),
    h('div', { className: 'w-value' }, h('span', { className: 'w-label' }, 'ΔI'), h('span', { className: 'w-readout' }, afd)),
  );
  return {
    el,
    update() {
      const shape = axialValues(ctx);
      if (shape.length !== bars.length) build(shape.length);
      bars.forEach((b, k) => {
        const v = shape[k] ?? 0;
        b.setAttribute('width', String(Math.max(0, Math.min(210, v * 100))));
        b.classList.toggle('high', v > 1.6);
      });
      ao.textContent = `${formatValue(ctx.value('NI.AO'), { precision: 1 })} %`;
      afd.textContent = afdText(ctx);
    },
  };
}
