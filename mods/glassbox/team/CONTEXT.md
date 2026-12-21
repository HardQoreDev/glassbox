# Il record di una sessione e come si legge

Questa repo è una libreria di record: l'unità è la sessione di una persona con l'agente. Ogni record ha la stessa forma, quella di [_templates/session/](_templates/session/CONTEXT.md), e nasce già pieno: lo scrive Glassbox quando la sessione si chiude.

## La forma

```
members/<persona>/
├─ member.md                 chi è, da quando è nel gruppo
├─ harness.json              l'harness della sua ultima sessione (la storia è in git)
└─ sessions/<AAAA-MM>/<AAAA-MM-GG>_<progetto>_<id8>/
   ├─ CONTEXT.md             frontmatter con i numeri e lo stato, poi il riassunto
   ├─ transcript.md          la conversazione: prompt, risposte, strumenti chiamati
   ├─ harness.json           l'harness di quella sessione
   └─ raw/                   il registro completo, mascherato
      ├─ session.json
      ├─ requests/           le richieste al modello, a blocchi di 250: una per riga, con il contesto che ha portato
      ├─ system.jsonl.gz     il prompt di sistema e gli strumenti, a ogni cambio
      └─ analyses/           le analisi del contesto chieste in Glassbox
```

Campo per campo, e cosa viene mascherato: [_shared/formato.md](_shared/formato.md).

## Il ciclo di vita

`status:` nel frontmatter del `CONTEXT.md` di ogni record:

- `open`: la sessione è stata spinta prima della sua fine (un crash, o è ancora aperta); la prossima spinta la completa.
- `ended`: la sessione è chiusa e il record è completo.

Una sessione ripresa con `--resume` riscrive lo stesso record.

## Come si legge, a strati

1. `members/_index.md` per scegliere: data, persona, progetto, richieste, picco di contesto, compattazioni, strumenti falliti.
2. Il `CONTEXT.md` del record: i numeri e il riassunto, poche centinaia di righe al massimo.
3. `transcript.md` per vedere come si è chiesto e come ha risposto l'agente.
4. `raw/` solo per una prova puntuale (cosa portava una richiesta, quanto pesava un risultato): sono file grandi e compressi, `zcat raw/requests/00001.jsonl.gz | head`.

Non si caricano mai più record interi insieme: si leggono i `CONTEXT.md`, poi i transcript di quelli che contano.

## Un'eccezione voluta

`raw/` tiene file compressi, non testo: i record completi pesano megabyte e la repo deve restare clonabile. Tutto quello che serve per scegliere e capire è in testo, nei file sopra.
