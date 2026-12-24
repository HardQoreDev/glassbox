# glassbox

I mod di Claude Code di HardQoreDev. Un mod cambia l'interfaccia o il comportamento di Claude Code dall'interno: pannelli, pulsanti, comandi. Servono Claude Code 2.1.287 o successivo (provati con la 2.1.314).

## I mod

### Glassbox

Claude Code come una scatola di vetro invece che una scatola nera: un pannello a destra della sessione che mostra cosa succede intorno all'agente, in sette sezioni, ognuna con la sua barretta colorata (VOX e SYNTH partono chiuse: si aprono dal titolo, o al primo dei loro comandi):

- **HOOKS**: gli hook della sessione, raggruppati per evento: quelli delle tue impostazioni (utente, progetto, locale, `--settings`, organizzazione) e quelli dei plugin abilitati. Ognuno ha un nome che dice cosa fa, da dove viene e il pulsante `ON` / `OFF`, che lo spegne solo in questa sessione; un clic sul nome mostra il comando, il file e il timeout. Quelli che non si possono spegnere (`ALWAYS` e `MANAGED`) partono nascosti, contati accanto al titolo: il pulsante `always` li mostra e li nasconde. Si spengono gli hook scritti con `hook-switch`: vedi [Spegnere gli hook](#spegnere-gli-hook-la-regola-hook-switch).
- **GIT**: la vista **active** (quella di partenza) è uno schema dei branch ancora in corso. In alto c'è il principale (quello a cui punta HEAD del remoto, se no `main` o `master`), e sotto sono appesi i branch con commit che lui non ha, più quello attuale e quelli aperti in un worktree. Ogni riga dice `+N −M` (commit in più e in meno del principale) e com'è messa sul remoto: `↑` da spingere e `↓` da tirare giù, poi `last sync` con il tempo dall'ultima sincronizzazione (l'ultimo push o fetch che ha spostato il branch remoto, o l'ultimo fetch che l'ha visto dov'è), `local` se non è mai stato spinto, `gone` se è stato cancellato sul remoto, `remote` se c'è solo là. I branch già uniti sono contati in una riga che, con un clic, li elenca. Un clic su un branch mostra l'ultimo commit e quando è stato fatto, il confronto a parole, l'ultima sincronizzazione e il worktree in cui è aperto. La vista **full** è il grafo dei commit di tutti i branch, come in VS Code, con una corsia colorata per ramo; un clic su un commit mostra hash, autore e data. La vista **tags** elenca i tag dal più recente, `◆` gli annotati e `◇` i leggeri, quello su HEAD in evidenza. Ogni riga dice quanti commit il principale ha fatto dopo il tag (`N since`, cioè quello che non è ancora in un rilascio), `off trunk` se il tag sta su un commit che il principale non ha, `local` se il remoto non ce l'ha e `moved` se il remoto ce l'ha su un altro commit. Il remoto si interroga con `git ls-remote` quando la vista si apre, con `↻` e dopo un `git push` fatto da Claude, mai di continuo. Un clic su un tag mostra il messaggio, il commit, chi l'ha messo e quando, il confronto con il principale e il comando per spingerlo se manca.
- **FILES**: i file modificati nella sessione con le righe inserite e cancellate, anche quelli cambiati da un comando di shell come `sed -i` (vista `changed`), oppure l'albero delle cartelle con lo stato git (vista `tree`), oppure i file che sta cambiando anche un'altra sessione aperta (vista `guard`). La parola `guard` nel titolo si accende in rosso, con quanti file, quando questa sessione e un'altra hanno tutte e due lavoro non salvato nello stesso file: modifiche non committate e nessun commit dopo le loro scritture (fuori da git, scritture dell'ultimo giorno). Sotto ogni file, le altre sessioni che l'hanno scritto e quando; un clic porta herdr sul loro pane. Un toast lo dice una volta, e nella vista `changed` il file ha `▲`. Quello che scrivono le altre sessioni viene dai loro transcript (gli `Edit` e `Write` riusciti, non i comandi di shell), letti una volta sola e poi solo nelle righe nuove. Un clic su un file modificato apre l'anteprima: il file com'è adesso, con le righe aggiunte in verde e quelle tolte in rosso rispetto a prima della sessione; le righe troppo larghe si leggono con lo slider in fondo, oppure vanno a capo con `wrap`. L'icona `↗` accanto a ogni file lo apre in VS Code (con il suo comando `code`); se non c'è, con l'applicazione predefinita del sistema (in WSL quella di Windows).
- **CONTEXT**: dice se è ora di compattare, cosa pesa di più e se Claude si sta ripetendo, con pulsanti che scrivono il comando nel tuo prompt senza inviarlo. Dietro `details` c'è ogni richiesta al modello con input, output e finestra di contesto. Le voci della legenda sotto la barra (`system`, `earlier`, `new`, `output`) sono cliccabili e mostrano, al posto delle sezioni, esattamente quello che entra nel contesto dell'ultima richiesta: il prompt di sistema a sezioni con gli strumenti, la conversazione che la richiesta si porta dietro messaggio per messaggio, quello che porta di nuovo (il prompt o le risposte degli strumenti) e la risposta del modello. Lo stesso fanno i blocchi di un turno aperto, per quel turno. `↗` scrive il testo in un file Markdown e lo apre in VS Code. Il pulsante `stats` apre una tendina pensata per il context engineering, in cinque viste: **health** (contesto in uso e quanto cresce a richiesta, quanto è caricato prima della prima domanda, quanto si potrebbe togliere, la cache, tutti i consigli), **fill** (di cosa è fatta l'ultima richiesta, dai messaggi che ha mandato davvero: risposte e chiamate degli strumenti, testo e ragionamento del modello, prompt, reminder; i cinque blocchi più pesanti, che con un clic si aprono al loro posto nella richiesta; il contesto per categoria come lo conta `/context`), **waste** (risposte vecchie di 10 o più richieste, ripetute identiche, fallite; server MCP e skill caricati e mai usati), **flow** (quanto si manda in tutto, dove si è rotta la cache, le compattazioni e quanto hanno liberato, i subagent e quanto contesto hanno tenuto fuori) e **tools** (gli strumenti più usati e quanto pesano le loro risposte). I consigli escono da soglie scritte in `hooks/stats.ts`: per esempio, se prima della prima domanda il contesto è già pieno oltre il 20%, se un server MCP pesato in ogni richiesta non è mai stato chiamato, se lo stesso file è tornato identico più volte. Il pulsante `analyze` chiede a Claude di rileggere il proprio contesto com'era all'ultima richiesta, insieme ai numeri della tendina, e di giudicarlo da context engineer: cosa contiene, cosa pesa senza servire (nominato uno per uno), cosa fare adesso (per esempio `/compact` con le istruzioni già scritte, oppure `/clear` e ripartire), le abitudini da cambiare e un brief per ricominciare da una sessione nuova. La risposta si apre nella finestra di contesto; `↻` la richiede. L'analisi rimanda il contesto con `$.model.fork`, senza strumenti: se la cache è ancora calda si paga come lettura dalla cache, altrimenti per intero, e il costo compare accanto al titolo.
- **SESSIONS**: le sessioni di Claude Code aperte sulla macchina, questa in cima, ognuna con il suo contesto e lo stato della cache dei prompt, che dura un'ora dall'ultima richiesta: `◐ working` lavora, `◆ needs you` è ferma su una tua risposta o un permesso, `● 41m left` è calda con i minuti che le restano (gialli sotto i dieci), `○ reload` è fredda con 150k o più di contesto e il prossimo messaggio la riscrive tutta in cache (costa come una ventina di messaggi a cache calda), `○ cold` è fredda ma leggera, `◌ compacted` è stata compattata. Se le sessioni girano in [herdr](https://herdr.dev), ogni riga mostra il titolo del suo terminale (su cosa sta lavorando) e un clic sul nome porta herdr sul suo pane; `▸` in fondo alla riga apre i dettagli: il nome nel registro, la cartella, il pane, cosa costa tornarci e il comando `claude --resume`. La sessione corrente sta in cima, con la barretta `▌` e **this** prima del nome, e resta lì quando la sezione scorre. Una sessione che aspetta i suoi agenti (una revisione, una ricerca) non è ferma: mostra `◐ 2 agents` e glassbox le tiene calda la cache, con una richiesta minima cinque minuti prima che scada che rilegge il contesto dalla cache (costa circa un ventesimo di riscriverlo); il rinfresco si segna in un file per sessione, che possono leggere anche la status line e gli hook. Anche a pannello chiuso, un toast avvisa cinque minuti prima che scada una cache pesante e ferma, di questa sessione o di un'altra, ma non per chi ha agenti al lavoro. L'elenco lo dà `bin/sessions.py` (serve `python3`) leggendo il registro delle sessioni di Claude Code (`~/.claude/sessions/`) e la coda dei transcript; il risultato si condivide tra le sessioni per 45 secondi, così venti sessioni aperte non rifanno lo stesso lavoro.
- **VOX**: un testo da leggere e da ascoltare. `rec` apre la porta alle copie: selezioni un testo nel terminale (herdr lo copia da solo, `copy_on_select`) e arriva qui; `1` vuol dire che la copia sostituisce il testo, `+` che si aggiunge in fondo, e allora `rec` resta acceso. `cp` prende invece l'ultima risposta di Claude. `▶` lo legge ad alta voce con una voce italiana che gira sul tuo computer, e mentre legge diventa `■`; `✕` svuota. Sotto il titolo, **raw** mostra il testo com'è e **prose** lo srotola in prosa parlata (tabelle ed elenchi diventano un discorso), con `◂ ▸` per la lunghezza; `edit` lo apre in un campo per ritoccarlo, `− +` cambiano la velocità della voce.
- **SYNTH**: lo stesso testo ridotto a poche righe telegrafiche. `write` la scrive (poi `↻` la riscrive), `◂ ▸` cambiano il numero di righe, `▶` legge la sintesi. Prosa e sintesi le scrive Haiku dall'interno della sessione (`fast`) oppure un fork della sessione che ne conosce il contesto (`deep`), senza aggiungere risposte alla chat; `prompt` apre il loro prompt e i parametri, che restano salvati.

#### Il registro delle sessioni

Claude Code salva già da solo la trascrizione di ogni sessione in `~/.claude/projects/<progetto>/<id>.jsonl`, ma la cancella dopo 30 giorni (`cleanupPeriodDays`) e non conserva quello che ogni richiesta ha mandato davvero. Glassbox salva ogni richiesta del ciclo principale in `~/.claude/glassbox/sessions/<progetto>/<id sessione>/`:

- `session.json`: il riassunto, aggiornato a ogni richiesta. Contiene il primo prompt, i modelli, le richieste, i token (input, cache letta e scritta, output), il contesto dell'ultima richiesta e il più grande, le compattazioni, il `/context` dell'ultimo turno, gli strumenti chiamati, i subagent, le analisi e il comando `claude --resume` per riprenderla;
- `requests/0001.json`, una per richiesta: i token, la risposta del modello e i messaggi. Ogni richiesta dice quanti messaggi tiene uguali dalla precedente (`keep`) e riporta solo quelli nuovi, quindi il contesto della richiesta k è quello della k-1 tagliato a `keep` più i suoi `messages` (`replay` in `hooks/record.ts` lo ricostruisce). Dopo una compattazione `keep` è 0;
- `system/01.json`: il prompt di sistema e gli strumenti; un file nuovo solo quando cambiano;
- `analyses/*.md`: le analisi chieste con `analyze`.

Una sessione ripresa continua nella stessa cartella. Nella tendina, la vista **flow** dice quante richieste sono registrate e quanto pesano su disco. Il registro contiene tutto quello che è passato nel contesto, compresi i file letti, quindi va trattato come le trascrizioni di Claude Code. Si spegne o si sposta dalle opzioni del plugin (`recordSessions`, `sessionsDir`, nel menu `/config` o in `pluginConfigs` delle impostazioni).

#### TEAM: le sessioni del gruppo in una repo condivisa

Un gruppo di persone che lavorano con Claude Code può raccogliere le sessioni di tutti in una repo GitHub privata, per vedere come si lavora con l'agente e migliorare insieme. Quando una sessione si chiude, Glassbox spinge il suo registro, mascherato, e l'harness di chi la usa: versione di Claude Code, sistema, modello, righe di `/config`, impostazioni (permessi, hook, plugin attivi, i nomi delle variabili d'ambiente ma non i valori), strumenti per provenienza (integrati, MCP per server, plugin) e regole sui dati dell'organizzazione. La repo ha la forma di una libreria ICM ([Interpretable Context Methodology](https://github.com/RinDig/icm-architect)): un record per sessione in `members/<persona>/sessions/<AAAA-MM>/<sessione>/`, con `CONTEXT.md` (numeri e stato nel frontmatter), `transcript.md` (la conversazione da leggere), `harness.json` e `raw/` (il registro completo, compresso); un indice generato, `members/_index.md`; e `reviews/`, dove una revisione di un gruppo di sessioni propone una pratica, che entra in `_shared/pratiche.md` quando il team la adotta. Lo scheletro della repo è in [`mods/glassbox/team/`](mods/glassbox/team/AGENTS.md).

Chi gestisce il gruppo crea la repo, **privata**, e un token GitHub fine-grained con il solo permesso *Contents: read and write* su quella repo (anche *Workflows: read and write* se vuoi che la Action rifaccia l'indice a ogni push). Poi, in una sessione di Claude Code nel terminale:

```
/glassbox team invite <owner>/<repo> <nome del gruppo>
```

Claude Code passa il terminale a `bin/share.py`, che chiede il token senza mostrarlo, scrive lo scheletro nella repo se è vuota e mostra la chiave del gruppo, `gbx1.…`, finché non premi Invio: né il token né la chiave finiscono nella conversazione. Fuori da Claude Code è lo stesso con `python3 <cartella del plugin>/bin/share.py invite --repo <owner>/<repo> --team <nome>` (`/glassbox team` dice il percorso). **La chiave contiene il token**: chi la ha legge e scrive tutta la repo, quindi la si passa solo a chi entra, e se qualcuno esce dal gruppo si cambia il token e la chiave a tutti. Un token fine-grained scade: da quel giorno ogni spinta fallisce (`⇪ <gruppo> push failed`), e con un token nuovo si rifà la chiave e ognuno rientra con `/glassbox team join`, con lo stesso nome.

Ognuno entra con `/glassbox team join [nome]`: anche qui `share.py` chiede la chiave nel terminale, senza mostrarla, e la tiene in `~/.claude/glassbox/team/config.json`, leggibile solo da te. In pi, `invite` e `join` si fanno da un terminale con `python3 <cartella>/bin/share.py`.

Da lì si condivide ogni sessione **iniziata dopo l'ingresso**, tranne:

- una sessione esclusa a mano: `/glassbox team skip` (`share` la rimette);
- le sessioni di un progetto escluso: `/glassbox team exclude` nel progetto (`include` lo rimette);
- le sessioni sotto le regole sui dati di un'organizzazione (ZDR, HIPAA), o quando Claude Code non le sa ancora;
- tutte, se la repo è diventata pubblica: lì Glassbox non spinge niente.

Alla chiusura un hook ha un secondo e mezzo: Glassbox fa partire `share.py`, che si stacca dalla sessione e lavora da solo. Spinge con l'API Git di GitHub, senza clonare la repo, un commit per sessione, e riprova se qualcun altro ha spinto nel frattempo. L'autore del commit è il nome della persona nel gruppo (`<nome>@glassbox.invalid`, un indirizzo che non porta a nessun account); chi ha creato il token resta il committer, uguale per tutti. All'avvio di ogni sessione recupera quelle rimaste indietro: un crash, una sessione ripresa. Sotto il titolo del pannello si vede se sei in un gruppo: `⇪ team <gruppo> · shared` se questa sessione ci verrà spinta, `· not shared` se no (esclusa, iniziata prima dell'ingresso, regole sui dati), `· push failed` dopo un errore, `⇪ no team` fuori da un gruppo. Un clic dice il perché in una riga; `/glassbox team` dice anche l'ultima spinta e l'ultimo errore. In un pannello basso, senza titolo, la stessa scritta va nella riga di SESSIONS. Lo stato si rilegge a ogni turno. Il log è in `~/.claude/glassbox/team/share.log`.

**Cosa esce.** Il registro è completo: prompt, risposte, ragionamento, ogni risultato degli strumenti (i file letti, l'output dei comandi), il prompt di sistema. Prima di spingere, Glassbox maschera sul tuo computer i segreti riconoscibili dalla forma (token GitHub, Anthropic, OpenAI, AWS, Google, Slack, Stripe, JWT, chiavi private, credenziali negli URL, intestazioni `Authorization`), i valori assegnati a nomi che sanno di segreto (`PASSWORD=`, `api_key:`), e toglie il contenuto dei file che sanno di segreto (`.env`, `*.pem`, `*.key`, `id_rsa`, `credentials`, file con `secret`, `password` o `credenzial` nel nome), anche quando li nomina un comando. Un segreto senza nessuna di queste forme passa, e così i dati dei clienti che sono nei file letti: escludi i progetti che li hanno. Se un segreto entra nella repo, va tolto dalla storia di git, non solo dall'ultimo commit.

**Quanto pesa.** Le firme cifrate del ragionamento non entrano (resta il loro peso), il resto va compresso a blocchi di 250 richieste: un blocco pieno non cambia più, e una sessione ripresa rimanda solo l'ultimo. Compresso, un registro pesa tra un quinto e un terzo di quello che occupa su disco: le sessioni più lunghe misurate, da 5 a 8 mila richieste, fanno 21–23 MB, e per chi usa Claude Code tutto il giorno sono circa 100–150 MB al mese a persona. GitHub regge bene una repo fino a qualche GB: per un gruppo grande conviene una repo per anno.

Il pannello ha due viste, che si scelgono con `grid · list` sotto il titolo, nel menù `≡ sections` o con `/glassbox grid` e `/glassbox list`; la scelta resta salvata. Nella **griglia** (quella di partenza) ogni sezione è una finestra che dice una cosa sola: CONTEXT quanto è pieno il contesto (`42%`), SESSIONS quanto manca alla cache di questa sessione (`41m left`), FILES quanti file sono cambiati, GIT cosa c'è da spingere, HOOKS quanti sono accesi, TEAM se questa sessione si condivide, VOX e SYNTH se hanno un testo. Un clic apre la sezione sotto la griglia, che resta lì, e sotto le finestre già aperte: si impilano nell'ordine in cui le apri e si dividono le righe che restano. Un altro clic, sulla finestra o sul nome della sezione, chiude solo quella. Sopra la griglia compare solo quello che chiede qualcosa: un file che sta cambiando anche un'altra sessione, Claude che ripete lo stesso errore (con CONTEXT chiusa), una sessione ferma su una tua risposta. La finestra **TEAM** dice in che gruppo sei, se questa sessione verrà spinta e perché no, l'ultima spinta, con i pulsanti `push now`, `don't share this` e `exclude project`; entrare, invitare e uscire restano comandi. Nella **lista** le sezioni stanno una sotto l'altra, come prima.

I colori vengono da una palette, che si sceglie in `≡ sections` (ogni riga mostra gli otto colori delle sezioni) o con `/glassbox palette <nome>`, e resta salvata: **original**, i colori di prima, e quattro più sobrie, da lavoro: **night** (blu profondo), **sand** (grigio caldo), **lavender** (violetto scuro) e **mist**, chiara, per un terminale con il tema chiaro. La palette cambia il colore delle sezioni, l'accento, il logo e le finestre della griglia; il fondo del pannello resta quello del terminale.

Quali sezioni mostrare si sceglie da un menù a spunte: `≡ sections` sotto il titolo, oppure `/glassbox sections`. Una sezione tolta sparisce dal pannello con tutto il suo titolo e lascia le righe alle altre (chiuderla dal titolo, invece, la lascia lì ripiegata); la scelta resta salvata per le sessioni dopo.

Si apre con `/glassbox` e si chiude con `/glassbox close`. Nel terminale sta a destra con il layout a schermo intero (`/tui fullscreen`) e almeno 110 colonne; altrimenti compare sopra il prompt. Dettagli in [`mods/glassbox/README.md`](mods/glassbox/README.md).

#### Spegnere gli hook: la regola `hook-switch`

Con un account Team o Enterprise, Claude Code mette davanti a tutti un suo plugin di sicurezza che non passa ai mod gli eventi degli hook: un mod non può fermare un hook. Per questo gli hook si scrivono in modo che si spengano da soli:

```json
{ "type": "command",
  "command": "~/.claude/hooks/hook-switch blocca-scritture-fuori-progetto ~/.claude/hooks/confine-writes.sh" }
```

`hook-switch <nome> <comando>` lancia il comando con lo stesso input e lo stesso codice di uscita, a meno che `<nome>` sia nella variabile `HOOK_SWITCH_OFF` (nomi separati da spazi): allora esce senza fare niente. Il nome è una parola sola con i trattini e dice cosa fa l'hook (`blocca-scritture-fuori-progetto`, `segnala-sessione-a-herdr`): Glassbox lo usa come titolo della riga. Il pulsante `OFF` cambia quella variabile solo nella sessione in cui lo premi, e ha effetto subito; le altre sessioni non la vedono. Una sessione può anche partire con un hook già spento: `HOOK_SWITCH_OFF="segnala-sessione-a-herdr" claude`.

Lo script è in [`mods/glassbox/bin/hook-switch`](mods/glassbox/bin/hook-switch) e serve `sh` (Linux, macOS, WSL). Dalla cartella della repo:

```bash
install -m 755 mods/glassbox/bin/hook-switch ~/.claude/hooks/hook-switch
```

- Un hook scritto senza `hook-switch` si vede con il nome del suo script e `ALWAYS` al posto del pulsante.
- Gli hook dell'organizzazione (`MANAGED`) non si spengono.
- Gli hook dei plugin compaiono con il nome del plugin. Si spengono solo se il plugin li scrive con `hook-switch`, portandosi dietro la sua copia dello script: `"${CLAUDE_PLUGIN_ROOT}/hooks/hook-switch" <nome> <comando>`.
- Uno strumento che riscrive il proprio hook nelle impostazioni (herdr quando si aggiorna, per esempio) può togliere `hook-switch`: la riga torna `ALWAYS`.
- Non c'è uno spegnimento permanente in un file, perché quel file potrebbe scriverlo anche Claude. La variabile della sessione la cambia solo Glassbox: i comandi lanciati da Claude hanno un ambiente loro.

#### La voce di VOX e SYNTH

`cp`, la prosa e la sintesi funzionano ovunque. Per `▶` e `rec` serve la voce, [Piper](https://github.com/OHF-Voice/piper1-gpl) con `it_IT-serena-high`, tutta in locale: per ora richiede **WSL su Windows**, perché l'audio esce dal lato Windows e da lì si leggono gli appunti. Si installa una volta, senza sudo, con [uv](https://docs.astral.sh/uv/) già presente:

```bash
mods/glassbox/bin/vox-setup.sh
```

Finché manca, VOX lo dice e mostra il percorso dello script nella copia installata del plugin. Dettagli in [`mods/glassbox/README.md`](mods/glassbox/README.md#vox-and-synth-read-and-listen).

### Glassbox in pi

Lo stesso Glassbox gira anche in [pi](https://pi.dev), il coding agent da terminale (provato con la 1.5.2). Non è una seconda copia: la cartella [`pi/`](pi/) contiene un adattatore che traduce gli eventi di pi in quelli che Glassbox ascolta in Claude Code e ne disegna il pannello, quindi le sezioni sono le stesse e si aggiornano insieme.

```bash
pi install git:github.com/HardQoreDev/glassbox
```

A schermo intero (il modo di partenza di pi) il pannello sta a destra e la chat si stringe; con il mouse si premono i pulsanti e si scorre con la rotella. `alt+g` porta la tastiera nel pannello: `Tab` e le frecce passano da un pulsante all'altro, `Invio` preme, `PagSu` e `PagGiù` scorrono, `Esc` torna al prompt. `/glassbox` lo apre, `/glassbox close` lo chiude, `/glassbox grid` e `/glassbox list` cambiano vista, `/glassbox palette <nome>` cambia i colori e `/glassbox sections` apre il menù delle sezioni (la scelta sta in `~/.pi/agent/glassbox/store.json`, separata da quella di Claude Code). Sotto le 110 colonne il pannello non si mostra.

Cosa cambia rispetto a Claude Code:

- **HOOKS non c'è**: pi non ha hook da shell da spegnere.
- **SESSIONS** elenca le sessioni di pi che hanno Glassbox caricato (pi non tiene un registro delle sue sessioni: ognuna scrive il suo stato in `~/.pi/agent/glassbox/running/`). Il tempo che resta alla cache è calcolato su un'ora, come in Claude Code: con un provider che la tiene meno è ottimista.
- **CONTEXT** mostra i blocchi di una risposta quando la richiesta è finita, non mentre arriva; il contesto per categoria di `/context` non c'è. In `system` c'è il prompt di sistema in una sola sezione.
- **VOX e SYNTH** in `fast` usano un Haiku se pi ne ha uno con le credenziali, altrimenti il modello della sessione; `deep` rimanda il contesto dell'ultima richiesta con la domanda in più, senza scrivere nella sessione.
- Il registro delle sessioni va in `~/.pi/agent/glassbox/sessions/`; `GLASSBOX_RECORD=0` lo spegne. I prompt di VOX e SYNTH stanno in `~/.pi/agent/glassbox/store.json`.

La versione di Glassbox in pi è quella di [`package.json`](package.json) e ha una numerazione sua, separata da quella del mod per Claude Code (`mods/glassbox/.claude-plugin/plugin.json`): è quella che il pannello mostra in pi.

pi non carica JSX, quindi il codice di Glassbox è compilato in `pi/dist/`, che sta in git: dopo una modifica a `mods/glassbox/hooks` va rifatta con `pi/build.sh` e committata (`pi/test.sh` fallisce se è rimasta indietro).

### copia-risposta

Tre pulsanti in basso a destra, accanto al prompt:

- `[CP]` copia tutto il testo di Claude dopo il tuo ultimo messaggio;
- `[IN]` copia il tuo ultimo messaggio, con i testi incollati per intero;
- `[BZ]` copia quello che hai scritto nel prompt e non hai ancora inviato. Se contiene un testo incollato compresso (`[Pasted text #1 +N lines]`), premi `[BZ]` e poi Invio entro 30 secondi: la bozza viene copiata per intero e non parte.

## Installazione

Al prompt di una sessione di Claude Code:

```
/plugin install glassbox --marketplace HardQoreDev/glassbox
/plugin install copia-risposta --marketplace HardQoreDev/glassbox
```

Rispondi `y` per aggiungere il marketplace, poi scegli dove installare. Da una shell è lo stesso:

```bash
claude plugin install glassbox --marketplace HardQoreDev/glassbox
claude plugin install copia-risposta --marketplace HardQoreDev/glassbox
```

Poi apri una nuova sessione. Per gli aggiornamenti: `claude plugin update glassbox` (e lo stesso per `copia-risposta`), poi `/reload-plugins`.

Se carichi già questi mod da una cartella con `CLAUDE_CODE_PLUGIN_DIRS`, non installarli anche dal marketplace: avresti due plugin con lo stesso nome.

## Sviluppare

I contributi sono benvenuti: come proporli è in [`CONTRIBUTING.md`](CONTRIBUTING.md).

```bash
git clone https://github.com/HardQoreDev/glassbox.git
cd glassbox
claude --plugin-dir mods/glassbox      # una sessione con il mod caricato dalla cartella
claude plugin validate mods/glassbox   # quello che Claude Code rifiuterebbe
claude plugin test mods/glassbox       # i test in mods/glassbox/tests
python3 -I mods/glassbox/tests/sessions_helper_test.py   # il test di bin/sessions.py
python3 -I mods/glassbox/tests/share_helper_test.py      # il test di bin/share.py, con un GitHub finto in locale
pi/build.sh && pi/test.sh               # Glassbox in pi: ricompila pi/dist e lo prova con un modello finto
```

Con `--plugin-dir` (o con la cartella in `CLAUDE_CODE_PLUGIN_DIRS` in `~/.claude/settings.json`) la sessione ricarica il mod a ogni salvataggio. Quando Claude Code carica un mod scrive i suoi tipi in `.claude-plugin/types/`; da lì `npx -p typescript tsc -p mods/glassbox --noEmit` controlla i tipi. Quella cartella non va in git.

Prima di aprire una pull request: `claude plugin validate` e `claude plugin test` puliti per il mod che hai toccato. Se hai toccato `mods/glassbox/hooks`, anche `pi/build.sh` (con `pi/dist` nel commit) e `pi/test.sh`. Per vedere il pannello in pi senza credenziali: `pi --offline -ne -e pi/test/faux.ts -e . --model faux/faux-1`.

## Codice di terze parti

`glassbox` contiene codice ripreso da [filetree](https://github.com/data-goblin/claude-code-filetree), da [turn-inspector](https://github.com/davila7/claude-code-templates) e da [icm-architect](https://github.com/RinDig/icm-architect), tutti con licenza MIT: dettagli in [`mods/glassbox/THIRD-PARTY.md`](mods/glassbox/THIRD-PARTY.md).

## Licenza

MIT: vedi [`LICENSE`](LICENSE). Il codice di terze parti mantiene la sua licenza, elencata in [`mods/glassbox/THIRD-PARTY.md`](mods/glassbox/THIRD-PARTY.md).
