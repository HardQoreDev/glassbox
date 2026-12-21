import { h, Fragment } from '../../src/jsx.ts'
import { fit, len } from './ui';
// Il fondo su cui si mescolano le tinte, il testo chiaro delle finestre.
const GROUND = '#0d1117';
const INK = '#e6edf3';
const DIM = '#9da7b3';
export const TILE_BG = '#161b22';
export const ALERT_BG = '#3b1219';
export const ALERT_INK = '#ffd7d7';
export const WAIT_BG = '#2a2208';
/** Il colore `color` con `share` della sua luce, sul fondo scuro. */
export function tint(color, share, ground = GROUND) {
    const rgb = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : undefined);
    const a = rgb(color);
    const b = rgb(ground);
    if (!a || !b)
        return TILE_BG;
    return `#${a.map((v, i) => Math.round(v * share + b[i] * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
}
/** Quante finestre per riga, e quanto è larga ognuna: quattro se ci stanno, se no due. */
export function gridShape(width) {
    const cols = width >= 4 * 12 + 3 ? 4 : 2;
    return { cols, w: Math.max(6, Math.floor((width - (cols - 1)) / cols)) };
}
const pad = (segs, w) => {
    const used = segs.reduce((n, s) => n + len(s.text), 0);
    return used < w ? [...segs, { text: ' '.repeat(w - used) }] : segs;
};
const headOf = (t, w) => {
    const mark = t.mark ? len(t.mark.text) + 1 : 0;
    const name = fit(t.title, Math.max(1, w - 2 - mark));
    const gap = Math.max(1, w - 1 - len(name) - mark);
    return [
        { text: ` ${name}`, color: t.alert ? ALERT_INK : t.color, bold: true },
        { text: ' '.repeat(gap) },
        ...(t.mark ? [{ ...t.mark, bold: true }, { text: ' ' }] : []),
    ];
};
const valueOf = (t, w) => pad([{ text: ` ${fit(t.value, Math.max(1, w - 2))}`, color: t.valueColor ?? INK, bold: true }], w);
/**
 * Le righe della griglia: per ogni fila di finestre una riga col nome, su una
 * tinta del colore della sezione, e una col valore; quella aperta ha il valore
 * su una tinta più accesa. `gap` lascia una riga vuota fra una fila e l'altra.
 */
export function gridLines(el, width, tiles, open, press, gap) {
    const { cols, w } = gridShape(width);
    const out = [];
    for (let i = 0; i < tiles.length; i += cols) {
        const row = tiles.slice(i, i + cols);
        if (i > 0 && gap)
            out.push(h(el.Box, { key: `grid:gap:${i}`, height: 1 },
                h(el.Text, null, " ")));
        for (const part of ['head', 'value'])
            out.push(h(el.Box, { key: `grid:${i}:${part}`, flexDirection: "row", height: 1, overflow: "hidden" }, row.flatMap((t, j) => {
                const bg = part === 'head' ? (t.alert ? ALERT_BG : tint(t.color, 0.2)) : t.id === open ? tint(t.color, 0.3) : TILE_BG;
                const segs = part === 'head' ? headOf(t, w) : valueOf(t, w);
                return [
                    ...(j > 0 ? [h(el.Text, null, " ")] : []),
                    h(el.Box, { width: w, height: 1, overflow: "hidden", backgroundColor: bg },
                        h(el.Button, { key: part === 'head' ? `tile:${t.id}` : `tile:${t.id}:value`, plain: true, label: `${t.title}: ${t.value}`, onPress: () => press(t.id) }, segs.map(s => (h(el.Text, { color: s.color, dimColor: s.dim, bold: s.bold, backgroundColor: bg }, s.text))))),
                ];
            })));
    }
    return out;
}
/** Gli avvisi sopra la griglia, una riga ciascuno, a tutta larghezza: un clic apre la sezione. */
export function alertLines(el, width, alerts) {
    const open = 'open ›';
    return alerts.map(a => {
        const text = fit(a.text, Math.max(1, width - len(a.icon) - len(open) - 5));
        const gap = Math.max(1, width - 1 - len(a.icon) - 1 - len(text) - len(open) - 1);
        return (h(el.Box, { key: `alert:${a.key}`, flexDirection: "row", height: 1, overflow: "hidden", backgroundColor: a.ground },
            h(el.Button, { key: `alert:${a.key}`, plain: true, label: a.text, onPress: a.press },
                h(el.Text, { color: a.color, bold: true, backgroundColor: a.ground }, ` ${a.icon} `),
                h(el.Text, { color: a.color === ALERT_INK ? ALERT_INK : INK, backgroundColor: a.ground }, text),
                h(el.Text, { backgroundColor: a.ground }, ' '.repeat(gap)),
                h(el.Text, { color: a.color, bold: true, backgroundColor: a.ground }, open),
                h(el.Text, { backgroundColor: a.ground }, " "))));
    });
}
/** La riga sotto la griglia quando nessuna finestra è aperta. */
export function hintLine(el, width) {
    return (h(el.Box, { key: "grid:hint", height: 1, overflow: "hidden" },
        h(el.Text, { color: DIM }, fit(' Click a window to open it below; click it again to close it.', width))));
}
