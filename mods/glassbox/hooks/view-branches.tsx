// La vista semplice di GIT: il principale in alto e appesi sotto i branch
// attivi, ognuno con i commit in più e in meno del principale, com'è messo
// sul remoto e quando si è sincronizzato l'ultima volta. Un clic su un branch
// apre sotto il suo ultimo commit e dove è aperto; la riga in fondo conta i
// branch già uniti e un clic li elenca.
import type { RenderElement } from 'claude-code'

import { C } from './palette'
import { since } from './branches'
import type { BranchInfo, Sync } from './branches'
import { repo } from './repo'
import { SELECTED_BG, fit, len } from './ui'
import type { Els, Line } from './ui'
import { emptyLines } from './view-graph'

const AHEAD = '#40b0a6'
const BEHIND = '#ffb000'
const PUSH = '#40b0a6'
const PULL = '#59a4f9'
const GONE = '#f87171'
const REMOTE = '#b180d7'

export const branchView = {
  // Il ref del branch di cui si vedono i dettagli.
  selected: '',
  showMerged: false,
}

type Seg = { text: string; color?: string; dim?: boolean }

const segsW = (segs: readonly Seg[]): number => segs.reduce((w, s) => w + len(s.text), 0)

const segEls = (el: Els, segs: readonly Seg[]): RenderElement[] =>
  segs.map(s => (
    <el.Text color={s.color} dimColor={s.dim}>
      {s.text}
    </el.Text>
  ))

// I commit in più e in meno del principale, ognuno nella sua colonna.
const aheadOf = (b: BranchInfo): Seg | undefined => {
  if (b.ahead === undefined || b.behind === undefined) return undefined
  if (b.ahead === 0 && b.behind === 0) return { text: '=', dim: true }
  return b.ahead > 0 ? { text: `+${b.ahead}`, color: AHEAD } : undefined
}
const behindOf = (b: BranchInfo): Seg | undefined =>
  b.behind !== undefined && b.behind > 0 ? { text: `−${b.behind}`, color: BEHIND } : undefined

// I commit da spingere e da tirare giù, per un branch che segue un remoto.
const arrowsOf = (s: Sync): Seg[] =>
  s.kind !== 'diverged'
    ? []
    : [
        ...(s.ahead > 0 ? [{ text: `↑${s.ahead}`, color: PUSH }] : []),
        ...(s.ahead > 0 && s.behind > 0 ? [{ text: ' ' }] : []),
        ...(s.behind > 0 ? [{ text: `↓${s.behind}`, color: PULL }] : []),
      ]

// Com'è messo sul remoto, in una parola; `last sync` quando si sa da quando.
const stateOf = (b: BranchInfo): Seg | undefined => {
  const s = b.sync
  if (s.kind === 'local') return { text: 'local', dim: true }
  if (s.kind === 'gone') return { text: 'gone', color: GONE }
  if (s.kind === 'remote') return { text: 'remote', color: REMOTE }
  if (b.synced) return { text: 'last sync', dim: true }
  return s.kind === 'synced' ? { text: 'synced', dim: true } : undefined
}

// `3m ago`, `just now`.
const agoText = (seconds: number, now: number): string => {
  const t = since(seconds * 1000, now)
  return t === 'now' ? 'just now' : `${t} ago`
}

const commits = (n: number) => `${n} commit${n === 1 ? '' : 's'}`

const vsText = (b: BranchInfo, base: string): string => {
  const { ahead, behind } = b
  if (ahead === undefined || behind === undefined) return ''
  if (ahead === 0 && behind === 0) return `same commit as ${base}`
  if (behind === 0) return `${commits(ahead)} ahead of ${base}`
  if (ahead === 0) return `${commits(behind)} behind ${base}`
  return `${commits(ahead)} ahead of ${base}, ${behind} behind`
}

const syncText = (b: BranchInfo): string => {
  const s = b.sync
  if (s.kind === 'synced') return `in sync with ${b.remote}`
  if (s.kind === 'local') return 'not on any remote'
  if (s.kind === 'gone') return `${b.remote} was deleted on the remote`
  if (s.kind === 'remote') return `only on the remote, as ${b.remote}`
  return `${b.remote}: ${[s.ahead > 0 ? `${s.ahead} to push` : '', s.behind > 0 ? `${s.behind} to pull` : ''].filter(Boolean).join(', ')}`
}

const tilde = (path: string): string => (repo.home && path.startsWith(`${repo.home}/`) ? `~${path.slice(repo.home.length)}` : path)

// Sotto il branch scelto: l'ultimo commit, il confronto con il principale, il
// remoto e il worktree in cui è aperto, se non è questo.
const detailTexts = (b: BranchInfo, isTrunk: boolean, base: string, now: number): string[] => [
  b.subject,
  `${b.short} · ${b.author} · committed ${agoText(b.time, now)}`,
  isTrunk ? `the branches below are compared with ${base}` : vsText(b, base),
  syncText(b),
  b.synced ? `last sync ${agoText(b.synced.time, now)}${b.synced.by ? `, by ${b.synced.by}` : ''}` : '',
  b.worktree !== '' && b.worktree !== repo.top ? `open in ${tilde(b.worktree)}` : '',
].filter(Boolean)

