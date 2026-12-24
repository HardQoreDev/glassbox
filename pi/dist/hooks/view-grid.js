import { h, Fragment } from '../../src/jsx.ts'
import { C, headBg, hoverBg, openBg } from './palette';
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
        { text: name, color: t.alert ? C.alertInk : t.color, bold: true },
        { text: ' '.repeat(gap) },
        ...(t.mark ? [{ ...t.mark, bold: true }, { text: ' ' }] : []),
    ];
};
const valueOf = (t, w) => pad([{ text: fit(t.value, Math.max(1, w - 2)), color: t.valueColor ?? C.ink, bold: true }], w - 1);
// Una finestra: un pulsante solo, alto due righe, così il mouse la accende
// tutta, dal nome o dal valore. Dentro un pulsante con dei Box il terminale non
// inverte il testo: tiene libera la prima colonna, dove col mouse sopra disegna
// una barretta. Quella colonna prende il colore dalle due righe dietro.
const tileBox = (el, t, w, isOpen, press) => {
    const hot = hoverBg(t.color);
    const rows = [
        { segs: headOf(t, w), bg: t.alert ? C.alertBg : headBg(t.color) },
        { segs: valueOf(t, w), bg: isOpen ? openBg(t.color) : C.tile },
    ];
    return (h(el.Box, { key: `window:${t.id}`, width: w, height: 2, flexDirection: "column", overflow: "hidden", hover: { backgroundColor: hot } },
        h(el.Box, { position: "absolute", top: 0, left: 0, width: w, height: 2, flexDirection: "column" }, rows.map(r => (h(el.Box, { width: w, height: 1, backgroundColor: r.bg, hover: { backgroundColor: hot } },
            h(el.Text, null, " "))))),
        h(el.Button, { key: `tile:${t.id}`, plain: true, label: `${t.title}: ${t.value}`, onPress: press },
            h(el.Box, { flexDirection: "column", width: w - 1 }, rows.map(r => (h(el.Box, { width: w - 1, height: 1, flexDirection: "row", overflow: "hidden", backgroundColor: r.bg, hover: { backgroundColor: hot } }, r.segs.map(s => (h(el.Text, { color: s.color, dimColor: s.dim, bold: s.bold, hover: { color: C.ink } }, s.text))))))))));
};
/** Quante file di finestre ha la griglia, ognuna alta due righe. */
export const gridRows = (width, count) => Math.ceil(count / gridShape(width).cols);
/**
 * La griglia, una fila di finestre dopo l'altra: il nome su una tinta del
 * colore della sezione, e sotto il valore; quelle aperte hanno il valore su una
 * tinta più accesa. `gap` lascia una riga vuota fra una fila e l'altra.
 */
export function gridLines(el, width, tiles, open, press, gap) {
    const { cols, w } = gridShape(width);
    const out = [];
    for (let i = 0; i < tiles.length; i += cols) {
        if (i > 0 && gap)
            out.push(h(el.Box, { key: `grid:gap:${i}`, height: 1 },
                h(el.Text, null, " ")));
        out.push(h(el.Box, { key: `grid:${i}`, flexDirection: "row", height: 2, overflow: "hidden" }, tiles.slice(i, i + cols).flatMap((t, j) => [
            ...(j > 0
                ? [
                    h(el.Box, { width: 1, height: 2 },
                        h(el.Text, null, " ")),
                ]
                : []),
            tileBox(el, t, w, open.includes(t.id), () => press(t.id)),
        ])));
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
