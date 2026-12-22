// TEAM: il gruppo con cui si condividono le sessioni, come sezione del pannello.
// Dice in che gruppo si è, se questa sessione verrà spinta e perché no, l'ultima
// spinta e l'ultimo errore; i pulsanti fanno quello che fa /glassbox team.
// Entrare in un gruppo (join) o prepararne uno (invite) restano comandi: la
// chiave si scrive nel terminale, non passa dal pannello. Anche uscirne (leave):
// per rientrare serve di nuovo la chiave, e un clic sbagliato costerebbe troppo.
import { C } from './palette'
import { team, teamState, teamSummary, when } from './share'
import { fit } from './ui'
import type { Line } from './ui'

type Seg = { text: string; color?: string; dim?: boolean; bold?: boolean }

/** Cosa dice la finestra TEAM della griglia: una parola. */
export function teamTile(): { value: string; color?: string } {
  const state = teamState()
  if (state === 'unknown') return { value: 'unknown', color: C.dim }
  if (state === 'none') return { value: 'no team', color: C.dim }
  if (state === 'failed') return { value: 'failed', color: C.bad }
  if (state === 'not shared') return { value: 'not shared', color: C.dim }
  return { value: 'shared', color: C.ok }
}

/** Il testo accanto al titolo: il gruppo e come sta questa sessione. */
export function teamHeadInfo(): Seg[] {
  const state = teamState()
  if (state === 'unknown' || state === 'none') return [{ text: state === 'none' ? 'no team' : 'unknown', dim: true }]
  return [
    { text: team.status?.team ?? '?', color: C.team, bold: true },
    state === 'failed' ? { text: ' · push failed', color: C.bad } : { text: ` · ${state}`, dim: true },
  ]
}

/** I pulsanti della finestra: le parole dopo /glassbox team. */
export type TeamActions = { run: (words: string[]) => void; isSkipped: boolean; isExcluded: boolean }

export function teamLines(width: number, act: TeamActions): Line[] {
  const s = team.status
  const state = teamState()
  const text = (t: string, color?: string, bold = false): Line => el => (
    <el.Text color={color} bold={bold}>
      {fit(t, width)}
    </el.Text>
  )
  const dim = (t: string): Line => el => <el.Text dimColor>{fit(t, width)}</el.Text>
  if (state === 'unknown') return [dim(teamSummary())]
  if (state === 'none' || !s)
    return [
      text('Not in a team: no session is shared.'),
      dim('/glassbox team join enters a team with its key; /glassbox team'),
      dim('invite <owner/repo> <team> prepares a private repository.'),
    ]
  const actions: { key: string; label: string; words: string[] }[] = [
    { key: 'team-sync', label: 'push now', words: ['sync'] },
    act.isSkipped ? { key: 'team-share', label: 'share this session', words: ['share'] } : { key: 'team-skip', label: "don't share this", words: ['skip'] },
    act.isExcluded ? { key: 'team-include', label: 'include project', words: ['include'] } : { key: 'team-exclude', label: 'exclude project', words: ['exclude'] },
  ]
  return [
    el => (
      <el.Box flexDirection="row" height={1} overflow="hidden">
        <el.Text color={C.team} bold>
          {s.team ?? '?'}
        </el.Text>
        <el.Text dimColor>{fit(` · ${s.repo ?? ''} · as ${s.handle ?? '?'}`, Math.max(0, width - (s.team ?? '?').length))}</el.Text>
      </el.Box>
    ),
    state === 'shared'
      ? text('This session is pushed when it ends.', C.ok)
      : state === 'failed'
        ? text(`The last push failed: ${s.lastError?.message ?? ''}`, C.bad)
        : text(`This session is not shared: ${team.why || 'excluded by hand'}.`),
    dim(s.lastPush ? `Last push ${when(s.lastPush.at)} · ${s.lastPush.folder}` : 'Nothing pushed yet.'),
    ...(s.exclude?.length ? [dim(`Excluded: ${s.exclude.join(', ')}`)] : []),
    dim(`Joined ${when(s.joinedAt)}. /glassbox team leave leaves it.`),
    el => <el.Text> </el.Text>,
    el => (
      <el.Box flexDirection="row" height={1} overflow="hidden">
        {actions.flatMap((a, i) => [
          ...(i > 0 ? [<el.Text dimColor>{' · '}</el.Text>] : []),
          <el.Button key={a.key} plain label={a.label} onPress={() => act.run(a.words)}>
            <el.Text color={C.accent}>{a.label}</el.Text>
          </el.Button>,
        ])}
      </el.Box>
    ),
  ]
}
