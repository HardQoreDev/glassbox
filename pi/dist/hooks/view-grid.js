import { h, Fragment } from '../../src/jsx.ts'
import { C, headBg, openBg } from './palette';
import { fit, len } from './ui';
// Una finestra stretta di così tiene ancora il valore più lungo (`no changes`, `↑2 to push`).
const TILE_MIN = 12;
/** Quante finestre per riga, e quanto è larga ognuna: quattro se ci stanno, se no due, se no una. */
export function gridShape(width) {
    const cols = [4, 2].find(n => Math.floor((width - (n - 1)) / n) >= TILE_MIN) ?? 1;
    return { cols, w: Math.max(1, Math.floor((width - (cols - 1)) / cols)) };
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
        { text: ` ${name}`, color: t.alert ? C.alertInk : t.color, bold: true },
        { text: ' '.repeat(gap) },
        ...(t.mark ? [{ ...t.mark, bold: true }, { text: ' ' }] : []),
    ];
};
const valueOf = (t, w) => pad([{ text: ` ${fit(t.value, Math.max(1, w - 2))}`, color: t.valueColor ?? C.ink, bold: true }], w);
/**
 * Le righe della griglia: per ogni fila di finestre una riga col nome, su una
 * tinta del colore della sezione, e una col valore; quelle aperte hanno il
 * valore su una tinta più accesa. `gap` lascia una riga vuota fra una fila e l'altra.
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
                const bg = part === 'head' ? (t.alert ? C.alertBg : headBg(t.color)) : open.includes(t.id) ? openBg(t.color) : C.tile;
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
        return (h(el.Box, { key: `alert-row:${a.key}`, flexDirection: "row", height: 1, overflow: "hidden", backgroundColor: a.ground },
            h(el.Button, { key: `alert:${a.key}`, plain: true, label: a.text, onPress: a.press },
                h(el.Text, { color: a.color, bold: true, backgroundColor: a.ground }, ` ${a.icon} `),
                h(el.Text, { color: a.color === C.alertInk ? C.alertInk : C.ink, backgroundColor: a.ground }, text),
                h(el.Text, { backgroundColor: a.ground }, ' '.repeat(gap)),
                h(el.Text, { color: a.color, bold: true, backgroundColor: a.ground }, open),
                h(el.Text, { backgroundColor: a.ground }, " "))));
    });
}
/** La riga sotto la griglia quando nessuna finestra è aperta. */
export function hintLine(el, width) {
    return (h(el.Box, { key: "grid:hint", height: 1, overflow: "hidden" },
        h(el.Text, { dimColor: true }, fit(' Click a window to open it below.', width))));
}
