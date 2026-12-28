import { h, Fragment } from '../../src/jsx.ts'
import { analysis, openAnalysis, runAnalysis } from './analysis';
import { closeContext, doc, openContext, partAt, sentMessages, writeDoc } from './context';
import { FLASH_MS, readText, refreshDirs, reveal, toggleDir, touch, tree, visibleRows } from './files';
import { openFile } from './open';
import { closePreview, openPreview, preview, refreshPreview } from './preview';
import { checkRemoteTags, refreshRepo, remoteTags, repo } from './repo';
import { hooks, loadHooks, toggleHook } from './settings-hooks';
import { shellWrites, snapshot } from './shell-writes';
import { configureRecord, recordInfo, setRecordVersion } from './record';
import { EVERY_MS as SESSIONS_EVERY_MS, SOON_MS, cacheOf, focusSession, isWaiting, label, merged, minutes, refreshSessions, resetOwn, selfSession, sessions, tick } from './sessions';
import { contestedPaths, refreshGuard } from './guard';
import { host } from './host';
import { keepWarm } from './keepwarm';
import { C, PALETTES, PALETTE_IDS, paletteNow, usePalette } from './palette';
import { startShare, team, teamBadge, teamCommand, teamInfo, teamSummary } from './share';
import { statsOf, statsText } from './stats';
import { record, touchedList } from './touched';
import { againText, askDoubts, cacheNote, compactText, keeps, planOf, smart, summarize } from './smart';
import { approachText, freshText, verdictOf } from './verdict';
import { lastDone, registerTurns, seenNow, startTurns, toolDone, turns } from './turns-state';
import { fit, len, redraw, safeTree } from './ui';
import { join } from './vendor/filetree';
import { fileLines, filesInfo, touchedInfo, touchedLines } from './view-files';
import { contestedCount, guardInfo, guardLines } from './view-guard';
import { branchLines, branchView } from './view-branches';
import { graph, graphInfo, graphLines } from './view-graph';
import { fixedHooks, hookLines, hookView, hooksInfo } from './view-hooks';
import { contextLayout, contextLines } from './view-context';
import { previewLayout, previewLines } from './view-preview';
import { sessionLines, sessionsInfo, sessionsPinned } from './view-sessions';
import { tagLines, tagView, tagsInfo } from './view-tags';
import { menuLines } from './view-menu';
import { titleLines } from './view-title';
import { alertLines, gridLines, gridRows, hintLine } from './view-grid';
import { teamHeadInfo, teamLines, teamTile } from './view-team';
import { contextBar, turnLines, turnsInfo } from './view-turns';
import { startVox, stopVox, vox, voxActions } from './vox';
import { synthInfo, synthLines, synthPinned, synthTools } from './view-synth';
import { voxInfo, voxLines, voxPinned, voxTools } from './view-vox';
import { afterLines, itemLines, smartLines } from './view-smart';
import { verdictLines } from './view-verdict';
import { voxEditLines } from './view-vox-edit';
const PANE = 'glassbox';
const TITLE = 'Glassbox';
const COMMAND = 'glassbox';
// La larghezza chiesta per il pannello agganciato a destra; trascinarlo vince.
const COLUMNS = 64;
// Ogni quanto si rilegge il repo, per i cambi fatti fuori da questa sessione.
const EVERY_MS = 10_000;
// La sezione degli hook è alta quanto le sue righe, fino a questo massimo.
const HOOK_ROWS = 18;
// Il rientro delle righe sotto il titolo, a destra della barretta.
const INDENT = '  ';
// Le righe che un tic della rotella scorre nell'anteprima di un file, e le
// colonne con il puntatore sopra lo slider.
const PREVIEW_WHEEL = 3;
const SLIDER_WHEEL = 4;
// Sotto queste righe il titolo lascia il posto alle sezioni.
const TITLE_MIN_ROWS = 20;
// Ogni sezione ha il suo colore, dalla palette (C[id]): la barretta, il titolo,
// la riga sotto, lo scorrimento, la finestra della griglia. `about` è quello che
// il menù delle sezioni dice di ognuna.
const ALL_SECTIONS = [
    { id: 'hooks', title: 'HOOKS', about: "the session's hooks, to switch off" },
    { id: 'graph', title: 'GIT', about: 'branches, commits and tags' },
    { id: 'files', title: 'FILES', about: 'changed files, the tree, the guard' },
    { id: 'turns', title: 'CONTEXT', about: 'when to compact, what takes space, every request' },
    { id: 'sessions', title: 'SESSIONS', about: 'open sessions and their cache' },
    { id: 'team', title: 'TEAM', about: 'what is shared with the team (grid)' },
    { id: 'vox', title: 'VOX', about: 'a text to read and to hear' },
    { id: 'synth', title: 'SYNTH', about: 'the same text in a few lines' },
];
// VOX e SYNTH prendono solo le righe del loro testo, fino alla loro parte; il
// resto va alle altre sezioni.
const COMPACT = new Set(['vox', 'synth']);
// Anche CONTEXT quando mostra il verdetto, che è corto.
const isCompactSection = (id) => COMPACT.has(id) || (id === 'turns' && !turns.showDetails);
// Le sezioni che l'agente in cui gira Glassbox ha davvero (vedi host.ts).
let SECTIONS = ALL_SECTIONS;
// Quelle che la persona ha tolto dal pannello con il menù (≡ sections sotto il
// titolo, o /glassbox sections): la scelta sta nello store del plugin.
const SHOWN_KEY = 'sections';
const off = new Set();
let isMenuOpen = false;
const shownSections = () => SECTIONS.filter(s => !off.has(s.id)).map(s => ({ ...s, color: C[s.id] }));
// Quali sezioni sono aperte, e da che riga parte ciascuna. VOX e SYNTH si
// aprono dal titolo, o da sole al primo dei loro comandi.
const isOpen = { hooks: true, graph: true, files: true, turns: true, sessions: true, team: false, vox: false, synth: false };
const offset = { hooks: 0, graph: 0, files: 0, turns: 0, sessions: 0, team: 0, vox: 0, synth: 0 };
// Le due viste: le finestre in griglia (la prima) o le sezioni una sotto
// l'altra, come prima. La scelta resta salvata. Nella griglia le finestre
// aperte stanno sotto, una sotto l'altra nell'ordine in cui le hai aperte.
const VIEW_KEY = 'view';
// La palette dei colori (palette.ts), salvata come la vista.
const PALETTE_KEY = 'palette';
let view = 'grid';
let gridOpen = [];
// L'ordine delle finestre nella griglia: prima quello che si guarda di più.
const GRID = ['turns', 'sessions', 'files', 'graph', 'hooks', 'team', 'vox', 'synth'];
/** Apre una sezione nelle due viste: da aperta nella lista, e come finestra della griglia, sotto quelle già aperte. */
function openSection(id) {
    isOpen[id] = true;
    if (!gridOpen.includes(id))
        gridOpen.push(id);
}
// Il colore del contesto pieno, come lo dice turnsInfo, nella palette.
const levelColor = (level) => (level === 'green' ? C.ok : level === 'yellow' ? C.warn : level === 'red' ? C.bad : undefined);
/** Cosa dice la finestra di una sezione nella griglia: una cosa sola, e se chiede attenzione. */
function tileOf(s, now) {
    const base = { id: s.id, title: s.title, color: s.color };
    switch (s.id) {
        case 'turns': {
            const pct = turnsInfo().find(x => x.text.trim().endsWith('%'));
            return pct ? { ...base, value: pct.text.trim(), valueColor: levelColor(pct.color) ?? s.color } : { ...base, value: 'none yet', valueColor: C.dim };
        }
        case 'sessions': {
            const waiting = merged().filter(x => isWaiting(x) && x.id !== sessions.selfId).length;
            const mark = waiting > 0 ? { mark: { text: '◆', color: C.warn } } : {};
            const self = selfSession();
            if (!self)
                return { ...base, ...mark, value: sessions.at === 0 ? 'reading…' : 'no data', valueColor: C.dim };
            const c = cacheOf(self, now);
            if (c.kind === 'warm')
                return { ...base, ...mark, value: `${minutes(c.leftMs)}m left`, valueColor: c.leftMs <= SOON_MS ? C.warn : C.ok };
            if (c.kind === 'busy')
                return { ...base, ...mark, value: 'working', valueColor: s.color };
            if (c.kind === 'cold')
                return { ...base, ...mark, value: 'cold', valueColor: C.bad };
            return { ...base, ...mark, value: c.kind === 'compacted' ? 'compacted' : 'no data', valueColor: C.dim };
        }
        case 'files': {
            const n = touchedList().length;
            const shared = contestedCount();
            return {
                ...base,
                value: n > 0 ? `${n} changed` : 'no changes',
                ...(n > 0 ? {} : { valueColor: C.dim }),
                ...(shared > 0 ? { alert: true, mark: { text: `▲${shared}`, color: C.alertInk } } : {}),
            };
        }
        case 'graph': {
            const b = repo.branch;
            if (!repo.top)
                return { ...base, value: 'no repo', valueColor: C.dim };
            // Com'è messo il branch sul remoto: il nome si legge aprendo la finestra.
            if (!b)
                return { ...base, value: 'reading…', valueColor: C.dim };
            if (b.ahead > 0)
                return { ...base, value: `↑${b.ahead} to push`, valueColor: C.warn };
            if (b.behind > 0)
                return { ...base, value: `↓${b.behind} to pull`, valueColor: C.warn };
            if (!b.upstream)
                return { ...base, value: 'local', valueColor: C.dim };
            return { ...base, value: 'in sync', valueColor: C.ok };
        }
        case 'hooks': {
            const first = hooksInfo()[0]?.text ?? '';
            return { ...base, value: first || 'none', ...(first.endsWith(' on') ? {} : { valueColor: C.dim }) };
        }
        case 'team': {
            const t = teamTile();
            return { ...base, value: t.value, ...(t.color ? { valueColor: t.color } : {}) };
        }
        case 'vox': {
            const segs = voxInfo(now);
            if (segs[0]?.text.startsWith('● rec'))
                return { ...base, value: '● rec', valueColor: C.bad };
            if (vox.text.trim() === '')
                return { ...base, value: 'empty', valueColor: C.dim };
            if (segs.some(x => x.text === 'reading…'))
                return { ...base, value: '▶ reading', valueColor: s.color };
            return { ...base, value: '▶ listen', valueColor: s.color };
        }
        case 'synth': {
            const first = synthInfo()[0]?.text ?? '';
            const value = first === 'no text in VOX' ? 'no text' : first === 'not written' ? 'none yet' : (first.split(' · ')[0] ?? first);
            return { ...base, value, ...(/lines?$/.test(value) || value === 'writing…' ? { valueColor: s.color } : { valueColor: C.dim }) };
        }
    }
}
/**
 * Gli avvisi sopra la griglia, solo quando chiedono qualcosa: un file che anche
 * un'altra sessione sta cambiando, Claude che ripete lo stesso errore (finché
 * CONTEXT è chiusa: aperta, lo dice lei), una sessione che aspetta una risposta.
 */
