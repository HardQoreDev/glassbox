import { h, Fragment } from '../../src/jsx.ts'
// TEAM: il gruppo con cui si condividono le sessioni, come sezione del pannello.
// Dice in che gruppo si è, se questa sessione verrà spinta e perché no, l'ultima
// spinta e l'ultimo errore; i pulsanti fanno quello che fa /glassbox team.
// Entrare in un gruppo (join) o prepararne uno (invite) restano comandi: la
// chiave si scrive nel terminale, non passa dal pannello. Anche uscirne (leave):
// per rientrare serve di nuovo la chiave, e un clic sbagliato costerebbe troppo.
import { TEAM_COLOR, team, teamState, teamSummary, when } from './share';
import { fit } from './ui';
const OK = '#4ade80';
const BAD = '#f87171';
/** Cosa dice la finestra TEAM della griglia: una parola. */
export function teamTile() {
    const state = teamState();
    if (state === 'unknown')
        return { value: 'unknown', color: '#9da7b3' };
    if (state === 'none')
        return { value: 'no team', color: '#9da7b3' };
    if (state === 'failed')
        return { value: 'push failed', color: BAD };
    if (state === 'not shared')
        return { value: 'not shared', color: '#9da7b3' };
    return { value: 'shared', color: OK };
}
/** Il testo accanto al titolo: il gruppo e come sta questa sessione. */
export function teamHeadInfo() {
    const state = teamState();
    if (state === 'unknown' || state === 'none')
        return [{ text: state === 'none' ? 'no team' : 'unknown', dim: true }];
    return [
        { text: team.status?.team ?? '?', color: TEAM_COLOR, bold: true },
        state === 'failed' ? { text: ' · push failed', color: BAD } : { text: ` · ${state}`, dim: true },
    ];
}
export function teamLines(width, act) {
    const s = team.status;
    const state = teamState();
    const text = (t, color, bold = false) => el => (h(el.Text, { color: color, bold: bold }, fit(t, width)));
    const dim = (t) => el => h(el.Text, { dimColor: true }, fit(t, width));
    if (state === 'unknown')
        return [dim(teamSummary())];
    if (state === 'none' || !s)
        return [
            text('Not in a team: no session is shared.'),
            dim('/glassbox team join enters a team with its key; /glassbox team'),
            dim('invite <owner/repo> <team> prepares a private repository.'),
        ];
    const actions = [
        { key: 'team-sync', label: 'push now', words: ['sync'] },
        act.isSkipped ? { key: 'team-share', label: 'share this session', words: ['share'] } : { key: 'team-skip', label: "don't share this", words: ['skip'] },
        act.isExcluded ? { key: 'team-include', label: 'include project', words: ['include'] } : { key: 'team-exclude', label: 'exclude project', words: ['exclude'] },
    ];
    return [
        el => (h(el.Box, { flexDirection: "row", height: 1, overflow: "hidden" },
            h(el.Text, { color: TEAM_COLOR, bold: true }, s.team ?? '?'),
            h(el.Text, { dimColor: true }, fit(` · ${s.repo ?? ''} · as ${s.handle ?? '?'}`, Math.max(0, width - (s.team ?? '?').length))))),
        state === 'shared'
            ? text('This session is pushed when it ends.', OK)
            : state === 'failed'
                ? text(`The last push failed: ${s.lastError?.message ?? ''}`, BAD)
                : text(`This session is not shared: ${team.why || 'excluded by hand'}.`),
        dim(s.lastPush ? `Last push ${when(s.lastPush.at)} · ${s.lastPush.folder}` : 'Nothing pushed yet.'),
        ...(s.exclude?.length ? [dim(`Excluded: ${s.exclude.join(', ')}`)] : []),
        dim(`Joined ${when(s.joinedAt)}. /glassbox team leave leaves it.`),
        el => h(el.Text, null, " "),
        el => (h(el.Box, { flexDirection: "row", height: 1, overflow: "hidden" }, actions.flatMap((a, i) => [
            ...(i > 0 ? [h(el.Text, { dimColor: true }, ' · ')] : []),
            h(el.Button, { key: a.key, plain: true, label: a.label, onPress: () => act.run(a.words) },
                h(el.Text, { color: "#5eead4" }, a.label)),
        ]))),
    ];
}
