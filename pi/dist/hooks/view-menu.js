import { h, Fragment } from '../../src/jsx.ts'
import { C } from './palette';
import { fit, len } from './ui';
const INDENT = '  ';
export function menuLines(el, width, items, toggle, back, views, palettes) {
    const { Box, Button, Text } = el;
    const titleW = Math.max(...items.map(i => len(i.title)));
    const head = '≡ Sections';
    const hint = '  what the pane shows';
    return [
        h(Box, { key: "menu:head", flexDirection: "row", height: 1, overflow: "hidden" },
            h(Text, null, INDENT),
            h(Button, { key: "menu-back", plain: true, label: "\u2190", onPress: back }),
            h(Text, { color: C.accent, bold: true }, ` ${head}`),
            h(Text, { dimColor: true }, fit(hint, Math.max(0, width - len(INDENT) - 2 - len(head))))),
        h(Box, { key: "menu:rule", height: 1, overflow: "hidden" },
            h(Text, { color: C.accent, dimColor: true }, '▔'.repeat(width))),
        // La vista: le finestre in griglia, o le sezioni una sotto l'altra.
        ...(views
            ? [
                h(Box, { key: "menu:view", flexDirection: "row", height: 1, overflow: "hidden" },
                    h(Text, null, INDENT),
                    h(Text, { dimColor: true }, 'view  '),
                    ['grid', 'list'].flatMap((v, i) => [
                        ...(i ? [h(Text, { dimColor: true }, ' · ')] : []),
                        h(Button, { key: `menu-view-${v}`, plain: true, label: v === 'grid' ? 'Grid view' : 'List view', onPress: () => views.set(v) },
                            h(Text, { color: v === views.current ? views.color : undefined, dimColor: v !== views.current, bold: v === views.current }, v)),
                    ]),
                    h(Text, { dimColor: true }, fit(views.current === 'grid' ? '   windows in a grid' : '   one below the other', Math.max(0, width - 22)))),
                h(Box, { key: "menu:view-gap", height: 1 },
                    h(Text, null, " ")),
            ]
            : []),
        ...items.map(item => {
            const mark = item.isOn ? '[x]' : '[ ]';
            const used = len(INDENT) + len(mark) + 1 + titleW + 2;
            return (h(Box, { key: `menu:${item.id}`, flexDirection: "row", height: 1, overflow: "hidden" },
                h(Text, null, INDENT),
                h(Button, { key: `menu-${item.id}`, plain: true, label: `${item.isOn ? 'Hide' : 'Show'} ${item.title}`, onPress: () => toggle(item.id) },
                    h(Text, { color: item.isOn ? item.color : undefined, dimColor: !item.isOn, bold: item.isOn }, `${mark} ${item.title}`)),
                h(Text, null, ' '.repeat(titleW - len(item.title) + 2)),
                h(Text, { dimColor: true }, fit(item.about, Math.max(0, width - used)))));
        }),
        h(Box, { key: "menu:gap", height: 1 },
            h(Text, null, " ")),
        // I colori: una riga per palette, con i colori delle sue sezioni.
        ...(palettes
            ? [
                h(Box, { key: "menu:palette", flexDirection: "row", height: 1, overflow: "hidden" },
                    h(Text, null, INDENT),
                    h(Text, { dimColor: true }, fit('palette', width - len(INDENT)))),
                ...palettes.list.map(p => {
                    const isOn = p.id === palettes.current;
                    const nameW = Math.max(...palettes.list.map(x => len(x.id)));
                    const used = len(INDENT) + 4 + nameW + 2 + p.swatch.length + 2;
                    return (h(Box, { key: `menu:palette:${p.id}`, flexDirection: "row", height: 1, overflow: "hidden" },
                        h(Text, null, INDENT),
                        h(Button, { key: `menu-palette-${p.id}`, plain: true, label: `Palette ${p.id}`, onPress: () => palettes.set(p.id) },
                            h(Text, { color: isOn ? C.accent : undefined, dimColor: !isOn, bold: isOn }, `${isOn ? '(•)' : '( )'} ${p.id}`)),
                        h(Text, null, ' '.repeat(nameW - len(p.id) + 2)),
                        p.swatch.map(c => (h(Text, { color: c }, "\u25A0"))),
                        h(Text, { dimColor: true }, fit(`  ${p.label}`, Math.max(0, width - used + 2)))));
                }),
                h(Box, { key: "menu:palette-gap", height: 1 },
                    h(Text, null, " ")),
            ]
            : []),
        h(Box, { key: "menu:done", flexDirection: "row", height: 1, overflow: "hidden" },
            h(Text, null, INDENT),
            h(Button, { key: "menu-done", onPress: back },
                h(Text, { color: C.accent, bold: true }, "done"))),
    ];
}