function alertsNow($) {
    const shown = new Set(shownSections().map(s => s.id));
    const out = [];
    const paths = [...contestedPaths()];
    if (paths.length > 0 && shown.has('files')) {
        const name = paths[0].split('/').pop() || paths[0];
        out.push({
            key: 'guard',
            icon: '▲',
            text: `${name}${paths.length > 1 ? ` and ${paths.length - 1} more are` : ' is'} being edited by two sessions`,
            color: C.alertInk,
            ground: C.alertBg,
            press: () => {
                openSection('files');
                if (filesView !== 'guard')
                    offset.files = 0;
                filesView = 'guard';
                redraw($);
            },
        });
    }
    if (shown.has('turns') && !gridOpen.includes('turns')) {
        const v = verdictOf(turns.ledger, turns.calls, turns.breakdown, seenNow(), turns.compactedAt);
        if (v.stuck)
            out.push({
                key: 'circles',
                icon: '!',
                text: `Going in circles? ${v.stuck.what} failed ${v.stuck.times} times`,
                color: C.alertInk,
                ground: C.alertBg,
                press: () => {
                    openSection('turns');
                    turns.showDetails = false;
                    offset.turns = 0;
                    redraw($);
                },
            });
    }
    const waiting = merged().filter(x => isWaiting(x) && x.id !== sessions.selfId);
    if (waiting.length > 0 && shown.has('sessions'))
        out.push({
            key: 'waiting',
            icon: '◆',
            text: `${label(waiting[0])}${waiting.length > 1 ? ` and ${waiting.length - 1} more are` : ' is'} waiting for your answer`,
            color: C.warn,
            ground: C.waitBg,
            press: () => {
                openSection('sessions');
                redraw($);
            },
        });
    return out;
}
/** Usa un'altra palette, e se la ricorda per le sessioni dopo. */
function setPalette($, id) {
    const used = usePalette(id);
    redraw($);
    void $.store.set(PALETTE_KEY, used).catch(err => $.ui.log(`glassbox: palette not saved: ${err}`));
}
/** Passa all'altra vista, e se la ricorda per le sessioni dopo. */
function setView($, next) {
    view = next;
    redraw($);
    void $.store.set(VIEW_KEY, next).catch(err => $.ui.log(`glassbox: view not saved: ${err}`));
}
// Le righe del corpo che ogni sezione occupava all'ultimo disegno: la rotella
// scorre quella sotto il puntatore.
let spans = [];
let filesView = 'touched';
// La vista di GIT: i branch attivi appesi al principale, ogni commit, o i tag.
let graphView = 'active';
// Come era disposta l'anteprima di un file all'ultimo disegno: fin dove
// scorre, e in che riga è lo slider.
let previewAt;
// La versione del mod, dal suo plugin.json, per il titolo.
let version = '';
// Lo stesso per la finestra di un pezzo del contesto.
let contextAt;
const READS = new Set(['Read', 'Grep', 'Glob', 'NotebookRead', 'LS']);
const WRITES = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);
async function refreshAll($) {
    const hooksChanged = host.hidden.includes('hooks') ? false : await loadHooks($);
    const repoChanged = await refreshRepo($);
    const dirsChanged = await refreshDirs($);
    const previewChanged = await refreshPreview($);
    if (hooksChanged || repoChanged || dirsChanged || previewChanged)
        redraw($);
}
// Il file su cui lavora uno strumento, assoluto; undefined se non ne nomina uno.
async function pathOf($, e) {
    const input = e;
    const path = [input.file_path, input.notebook_path, input.path].find((p) => typeof p === 'string');
    if (path === undefined)
        return undefined;
    return path.startsWith('/') ? path : join(await $.session.cwd(), path);
}
// Fuori dal giro dello strumento, così il suo esito arriva subito al modello
// e un errore qui non lo tocca. `before` è il file prima di una scrittura,
// `shell` i file che un comando ha cambiato.
async function showActivity($, e, isOk, before, shell = []) {
    try {
        const tone = WRITES.has(e.tool) ? 'orange' : READS.has(e.tool) ? 'purple' : undefined;
        const path = await pathOf($, e);
        const lit = tone && path ? [[path, tone]] : [];
        const written = [];
        if (tone === 'orange' && path && isOk && before !== undefined) {
            const after = await readText($, path);
            if (after !== null && after !== before)
                record(path, before, after, Date.now());
            written.push(path);
        }
        for (const w of shell) {
            record(w.path, w.before, w.after, Date.now());
            written.push(w.path);
            lit.push([w.path, 'orange']);
        }
        // L'anteprima aperta su un file scritto si aggiorna subito, senza aspettare git.
        if (written.includes(preview.path) && (await refreshPreview($)))
            redraw($);
        // Una scrittura di questa sessione può aver toccato un file di un'altra.
        if (written.length > 0)
            void refreshGuardView($);
        let isLit = false;
        for (const [p, t] of lit)
            isLit = (await touch($, p, t)) || isLit;
        if (isLit) {
            redraw($);
            $.clock.after(FLASH_MS + 100, () => redraw($));
        }
        if (tone === 'orange' || e.tool === 'Bash')
            await refreshAll($);
        // Dopo un push si rilegge cosa c'è sul remoto, se i tag si sono già guardati.
        const command = e.command;
        if (e.tool === 'Bash' && typeof command === 'string' && /\bgit\b[^\n]*\bpush\b/.test(command) && remoteTags.at > 0)
            await recheckTags($);
    }
    catch (err) {
        $.ui.log(`glassbox: activity not shown: ${err}`);
    }
}
// Chiede al remoto i suoi tag e ridisegna: prima, mentre aspetta, e quando risponde.
async function recheckTags($) {
    const asking = checkRemoteTags($, Date.now());
    redraw($);
    if (await asking)
        redraw($);
}
/** Divide `room` righe tra `n` sezioni aperte; il resto va alle prime. */
const share = (room, n) => Array.from({ length: n }, (_, i) => Math.floor(room / n) + (i < room % n ? 1 : 0));
/**
 * Le righe di ogni sezione aperta nella lista, in `room` righe: quella degli hook prende
 * solo le sue, le altre si dividono il resto in parti uguali. VOX e SYNTH della
 * loro parte tengono solo le righe che hanno, e lasciano il resto alle altre.
 * `lines` ha le righe delle sezioni aperte, e solo di quelle.
 */
