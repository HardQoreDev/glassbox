import { h, Fragment } from '../../src/jsx.ts'
// Le schede delle finestre, nella stessa lingua della griglia: un avviso su
// fondo colorato con i pulsanti pieni, e sotto le schede, con la riga del nome
// sulla tinta della sezione. I colori sono scritti tutti e vengono dalla
// palette, testo compreso: il fondo non è quello del terminale.
import { C, headBg, tint } from './palette';
import { fit, len, wrapText } from './ui';
// Due schede affiancate chiedono almeno queste colonne; sotto, una sull'altra.
export const BESIDE_MIN = 56;
/** I colori dell'avviso: la riga del titolo e il corpo, ognuna con il suo testo. */
export function toneColors(tone) {
    if (tone === 'good')
        return { ink: C.ok, head: tint(C.ok, 0.14), body: C.tile, text: C.ink };
    if (tone === 'bad')
        return { ink: C.alertInk, head: tint(C.bad, 0.22), body: C.alertBg, text: C.alertInk };
    return { ink: C.warn, head: tint(C.warn, 0.14, C.waitBg), body: C.waitBg, text: C.ink };
}
/** I colori dei pulsanti pieni: il primo del colore dell'avviso, gli altri neutri. */
export const buttonColors = (tone, isMain) => isMain ? { ink: C.ground, ground: tone === 'bad' ? C.bad : tone === 'warn' ? C.warn : C.ok } : { ink: C.ink, ground: tint(C.ink, 0.16) };
const cells = (el, row, w, bg) => {
    const used = row.reduce((n, c) => n + len(c.text), 0);
    const text = (c) => (h(el.Text, { color: c.color ?? C.ink, bold: c.bold, backgroundColor: c.bg ?? bg }, c.text));
    return (h(el.Box, { width: w, height: 1, flexDirection: "row", overflow: "hidden", backgroundColor: bg },
        row.map(c => c.press ? (h(el.Button, { key: c.key, plain: true, label: c.label ?? c.text.trim(), onPress: c.press }, c.parts ? c.parts.map(text) : text(c))) : (text(c))),
        used < w ? h(el.Text, { backgroundColor: bg }, ' '.repeat(w - used)) : null));
};
/** Una riga sola, su `bg`. */
export const rowLine = (w, row, bg) => el => cells(el, row, w, bg);
export const blank = el => h(el.Text, null, " ");
/** L'avviso: il segno e il titolo, il testo a capo, i pulsanti (nessuno quando non c'è niente da fare); `isTight` toglie la riga vuota sopra di loro. */
export function banner(w, tone, mark, title, text, actions, isTight = false) {
    const { ink, head, body, text: color } = toneColors(tone);
    const out = [
        el => cells(el, [{ text: fit(` ${mark} ${title}`, w), color: ink, bold: true }], w, head),
        ...wrapText(text, Math.max(8, w - 4)).map((t) => el => cells(el, [{ text: `   ${t}`, color }], w, body)),
    ];
    if (actions.length === 0)
        return out;
    // I pulsanti a capo quando non ci stanno tutti in una riga.
    const rows = [[{ text: '   ' }]];
    let used = 3;
    actions.forEach((a, i) => {
        const { ink: on, ground } = buttonColors(tone, i === 0);
        const wide = len(a.label) + 2;
        if (used > 3 && used + 2 + wide > w) {
            rows.push([{ text: '   ' }]);
            used = 3;
        }
        else if (used > 3) {
            rows.at(-1).push({ text: '  ' });
            used += 2;
        }
        rows.at(-1).push({ text: ` ${a.label} `, color: on, bg: ground, bold: true, key: a.key, label: a.label, press: a.press });
        used += wide;
    });
    if (!isTight)
        out.push(el => cells(el, [], w, body));
    out.push(...rows.map((r) => el => cells(el, r, w, body)));
    return out;
}
const cardRow = (card, i) => i === 0 ? { row: [{ text: ` ${card.title}`, color: card.color, bold: true }], bg: headBg(card.color) } : { row: card.rows[i - 1] ?? [], bg: C.tile };
/** Una scheda a tutta larghezza. */
export const cardLines = (w, card) => Array.from({ length: card.rows.length + 1 }, (_, i) => el => {
    const { row, bg } = cardRow(card, i);
    return cells(el, row, w, bg);
});
/** Due schede affiancate, alte uguali: la prima larga `leftW`, una colonna in mezzo, la seconda il resto. */
export const besideLines = (w, leftW, left, right) => Array.from({ length: Math.max(left.rows.length, right.rows.length) + 1 }, (_, i) => el => {
    const l = cardRow(left, i);
    const r = cardRow(right, i);
    return (h(el.Box, { flexDirection: "row", height: 1, overflow: "hidden" },
        cells(el, l.row, leftW, l.bg),
        h(el.Text, null, " "),
        cells(el, r.row, w - leftW - 1, r.bg)));
});
