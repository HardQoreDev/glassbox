# reviews - dalle sessioni a una pratica

Un lavoro: leggere un gruppo di sessioni con una domanda precisa e scrivere cosa si è visto, con le prove, e cosa si propone di cambiare.

## Inputs
- Working (questa revisione): `../members/_index.md`, per scegliere le sessioni
- Working (questa revisione): il `CONTEXT.md` e il `transcript.md` delle sessioni scelte, sotto `../members/`
- Reference (ogni volta): `../_shared/pratiche.md`
- Reference (ogni volta): `../_shared/formato.md`
- Reference (ogni volta): `../_templates/review.md`

Non caricare: i `raw/` interi, le sessioni non scelte, le altre revisioni (si linkano, non si rileggono).

## Process
1. Scrivi la domanda in una riga: per esempio "perché le sessioni lunghe arrivano a compattare", "dove gli strumenti falliscono di più", "come chiediamo una revisione del codice".
2. Scegli da cinque a quindici sessioni in `members/_index.md` che rispondono alla domanda, di più persone se ci sono.
3. Leggi il loro `CONTEXT.md`, poi il `transcript.md` di quelle che contano. Apri `raw/` solo per una prova puntuale.
4. Copia `_templates/review.md` in `reviews/<AAAA-MM-GG>_<tema>.md` e riempilo: ogni osservazione con il link alle sessioni che la provano.
5. Una proposta di pratica ha almeno tre sessioni come prova. Con meno è un'osservazione, e resta lì.

## Outputs
- `reviews/<AAAA-MM-GG>_<tema>.md`, con `status: proposta`

## Check
Una persona del team legge la revisione e la porta a `status: adottata` o `status: scartata`, con una riga sul perché. Quando è adottata, la pratica va in una o due righe in `_shared/pratiche.md`, con il link alla revisione.