function rowsOf(open, lines, room) {
    const hookRows = lines.hooks ? Math.min(HOOK_ROWS, lines.hooks.length) : 0;
    const shared = open.filter(s => s.id !== 'hooks');
    const fair = share(Math.max(0, room - hookRows), shared.length);
    const compactRows = shared.map((s, i) => (isCompactSection(s.id) ? Math.min(lines[s.id]?.length ?? 0, fair[i] ?? 0) : undefined));
    const wide = shared.filter(s => !isCompactSection(s.id));
    const spare = share(compactRows.reduce((n, rows, i) => n + (rows === undefined ? 0 : (fair[i] ?? 0) - rows), 0), wide.length);
    const out = lines.hooks ? { hooks: hookRows } : {};
    shared.forEach((s, i) => (out[s.id] = compactRows[i] ?? (fair[i] ?? 0) + (spare[wide.indexOf(s)] ?? 0)));
    return out;
}
/**
 * Le righe delle finestre aperte nella griglia, in `room` righe: ognuna al più
 * quelle che ha (`need`), il resto in parti uguali a quelle che ne vogliono
 * ancora. Quando non bastano per tutte, l'ultima riga va alle prime.
 */
function fill(need, room) {
    const rows = need.map(() => 0);
    let left = Math.max(0, room);
    let hungry = need.flatMap((n, i) => (n > 0 ? [i] : []));
    while (left > 0 && hungry.length > 0) {
        const part = share(left, hungry.length);
        hungry.forEach((i, k) => {
            const take = Math.min(part[k] ?? 0, (need[i] ?? 0) - (rows[i] ?? 0));
            rows[i] = (rows[i] ?? 0) + take;
            left -= take;
        });
        hungry = hungry.filter(i => (rows[i] ?? 0) < (need[i] ?? 0));
    }
    return rows;
}
const clamp = (v, max) => Math.max(0, Math.min(max, v));
// Le sessioni si rileggono, poi gli avvisi, il pannello, la cache da tenere
// calda se gli agenti di questa sessione lavorano, e la guardia.
async function refreshSessionsView($, fresh = false) {
    await refreshSessions($, fresh);
    tick($);
    redraw($);
    if (await keepWarm($))
        redraw($);
    await refreshGuardView($);
}
// La guardia guarda i file scritti da questa sessione e dalle altre; un file
// conteso da poco arriva anche come avviso, una volta sola.
async function refreshGuardView($) {
    try {
        const { text, isChanged } = await refreshGuard($);
        if (text)
            $.ui.toast(text);
        if (isChanged)
            redraw($);
    }
    catch (err) {
        $.ui.log(`glassbox: guard not refreshed: ${err}`);
    }
}
// Quello che un pulsante ha scritto nel prompt: un altro clic lo può sostituire.
let filled = '';
/** Scrive `text` nel prompt, che parte quando la persona preme Invio; quello che ha già scritto lei resta. */
async function fillPrompt($, text) {
    try {
        const draft = (await $.prompt.read()).text.trim();
        if (draft !== '' && draft !== filled) {
            $.ui.toast('The prompt already has text: send it or clear it, then click again.');
            return;
        }
        const r = await $.prompt.fill({ text, mode: 'replace' });
        if (r.isFilled)
            filled = text.trim();
        else
            $.ui.toast(`The prompt did not take it. Type: ${text}`);
    }
    catch {
        $.ui.toast(`Not written in the prompt. Type: ${text}`);
    }
}
// herdr si sposta sul pane della sessione; qui resta solo un errore, se c'è.
const jumpTo = ($, s) => void focusSession($, s).then(err => {
    if (err)
        $.ui.toast(`${label(s)}: not opened in herdr: ${err}`);
});
export const register = (on, options) => {
    SECTIONS = ALL_SECTIONS.filter(s => !host.hidden.includes(s.id));
    configureRecord(options);
    registerTurns(on);
    on('session.start', async ($, e, next) => {
        const started = await next(e);
        await startTurns($);
        version =
            host.version ??
                (await $.fs
                    .read(`${$.plugin.root}/.claude-plugin/plugin.json`)
                    .then(text => String(JSON.parse(text).version ?? ''))
                    .catch(() => ''));
        setRecordVersion(version);
        // Le sezioni tolte dal pannello nelle sessioni di prima.
        const saved = await $.store.get(SHOWN_KEY).catch(() => undefined);
        off.clear();
        for (const id of Array.isArray(saved?.off) ? saved.off : [])
            if (typeof id === 'string')
                off.add(id);
        isMenuOpen = false;
        const savedView = await $.store.get(VIEW_KEY).catch(() => undefined);
        view = savedView === 'list' ? 'list' : 'grid';
        usePalette(await $.store.get(PALETTE_KEY).catch(() => undefined));
        gridOpen = [];
        // VOX e SYNTH: i prompt salvati e dov'è la voce.
        await startVox($, section => openSection(section)).catch(err => $.ui.log(`glassbox: vox not started: ${err}`));
        await $.command
            .register({
            name: COMMAND,
            description: 'Opens Glassbox on the right: hooks, git, files, what goes into the context and the open sessions (close, sections, grid, list, palette, team)',
            argumentHint: '[close|sections|grid|list|palette|team]',
        })
            .catch(err => $.ui.log(`glassbox: /${COMMAND} not registered: ${err}`));
        // La sessione parte subito; il pannello si riempie quando git ha risposto.
        // Trasparente: sotto la barra resta il fondo del terminale.
        void $.ui.open({ id: PANE, title: TITLE, columns: COLUMNS, backgroundColor: 'transparent' }).catch(() => undefined);
        void refreshAll($);
        $.clock.every(EVERY_MS, () => void refreshAll($));
        // Le sessioni ogni minuto, anche a pannello chiuso: gli avvisi sulle cache
        // in scadenza non devono aspettare che lo si apra.
        // Dopo un /clear questa è un'altra sessione: le sue richieste ripartono da zero.
        resetOwn();
        // La riga sotto il prompt che una versione precedente teneva: il countdown
        // della cache ora sta nella status line dell'utente, fuori da Glassbox.
        $.ui.status(undefined);
        void refreshSessionsView($);
        $.clock.every(SESSIONS_EVERY_MS, () => void refreshSessionsView($));
        // Il gruppo con cui si condividono le sessioni, e quelle rimaste da spingere.
        void startShare($);
        return started;
    });
    on('command.run', { command: COMMAND }, async ($, e) => {
        const arg = e.args.trim().toLowerCase();
        // Il gruppo con cui si condividono le sessioni: non apre il pannello. Le parole
        // dopo `team` restano come sono scritte: una repo e un gruppo hanno le maiuscole.
        const words = e.args.trim().split(/\s+/);
        if (words[0]?.toLowerCase() === 'team')
            return { text: await teamCommand($, words.slice(1)) };
        if (arg === 'close') {
            await stopVox($).catch(() => undefined);
            await $.ui.close({ id: PANE }).catch(() => undefined);
            return { text: `Glassbox closed: /${COMMAND} reopens it.` };
        }
        await refreshAll($);
        await $.ui.open({ id: PANE, title: TITLE, columns: COLUMNS, backgroundColor: 'transparent' });
        if (arg === 'sections') {
            isMenuOpen = true;
            redraw($);
            return { text: 'Glassbox: choose the sections the pane shows.' };
        }
        if (arg === 'palette' || arg.startsWith('palette ')) {
            const id = arg.slice('palette'.length).trim();
            if (!id)
                return { text: `Glassbox palettes: ${PALETTE_IDS.map(p => (p === paletteNow() ? `${p} (in use)` : p)).join(', ')}. /glassbox palette <name> picks one; ≡ sections shows them.` };
            if (!PALETTE_IDS.includes(id))
                return { text: `Glassbox has no palette ${id}: ${PALETTE_IDS.join(', ')}.` };
            setPalette($, id);
            return { text: `Glassbox: palette ${id}, ${PALETTES[id].label}.` };
        }
        if (arg === 'grid' || arg === 'list') {
            setView($, arg);
            return { text: arg === 'grid' ? 'Glassbox: the sections as windows in a grid.' : 'Glassbox: the sections one below the other.' };
        }
        const hint = e.presentation.isFullscreen ? '' : ' It is above the prompt for now: /tui fullscreen docks it on the right.';
        const recorded = recordInfo();
        const where = recorded ? ` This session is recorded in ${recorded.dir}.` : '';
        return { text: `Glassbox opened.${hint}${where}` };
    });
    // I file che Claude legge (viola) o scrive (arancio) si accendono; di quelli
    // che scrive si contano le righe, leggendoli prima e dopo. Un comando non
    // dice cosa scrive: si guarda git prima e dopo, e il dopo si legge qui
    // dentro, prima che parta lo strumento seguente. Dopo una scrittura o un
    // comando si rilegge il repo. La risposta va anche ai turni.
    on('tool.call', async ($, e, next) => {
        const path = WRITES.has(e.tool) ? await pathOf($, e).catch(() => undefined) : undefined;
        const before = path ? await readText($, path) : undefined;
        const shot = e.tool === 'Bash' ? await snapshot($).catch(() => undefined) : undefined;
        const ran = await next(e);
        const shell = shot ? await shellWrites($, shot).catch(() => []) : [];
        toolDone(e, ran);
        void showActivity($, e, ran.deny === undefined && ran.isError !== true, before, shell);
        return ran;
    }).catch(($, e, next) => next(e));
    on('ui.scroll', { component: 'Pane', requestId: PANE }, async ($, e) => {
        // Nell'editor di VOX e SYNTH scorre il campo, non il pannello; il menù non scorre.
        if (vox.edit || isMenuOpen)
            return {};
        if (doc.isOpen) {
            if (contextAt && e.pointer?.row === contextAt.sliderRow)
                doc.left = clamp(doc.left + e.by * SLIDER_WHEEL, contextAt.maxLeft);
            else
                doc.offset = clamp(doc.offset + e.by * (e.pointer ? PREVIEW_WHEEL : 1), contextAt?.maxTop ?? 0);
            redraw($);
            return {};
        }
        if (preview.path) {
            if (previewAt && e.pointer?.row === previewAt.sliderRow)
                preview.left = clamp(preview.left + e.by * SLIDER_WHEEL, previewAt.maxLeft);
            else
                preview.offset = clamp(preview.offset + e.by * (e.pointer ? PREVIEW_WHEEL : 1), previewAt?.maxTop ?? 0);
            redraw($);
            return {};
        }
        const row = e.pointer?.row;
        const span = (row === undefined ? undefined : spans.find(s => row >= s.from && row < s.to)) ??
            spans.find(s => s.id === 'files') ??
            spans[0];
        if (!span)
            return {};
        offset[span.id] = clamp(offset[span.id] + e.by, span.max);
        if (span.id === 'turns' && turns.showDetails)
            turns.follow = offset.turns >= span.max;
        redraw($);
        return {};
    });
    // Ogni albero che il pannello restituisce passa da safeTree: un testo da fuori
    // con un carattere di controllo non lo svuota.
    on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
        if (e.surface !== 'terminal' && e.surface !== 'desktop')
            return next(e);
        const el = $.ui.resolve(e);
        const { Box, Button, Text } = el;
        const width = Math.max(24, e.props.bodyColumns);
        // Il rientro a sinistra, una colonna a destra per lo scorrimento.
        const inner = width - len(INDENT) - 1;
        const sections = shownSections();
        const bodyRows = Math.max(sections.length, e.props.scroll.bodyRows);
        const now = Date.now();
        const voxAct = voxActions($);
        // Un testo o un prompt di VOX e SYNTH in modifica prende il posto di tutte le sezioni.
        if (vox.edit) {
            const color = (vox.edit.what === 'text' ? vox.edit.target : vox.edit.kind) === 'sintesi' ? C.synth : C.vox;
            return safeTree(h(Box, { flexDirection: "column" }, voxEditLines(el, width, bodyRows, vox.edit, color, voxAct)));
        }
        // Il menù delle sezioni prende il posto del pannello.
        if (isMenuOpen) {
            const items = SECTIONS.map(s => ({ ...s, color: C[s.id], isOn: !off.has(s.id) }));
            const toggle = (id) => {
                if (off.has(id))
                    off.delete(id);
                else
                    off.add(id);
                redraw($);
                void $.store.set(SHOWN_KEY, { off: [...off] }).catch(err => $.ui.log(`glassbox: sections not saved: ${err}`));
            };
            const back = () => {
                isMenuOpen = false;
                redraw($);
            };
            return safeTree(h(Box, { flexDirection: "column" }, menuLines(el, width, items, toggle, back, { current: view, set: v => setView($, v), color: C.accent }, {
                current: paletteNow(),
                set: id => setPalette($, id),
                list: PALETTE_IDS.map(id => ({ id, label: PALETTES[id].label, swatch: GRID.map(s => PALETTES[id].colors[s]) })),
            })));
        }
        const fileRows = visibleRows();
        const pressFile = (r) => {
            if (r.node.kind === 'dir')
                void toggleDir($, r.node.id).then(() => redraw($));
            else {
                tree.selected = tree.selected === r.node.id ? '' : r.node.id;
                redraw($);
            }
        };
        const showView = (view) => {
            if (filesView !== view)
                offset.files = 0;
            filesView = view;
            redraw($);
        };
        const showGraph = (view) => {
            if (graphView !== view)
                offset.graph = 0;
            graphView = view;
            // I tag sul remoto si leggono la prima volta che si guardano, per repo.
            if (view === 'tags' && remoteTags.top !== repo.top)
                void recheckTags($);
            redraw($);
        };
        const selectCommit = (hash) => {
            graph.selected = graph.selected === hash ? '' : hash;
            redraw($);
        };
        // L'analisi del contesto dell'ultima richiesta: una nuova, o quella già
        // fatta se l'ultima richiesta è ancora quella.
        const startAnalysis = () => {
            const last = lastDone();
            const measures = statsText(statsOf(turns.ledger, turns.calls, turns.breakdown, seenNow()));
            void runAnalysis($, last?.n ?? 0, last?.model ?? '', measures, isShown => {
                if (!isShown && analysis.state !== 'running')
                    $.ui.toast(analysis.state === 'done' ? 'The context analysis is ready: details, then analyze, in CONTEXT opens it.' : `Context analysis: ${analysis.error}`);
                redraw($);
            });
        };
        const analyze = () => {
            const last = lastDone();
            if (analysis.state === 'running' || (analysis.state === 'done' && analysis.n === (last?.n ?? 0))) {
                openAnalysis();
                redraw($);
            }
            else
                startAnalysis();
        };
        // Un pezzo del contesto prende il posto di tutte le sezioni.
        if (doc.isOpen) {
            const layout = contextLayout(width, bodyRows);
            contextAt = layout;
            doc.offset = clamp(doc.offset, layout.maxTop);
            doc.left = clamp(doc.left, layout.maxLeft);
            return safeTree(h(Box, { flexDirection: "column" }, contextLines(el, width, layout, C.turns, {
                back: () => {
                    closeContext();
                    redraw($);
                },
                ...(doc.part === 'analysis' && analysis.state !== 'running' ? { rerun: startAnalysis } : {}),
                open: () => void (doc.part === 'analysis' && analysis.path ? Promise.resolve(analysis.path) : writeDoc($))
                    .then(path => openFile($, path))
                    .catch(err => $.ui.toast(`Could not open ${doc.title}: ${err instanceof Error ? err.message : err}`)),
                slide: left => {
                    doc.left = clamp(left, layout.maxLeft);
                    redraw($);
                },
                toggleWrap: () => {
                    doc.wrap = !doc.wrap;
                    doc.offset = 0;
                    redraw($);
                },
            })));
        }
        // L'anteprima di un file prende il posto di tutte le sezioni.
        if (preview.path) {
            const layout = previewLayout(width, bodyRows);
            previewAt = layout;
            preview.offset = clamp(preview.offset, layout.maxTop);
            preview.left = clamp(preview.left, layout.maxLeft);
            const slide = (left) => {
                preview.left = clamp(left, layout.maxLeft);
                redraw($);
            };
            const back = () => {
                closePreview();
                redraw($);
            };
            const showInTree = () => {
                const path = preview.path;
                closePreview();
                openSection('files');
                showView('tree');
                void reveal($, path).then(() => redraw($));
            };
            const toggleWrap = () => {
                preview.wrap = !preview.wrap;
                redraw($);
            };
            return safeTree(h(Box, { flexDirection: "column" }, previewLines(el, width, layout, C.files, { back, showInTree, slide, toggleWrap })));
        }
        const content = {
            hooks: () => hookLines(inner, hook => void toggleHook($, hook)
                .then(text => $.ui.toast(text))
                .catch(err => $.ui.toast(`${hook.label}: not switched: ${err instanceof Error ? err.message : err}`))
                .then(() => loadHooks($))
                .then(() => redraw($)), hook => {
                hooks.selected = hooks.selected === hook.id ? '' : hook.id;
                redraw($);
            }),
            graph: () => graphView === 'active'
                ? branchLines(inner, now, ref => {
                    branchView.selected = branchView.selected === ref ? '' : ref;
                    redraw($);
                }, () => {
                    branchView.showMerged = !branchView.showMerged;
                    redraw($);
                })
                : graphView === 'tags'
                    ? tagLines(inner, now, ref => {
                        tagView.selected = tagView.selected === ref ? '' : ref;
                        redraw($);
                    })
                    : graphLines(inner, now, selectCommit),
            files: () => filesView === 'tree'
                ? fileLines(inner, now, fileRows, pressFile)
                : filesView === 'guard'
                    ? guardLines(inner, now, path => void openPreview($, path).then(() => redraw($)), s => jumpTo($, s))
                    : touchedLines(inner, now, t => void openPreview($, t.path).then(() => redraw($)), t => void openFile($, t.path).catch(err => {
                        $.ui.toast(`Could not open ${t.path.split('/').pop()}: ${err instanceof Error ? err.message : err}`);
                    }), contestedPaths()),
            turns: () => {
                const show = (t, part, at) => void openContext($, turns.ledger, t, part, at)
                    .then(() => redraw($))
                    .catch(err => $.ui.toast(`#${t.n} ${part}: not shown: ${err instanceof Error ? err.message : err}`));
                if (!turns.showDetails) {
                    const v = verdictOf(turns.ledger, turns.calls, turns.breakdown, seenNow(), turns.compactedAt);
                    const t = turns.ledger.turns.find(x => x.n === v.n);
                    const messages = t ? sentMessages(t.n) : undefined;
                    const plan = t?.input !== undefined && messages ? planOf(t.n, messages, t.input, turns.ledger.baseline ?? turns.ledger.system) : undefined;
                    const go = (page, item = '') => {
                        Object.assign(smart, { page, item });
                        offset.turns = 0;
                        redraw($);
                    };
                    const again = () => redraw($);
                    const act = {
                        back: () => go('home'),
                        smart: () => go('smart'),
                        pick: e => {
                            smart.picks.set(e.id, !keeps(e));
                            redraw($);
                        },
                        item: e => {
                            go('item', e.id);
                            if (messages)
                                void summarize($, e, messages, again);
                        },
                        ask: () => void (plan && messages && askDoubts($, plan, messages, again)),
                        write: () => {
                            if (!plan)
                                return;
                            smart.written = plan.entries.filter(keeps);
                            void fillPrompt($, compactText(plan, turns.ledger.turns.at(-1)?.prompt, touchedList().map(x => x.path.split('/').pop() ?? x.path)));
                        },
                        reset: () => {
                            smart.picks.clear();
                            smart.asked.clear();
                            smart.note = '';
                            redraw($);
                        },
                        open: x => void (t && messages && show(t, partAt(messages, x.message), x)),
                        again: () => void fillPrompt($, againText(smart.after?.checks.filter(c => !c.isFound) ?? [])),
                        close: () => {
                            smart.after = undefined;
                            redraw($);
                        },
                    };
                    const self = selfSession();
                    const cache = cacheNote(self && cacheOf(self, now), SOON_MS);
                    const entry = plan?.entries.find(e => e.id === smart.item);
                    if (plan && smart.page === 'smart')
                        return smartLines(inner, plan, act, cache);
                    if (plan && messages && smart.page === 'item' && entry)
                        return itemLines(inner, plan, entry, messages, act);
                    const home = verdictLines(inner, v, {
                        smart: act.smart,
                        fresh: () => void fillPrompt($, freshText(host.clear)),
                        approach: () => void (v.stuck && fillPrompt($, approachText(v.stuck))),
                        rewind: () => void fillPrompt($, host.rewind),
                        item: act.item,
                    }, contextBar(inner, show), view === 'list', plan, cache);
                    return [...afterLines(inner, act), ...home];
                }
                return turnLines(inner, {
                    toggle: n => {
                        if (turns.expanded.has(n))
                            turns.expanded.delete(n);
                        else
                            turns.expanded.add(n);
                        redraw($);
                    },
                    show,
                    pick: tab => {
                        turns.statsTab = tab;
                        redraw($);
                    },
                });
            },
            sessions: () => sessionLines(inner, now, id => {
                sessions.selected = sessions.selected === id ? '' : id;
                redraw($);
            }, s => jumpTo($, s)),
            team: () => teamLines(inner, {
                run: words => void teamCommand($, words)
                    .then(text => $.ui.toast(text.split('\n')[0] ?? text))
                    .catch(err => $.ui.toast(`Team: ${err instanceof Error ? err.message : err}`)),
                isSkipped: team.skipped !== '' && team.skipped === team.current,
                isExcluded: team.why === 'its project is excluded',
            }),
            vox: () => voxLines(inner, voxAct),
            synth: () => synthLines(inner, voxAct),
        };
        const info = {
            hooks: hooksInfo,
            graph: () => (graphView === 'tags' ? tagsInfo() : graphInfo()),
            files: () => (filesView === 'tree' ? filesInfo() : filesView === 'guard' ? guardInfo() : touchedInfo()),
            // Il verdetto dice già quanto è pieno: i numeri tornano con le richieste.
            turns: () => (turns.showDetails ? turnsInfo() : []),
            // Il gruppo sta sotto il titolo; quando il titolo non c'è, qui.
            sessions: () => [...sessionsInfo(now), ...(bodyRows >= TITLE_MIN_ROWS ? [] : teamInfo())],
            team: teamHeadInfo,
            vox: () => voxInfo(now),
            synth: synthInfo,
        };
        const sharedFiles = contestedCount();
        // Gli strumenti di CONTEXT che servono solo alle richieste una per una.
        const detailTools = [
            { key: 'turns-analyze', label: 'analyze', active: analysis.state === 'running', press: analyze },
            {
                key: 'turns-stats',
                label: 'stats',
                active: turns.showStats,
                press: () => {
                    turns.showStats = !turns.showStats;
                    // Aperta, la tendina sta in cima: la sezione smette di seguire l'ultimo turno.
                    turns.follow = !turns.showStats;
                    offset.turns = 0;
                    redraw($);
                },
            },
            {
                key: 'turns-follow',
                label: '⤓',
                dim: !turns.follow,
                press: () => {
                    turns.follow = !turns.follow;
                    redraw($);
                },
            },
            {
                key: 'turns-collapse',
                label: '⊟',
                dim: true,
                press: () => {
                    turns.expanded.clear();
                    redraw($);
                },
            },
        ];
        const tools = {
            hooks: fixedHooks().length > 0
                ? [
                    {
                        key: 'hooks-always',
                        label: 'always',
                        active: hookView.showAlways,
                        press: () => {
                            hookView.showAlways = !hookView.showAlways;
                            offset.hooks = 0;
                            redraw($);
                        },
                    },
                ]
                : [],
            graph: [
                { key: 'graph-view-active', label: 'active', active: graphView === 'active', press: () => showGraph('active') },
                { key: 'graph-view-full', label: 'full', active: graphView === 'full', press: () => showGraph('full') },
                { key: 'graph-view-tags', label: 'tags', active: graphView === 'tags', press: () => showGraph('tags') },
                { key: 'graph-refresh', label: '↻', dim: true, press: () => void refreshAll($).then(() => (graphView === 'tags' ? recheckTags($) : undefined)) },
            ],
            files: [
                { key: 'files-view-touched', label: 'changed', active: filesView === 'touched', press: () => showView('touched') },
                { key: 'files-view-tree', label: 'tree', active: filesView === 'tree', press: () => showView('tree') },
                // La guardia: rossa quando un file di questa sessione lo sta cambiando anche un'altra.
                {
                    key: 'files-view-guard',
                    label: sharedFiles > 0 ? `guard ${sharedFiles}` : 'guard',
                    active: filesView === 'guard',
                    ...(sharedFiles > 0 ? { color: C.guard } : {}),
                    press: () => showView('guard'),
                },
                ...(filesView === 'tree'
                    ? [
                        {
                            key: 'files-collapse',
                            label: '⊟',
                            dim: true,
                            press: () => {
                                tree.expanded.clear();
                                offset.files = 0;
                                redraw($);
                            },
                        },
                    ]
                    : []),
                { key: 'files-refresh', label: '↻', dim: true, press: () => void (filesView === 'guard' ? refreshSessionsView($, true) : refreshAll($)) },
            ],
            turns: [
                ...(turns.showDetails ? detailTools : []),
                {
                    key: 'turns-details',
                    label: 'details',
                    active: turns.showDetails,
                    press: () => {
                        turns.showDetails = !turns.showDetails;
                        offset.turns = 0;
                        redraw($);
                    },
                },
            ],
            sessions: [{ key: 'sessions-refresh', label: '↻', dim: true, press: () => void refreshSessionsView($, true) }],
            team: [{ key: 'team-refresh', label: '↻', dim: true, press: () => void teamCommand($, ['status']).then(() => redraw($), err => $.ui.log(`glassbox: team status: ${err}`)) }],
            vox: voxTools(voxAct),
            synth: synthTools(voxAct),
        };
        // Il titolo: la barretta colorata, il nome, le informazioni, gli strumenti a
        // destra. Da aperta la sezione ha sotto una riga sottile del suo colore. I
        // pulsanti tengono solo la loro parola: il motore inverte tutto quello che
        // hanno dentro, e uno spazio o la barretta lo sposterebbero di lato.
        const header = (id, title, color, open = isOpen[id], onTitle = () => {
            isOpen[id] = !isOpen[id];
            redraw($);
        }) => {
            const label = `▌ ${title}`;
            const toolsW = tools[id].reduce((w, t) => w + 1 + len(t.label), 0);
            const room = Math.max(0, width - len(label) - 2 - toolsW - 1);
            const segs = [];
            let used = 0;
            for (const s of info[id]()) {
                if (used >= room)
                    break;
                const text = fit(s.text, room - used);
                segs.push({ ...s, text });
                used += len(text);
            }
            const pad = ' '.repeat(Math.max(1, width - len(label) - 2 - used - toolsW));
            const titleRow = (h(Box, { key: `h:${id}`, flexDirection: "row", height: 1, overflow: "hidden" },
                h(Text, { color: color, dimColor: !open },
                    "\u258C",
                    ' '),
                h(Button, { key: `section:${id}`, plain: true, label: title, onPress: onTitle },
                    h(Text, { color: color, dimColor: !open, bold: true }, title)),
                h(Text, null, '  '),
                segs.map(s => (h(Text, { color: s.color, dimColor: s.dim, bold: s.bold }, s.text))),
                h(Text, null, pad),
                tools[id].flatMap(t => [
                    h(Text, null, " "),
                    t.active === undefined ? (h(Button, { key: t.key, plain: true, dimColor: t.dim, label: t.label, onPress: t.press })) : (h(Button, { key: t.key, plain: true, label: t.label, onPress: t.press },
                        h(Text, { color: t.color ?? (t.active ? color : undefined), dimColor: !t.active && !t.color, bold: t.active || t.color !== undefined, underline: t.active }, t.label))),
                ])));
            if (!open)
                return [titleRow];
            return [
                titleRow,
                h(Box, { key: `r:${id}`, height: 1, overflow: "hidden" },
                    h(Text, { color: color, dimColor: true }, '▔'.repeat(width))),
            ];
        };
        // In cima il titolo, quando il pannello è alto abbastanza: il logo, il
        // gruppo, grid · list e il menù delle sezioni.
        const isTall = bodyRows >= TITLE_MIN_ROWS;
        const title = isTall
            ? titleLines(el, width, version, () => {
                isMenuOpen = true;
                redraw($);
            }, { segs: teamBadge(), label: 'Team', onPress: () => $.ui.toast(teamSummary()) }, { current: view, set: v => setView($, v), color: C.accent })
            : [];
        const nextSpans = [];
        // Le righe di una sezione aperta, `rows` alte a partire dalla riga `at` del
        // pannello: scorrono con la rotella, con la barretta a destra quando non ci
        // stanno; le prime possono restare ferme (questa sessione in SESSIONS).
        const sectionBody = (s, own, rows, at) => {
            const body = [];
            const max = Math.max(0, own.length - rows);
            if (s.id === 'turns' && turns.showDetails && turns.follow)
                offset.turns = max;
            if (s.id === 'files' && filesView === 'tree' && tree.reveal) {
                const found = fileRows.findIndex(r => r.node.id === tree.reveal);
                if (found !== -1 && (found < offset.files || found >= offset.files + rows))
                    offset.files = found - Math.floor(rows / 2);
                tree.reveal = '';
            }
            offset[s.id] = clamp(offset[s.id], max);
            const from = offset[s.id];
            // Le prime righe che restano ferme mentre il resto scorre: in SESSIONS, questa sessione.
            const pin = Math.min(s.id === 'sessions' ? sessionsPinned() : s.id === 'vox' ? voxPinned() : s.id === 'synth' ? synthPinned() : 0, rows);
            nextSpans.push({ id: s.id, from: at, to: at + rows, max });
            const thumb = Math.max(1, Math.round((rows * rows) / Math.max(1, own.length)));
            const thumbAt = max === 0 ? 0 : Math.round((from / max) * (rows - thumb));
            for (let i = 0; i < rows; i++) {
                const line = i < pin ? own[i] : own[from + i];
                const isThumb = i >= thumbAt && i < thumbAt + thumb;
                body.push(h(Box, { key: `${s.id}:${i}`, flexDirection: "row", height: 1, overflow: "hidden" },
                    h(Text, null, INDENT),
                    h(Box, { width: inner, height: 1, overflow: "hidden" }, line ? line(el) : h(Text, null, " ")),
                    max > 0 ? (h(Text, { color: isThumb ? s.color : undefined, dimColor: !isThumb }, isThumb ? '┃' : '│')) : (h(Text, null, " "))));
            }
            return body;
        };
        const noSection = (h(Box, { key: "sections:none", height: 1, overflow: "hidden" },
            h(Text, { dimColor: true }, fit(`${INDENT}No section shown: ≡ sections, or /${COMMAND} sections.`, width))));
        const gap = (key) => (h(Box, { key: key, height: 1 },
            h(Text, null, " ")));
        // La griglia: gli avvisi, una finestra per sezione, e sotto quelle aperte,
        // una sotto l'altra nell'ordine in cui le hai aperte, con le righe che
        // restano divise come dice fill.
        if (view === 'grid') {
            gridOpen = gridOpen.filter(id => sections.some(s => s.id === id));
            const out = [...title];
            const alerts = alertsNow($);
            out.push(...alertLines(el, width, alerts));
            if (alerts.length > 0 && isTall)
                out.push(gap('grid:alerts'));
            if (sections.length === 0)
                out.push(noSection);
            const tiles = GRID.flatMap(id => {
                const s = sections.find(x => x.id === id);
                return s ? [tileOf(s, now)] : [];
            });
            out.push(...gridLines(el, width, tiles, gridOpen, id => {
                const was = gridOpen.length;
                gridOpen = gridOpen.filter(x => x !== id);
                if (gridOpen.length === was)
                    gridOpen.push(id);
                redraw($);
            }, isTall));
            // Una fila di finestre è un elemento solo, alto due righe: quelle in più.
            const extra = gridRows(width, tiles.length);
            const opened = gridOpen.flatMap(id => sections.filter(x => x.id === id));
            if (tiles.length > 0)
                out.push(gap('grid:end'));
            if (opened.length === 0) {
                if (tiles.length > 0)
                    out.push(hintLine(el, width));
                spans = [];
                return safeTree(h(Box, { flexDirection: "column" }, out));
            }
            const lines = Object.fromEntries(opened.map(s => [s.id, content[s.id]()]));
            const heights = fill(opened.map(s => Math.max(1, lines[s.id]?.length ?? 0)), bodyRows - out.length - extra - 2 * opened.length);
            opened.forEach((s, i) => {
                out.push(...header(s.id, s.title, s.color, true, () => {
                    gridOpen = gridOpen.filter(x => x !== s.id);
                    redraw($);
                }));
                out.push(...sectionBody(s, lines[s.id] ?? [], heights[i] ?? 0, out.length + extra));
            });
            spans = nextSpans;
            return safeTree(h(Box, { flexDirection: "column" }, out));
        }
        // Le sezioni una sotto l'altra, con le righe che dice rowsOf. TEAM qui non
        // c'è: lo stato del gruppo sta sotto il titolo, come prima della griglia.
        const listed = sections.filter(s => s.id !== 'team');
        const lines = Object.fromEntries(listed.filter(s => isOpen[s.id]).map(s => [s.id, content[s.id]()]));
        const headerRows = listed.reduce((n, s) => n + (isOpen[s.id] ? 2 : 1), 0);
        const heights = rowsOf(listed.filter(s => isOpen[s.id]), lines, bodyRows - title.length - headerRows);
        const out = [...title];
        let row = title.length;
        // Senza nessuna sezione resta il titolo, e come riaverle.
        if (listed.length === 0)
            out.push(noSection);
        for (const s of listed) {
            const head = header(s.id, s.title, s.color);
            out.push(...head);
            row += head.length;
            if (!isOpen[s.id])
                continue;
            const rows = heights[s.id] ?? 0;
            out.push(...sectionBody(s, lines[s.id] ?? [], rows, row));
            row += rows;
        }
        spans = nextSpans;
        return safeTree(h(Box, { flexDirection: "column" }, out));
    });
};
