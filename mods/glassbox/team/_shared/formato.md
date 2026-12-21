# Il formato dei record di sessione

Cosa c'è in ogni file di un record, e cosa viene tolto prima che lasci il computer di chi lavora. La forma della cartella è in [CONTEXT.md](../CONTEXT.md).

## CONTEXT.md

Il frontmatter è il timbro di [_templates/session/CONTEXT.md](../_templates/session/CONTEXT.md), riempito:

| Campo | Cosa dice |
|---|---|
| `status` | `open` o `ended` (vedi il ciclo di vita in [CONTEXT.md](../CONTEXT.md)) |
| `member`, `team` | chi, nel gruppo |
| `project`, `project_path` | il nome della cartella del progetto e il suo percorso |
| `session` | l'id della sessione: `claude --resume <id>` la riprende su quel computer |
| `started`, `ended`, `end_reason` | quando, e come è finita (`prompt_input_exit` è un'uscita normale, `clear` un `/clear`) |
| `host`, `host_version`, `glassbox`, `platform` | l'agente (`claude-code` o `pi`) e la sua versione, la versione di Glassbox, il sistema |
| `models` | i modelli usati, separati da virgole |
| `requests`, `prompts` | le richieste al modello, e quello che la persona ha scritto per farle partire: prompt e comandi `!` e `/` |
| `tokens_input`, `tokens_output`, `cache_read`, `cache_write` | i token di tutte le richieste del ciclo principale |
| `context_peak`, `window` | il contesto più grande raggiunto e la finestra del modello |
| `compactions` | le compattazioni: le volte in cui un riassunto ha preso il posto della conversazione (`## ⟲` nel transcript) |
| `tool_calls`, `tool_failed` | le chiamate agli strumenti e quante sono fallite |
| `subagents` | i subagent lanciati |
| `masked` | quanti pezzi di testo sono stati mascherati |

## transcript.md

La conversazione in ordine: ogni prompt come titolo `## ❯` (un comando `!` come `## ❯ ! <comando>`, con il suo output), le risposte dell'agente sotto **Claude**, ogni chiamata a uno strumento in una riga (`→ Read app.ts`) e la sua risposta in un'altra (`← Read app.ts · 2.1 KB`, `✗` se è fallita). Una compattazione è un titolo `## ⟲`; un turno partito senza un prompt, da una notifica o da un promemoria del sistema, è un titolo `## ⚑`. I reminder, le notifiche e il ragionamento restano una riga con il loro peso; il testo intero è in `raw/`.

## harness.json

Con cosa lavorava la persona: l'agente e la sua versione, il sistema e la macchina, il modello, le righe di `/config`, le impostazioni (permessi, hook, plugin attivi, i nomi delle variabili d'ambiente ma non i valori), gli strumenti per provenienza (integrati, MCP per server, plugin) e le regole sui dati dell'organizzazione. Quello che la sessione non ha potuto leggere è in `unread`, con il perché: `/config`, per esempio, non c'è in una sessione `claude -p`.

## raw/

Il registro di Glassbox, mascherato. Le firme del ragionamento e il ragionamento oscurato, dati cifrati che solo l'API sa leggere, sono sostituiti dal loro peso (`[cifrato: 1.2 KB]`):

- `session.json`: il riassunto della sessione.
- `requests/<n>.jsonl.gz`: le richieste a blocchi di 250, ognuno nominato dal numero della sua prima richiesta (`00001`, `00251`, …): un blocco pieno non cambia più, e una sessione ripresa rimanda solo l'ultimo. Una richiesta per riga: `keep` dice quanti messaggi della richiesta prima porta uguali, `messages` quelli nuovi, `output` la risposta, `usage` i token. Il contesto della richiesta k è quello della k-1 tagliato a `keep` più i suoi `messages`; dopo una compattazione `keep` è 0.
- `system.jsonl.gz`: il prompt di sistema e gli strumenti, una riga per ogni volta che sono cambiati.
- `analyses/`: le analisi del contesto chieste in Glassbox.

## Il mascheramento

Glassbox maschera tutto sul computer di chi lavora, prima di spingere:

- chiavi e token riconoscibili dalla forma (GitHub, Anthropic, OpenAI, AWS, Google, Slack, Stripe, JWT, chiavi private, la chiave del gruppo), credenziali dentro un URL, intestazioni `Authorization`;
- i valori assegnati a nomi che sanno di segreto (`PASSWORD=`, `api_key:`, `"token": "…"`);
- il contenuto dei file che sanno di segreto (`.env`, `*.pem`, `*.key`, `id_rsa`, `credentials`, file con `secret`, `password` o `credenzial` nel nome): quello che l'agente ne ha letto o scritto, e l'output dei comandi che li nominano.

Al loro posto c'è `[REDACTED:<tipo>]` o `[OMESSO: file segreto <nome>]`. Il mascheramento va per forma e per nome: un segreto senza nessuno dei due passa. Se ne trovi uno, dillo a chi gestisce la repo: va tolto dalla storia di git, non solo dall'ultimo commit.
