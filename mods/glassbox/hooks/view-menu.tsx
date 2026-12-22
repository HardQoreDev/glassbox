// Il menù delle sezioni, al posto del pannello: una spunta per sezione, per
// scegliere quali Glassbox mostra. Una sezione tolta non occupa nemmeno la
// riga del titolo (chiuderla dal titolo, invece, la lascia lì). La scelta
// resta salvata per le sessioni dopo.
import type { RenderElement } from 'claude-code'

import { C } from './palette'
import { fit, len } from './ui'
import type { Els } from './ui'
import type { Views } from './view-title'

export type MenuItem = { id: string; title: string; color: string; about: string; isOn: boolean }

const INDENT = '  '

/** Le palette tra cui scegliere: ognuna con i colori delle sue sezioni, per vederla prima. */
export type Palettes = { current: string; set: (id: string) => void; list: { id: string; label: string; swatch: string[] }[] }

export function menuLines(el: Els, width: number, items: MenuItem[], toggle: (id: string) => void, back: () => void, views?: Views, palettes?: Palettes): RenderElement[] {
  const { Box, Button, Text } = el
  const titleW = Math.max(...items.map(i => len(i.title)))
  const head = '≡ Sections'
  const hint = '  what the pane shows'
  return [
    <Box key="menu:head" flexDirection="row" height={1} overflow="hidden">
      <Text>{INDENT}</Text>
      <Button key="menu-back" plain label="←" onPress={back} />
      <Text color={C.accent} bold>{` ${head}`}</Text>
      <Text dimColor>{fit(hint, Math.max(0, width - len(INDENT) - 2 - len(head)))}</Text>
    </Box>,
    <Box key="menu:rule" height={1} overflow="hidden">
      <Text color={C.accent} dimColor>
        {'▔'.repeat(width)}
      </Text>
    </Box>,
    // La vista: le finestre in griglia, o le sezioni una sotto l'altra.
    ...(views
      ? [
          <Box key="menu:view" flexDirection="row" height={1} overflow="hidden">
            <Text>{INDENT}</Text>
            <Text dimColor>{'view  '}</Text>
            {(['grid', 'list'] as const).flatMap((v, i) => [
              ...(i ? [<Text dimColor>{' · '}</Text>] : []),
              <Button key={`menu-view-${v}`} plain label={v === 'grid' ? 'Grid view' : 'List view'} onPress={() => views.set(v)}>
                <Text color={v === views.current ? views.color : undefined} dimColor={v !== views.current} bold={v === views.current}>
                  {v}
                </Text>
              </Button>,
            ])}
            <Text dimColor>{fit(views.current === 'grid' ? '   windows in a grid' : '   one below the other', Math.max(0, width - 22))}</Text>
          </Box>,
          <Box key="menu:view-gap" height={1}>
            <Text> </Text>
          </Box>,
        ]
      : []),
    ...items.map(item => {
      const mark = item.isOn ? '[x]' : '[ ]'
      const used = len(INDENT) + len(mark) + 1 + titleW + 2
      return (
        <Box key={`menu:${item.id}`} flexDirection="row" height={1} overflow="hidden">
          <Text>{INDENT}</Text>
          <Button key={`menu-${item.id}`} plain label={`${item.isOn ? 'Hide' : 'Show'} ${item.title}`} onPress={() => toggle(item.id)}>
            <Text color={item.isOn ? item.color : undefined} dimColor={!item.isOn} bold={item.isOn}>
              {`${mark} ${item.title}`}
            </Text>
          </Button>
          <Text>{' '.repeat(titleW - len(item.title) + 2)}</Text>
          <Text dimColor>{fit(item.about, Math.max(0, width - used))}</Text>
        </Box>
      )
    }),
    <Box key="menu:gap" height={1}>
      <Text> </Text>
    </Box>,
    // I colori: una riga per palette, con i colori delle sue sezioni.
    ...(palettes
      ? [
          <Box key="menu:palette" flexDirection="row" height={1} overflow="hidden">
            <Text>{INDENT}</Text>
            <Text dimColor>{fit('palette', width - len(INDENT))}</Text>
          </Box>,
          ...palettes.list.map(p => {
            const isOn = p.id === palettes.current
            const nameW = Math.max(...palettes.list.map(x => len(x.id)))
            const used = len(INDENT) + 4 + nameW + 2 + p.swatch.length + 2
            return (
              <Box key={`menu:palette:${p.id}`} flexDirection="row" height={1} overflow="hidden">
                <Text>{INDENT}</Text>
                <Button key={`menu-palette-${p.id}`} plain label={`Palette ${p.id}`} onPress={() => palettes.set(p.id)}>
                  <Text color={isOn ? C.accent : undefined} dimColor={!isOn} bold={isOn}>
                    {`${isOn ? '(•)' : '( )'} ${p.id}`}
                  </Text>
                </Button>
                <Text>{' '.repeat(nameW - len(p.id) + 2)}</Text>
                {p.swatch.map(c => (
                  <Text color={c}>■</Text>
                ))}
                <Text dimColor>{fit(`  ${p.label}`, Math.max(0, width - used + 2))}</Text>
              </Box>
            )
          }),
          <Box key="menu:palette-gap" height={1}>
            <Text> </Text>
          </Box>,
        ]
      : []),
    <Box key="menu:done" flexDirection="row" height={1} overflow="hidden">
      <Text>{INDENT}</Text>
      <Button key="menu-done" onPress={back}>
        <Text color={C.accent} bold>
          done
        </Text>
      </Button>
    </Box>,
  ]
}