const detailLines = (b: BranchInfo, rail: string, texts: readonly string[], width: number): Line[] =>
  texts.map((text, i) => el => (
    <el.Box key={`bd:${b.ref}:${i}`} flexDirection="row" height={1} overflow="hidden" backgroundColor={SELECTED_BG}>
      <el.Text dimColor>{`${rail}${fit(text, Math.max(4, width - len(rail)))}`}</el.Text>
    </el.Box>
  ))

export function branchLines(width: number, now: number, select: (ref: string) => void, toggleMerged: () => void): Line[] {
  const empty = emptyLines(width)
  if (empty) return empty
  const { trunk, active, merged, baseName } = repo.branches
  if (!trunk) return [el => <el.Text dimColor>{fit('No branches.', width)}</el.Text>]

  // Le colonne a destra, larghe quanto il loro testo più lungo.
  const rows = [trunk, ...active]
  const aheadW = Math.max(0, ...active.map(b => len(aheadOf(b)?.text ?? '')))
  const behindW = Math.max(0, ...active.map(b => len(behindOf(b)?.text ?? '')))
  const vsW = aheadW + (aheadW > 0 && behindW > 0 ? 1 : 0) + behindW
  const arrowsW = Math.max(...rows.map(b => segsW(arrowsOf(b.sync))))
  const stateW = Math.max(...rows.map(b => len(stateOf(b)?.text ?? '')))
  const timeOf = (b: BranchInfo) => (b.synced ? since(b.synced.time * 1000, now) : '')
  const timeW = Math.max(...rows.map(b => len(timeOf(b))))
  const rightW = (vsW > 0 ? vsW + 2 : 0) + (arrowsW > 0 ? arrowsW + 1 : 0) + stateW + (timeW > 0 ? 1 + timeW : 0)

  const lines: Line[] = []
  const row = (b: BranchInfo, prefix: string, rail: string, isTrunk: boolean) => {
    const isSelected = branchView.selected === b.ref
    const mark = b.isCurrent ? '◎ ' : ''
    const name = fit(b.name, Math.max(4, width - len(prefix) - len(mark) - rightW - 1))
    const pad = ' '.repeat(Math.max(1, width - len(prefix) - len(mark) - len(name) - rightW))
    const ahead = isTrunk ? undefined : aheadOf(b)
    const behind = isTrunk ? undefined : behindOf(b)
    const vs: Seg[] =
      vsW === 0
        ? []
        : [
            { text: ' '.repeat(aheadW - len(ahead?.text ?? '')) },
            ...(ahead ? [ahead] : []),
            { text: ' '.repeat(vsW - aheadW - len(behind?.text ?? '')) },
            ...(behind ? [behind] : []),
            { text: '  ' },
          ]
    const arrows = arrowsOf(b.sync)
    const state = stateOf(b)
    const time = timeOf(b)
    const right: Seg[] = [
      ...(arrowsW > 0 ? [{ text: ' '.repeat(arrowsW - segsW(arrows)) }, ...arrows, { text: ' ' }] : []),
      ...(state ? [state] : []),
      { text: ' '.repeat(stateW - len(state?.text ?? '')) },
      ...(timeW > 0 ? [{ text: ' '.repeat(1 + timeW - len(time)) }, { text: time, dim: true }] : []),
    ]

    lines.push(el => (
      <el.Box key={`b:${b.ref}`} flexDirection="row" height={1} overflow="hidden" backgroundColor={isSelected ? SELECTED_BG : undefined}>
        <el.Text dimColor>{prefix}</el.Text>
        <el.Button key={`branch:${b.ref}`} plain label={b.name} onPress={() => select(b.ref)}>
          <el.Text color={b.isCurrent ? C.link : undefined} bold={b.isCurrent || isTrunk}>
            {`${mark}${name}`}
          </el.Text>
        </el.Button>
        <el.Text>{pad}</el.Text>
        {segEls(el, vs)}
        {segEls(el, right)}
      </el.Box>
    ))
    if (isSelected) lines.push(...detailLines(b, rail, detailTexts(b, isTrunk, baseName, now), width))
  }

  row(trunk, '', active.length > 0 ? '│  ' : '   ', true)
  active.forEach((b, i) => {
    const isLast = i === active.length - 1
    row(b, isLast ? '└─ ' : '├─ ', isLast ? '   ' : '│  ', false)
  })

  if (merged.length > 0) {
    const label = `${branchView.showMerged ? '▾' : '▸'} ${merged.length} merged`
    lines.push(el => (
      <el.Box key="b:merged" flexDirection="row" height={1} overflow="hidden">
        <el.Text>{'   '}</el.Text>
        <el.Button key="branches-merged" plain label={label} onPress={toggleMerged}>
          <el.Text dimColor>{label}</el.Text>
        </el.Button>
      </el.Box>
    ))
    if (branchView.showMerged) {
      for (const b of merged) {
        const name = fit(b.name, Math.max(4, width - 5))
        lines.push(el => (
          <el.Box key={`m:${b.ref}`} flexDirection="row" height={1} overflow="hidden">
            <el.Text dimColor>{`     ${name}`}</el.Text>
          </el.Box>
        ))
      }
    }
  }
  return lines
}
