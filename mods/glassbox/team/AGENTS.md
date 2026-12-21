# Sessioni del team

Le sessioni di lavoro con l'agente di ogni persona del team, spinte da Glassbox alla loro chiusura, e le revisioni che ne ricavano il modo di lavorare migliore. Da qui escono le pratiche del team.

## Dove sta cosa

| Cartella | Cosa tiene |
|---|---|
| `members/` | un record per sessione, `members/<persona>/sessions/<AAAA-MM>/<sessione>/`, scritto solo da Glassbox |
| `members/_index.md` | l'elenco di tutte le sessioni, generato: da qui si sceglie cosa leggere |
| `reviews/` | le revisioni: cosa si è visto in un gruppo di sessioni e cosa si propone |
| `_shared/` | il formato dei record e le pratiche adottate dal team |
| `_templates/` | i timbri: un record di sessione, una revisione |
| `_tools/` | `index.py` rifà l'indice, `links.py` controlla i link |

## Dove andare

| Se | Vai a | E fermati a |
|---|---|---|
| devi leggere una sessione | il suo `CONTEXT.md`, poi `transcript.md` | quello che serve: `raw/` solo per una prova puntuale |
| cerchi sessioni con una caratteristica | [members/_index.md](members/_index.md) | l'elenco filtrato |
| vuoi capire un campo o un file del record | [_shared/formato.md](_shared/formato.md) | |
| fai una revisione | [reviews/CONTEXT.md](reviews/CONTEXT.md) | il suo check |
| vuoi sapere come lavora il team | [_shared/pratiche.md](_shared/pratiche.md) | |
| ti chiedono lo stato | `members/_index.md` e lo `status:` in cima a ogni revisione | riporta quello che c'è |

## Le regole

- I record in `members/` li scrive Glassbox: non si modificano a mano. Una correzione va in una revisione.
- Una pratica entra in `_shared/pratiche.md` solo da una revisione adottata, con almeno tre sessioni come prova.
- I record sono mascherati alla fonte, ma possono contenere dati di lavoro dei clienti: non escono da questa repo.
