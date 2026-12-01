# Gestionale ROMA R.T.A.

Applicazione Next.js per prenotazioni di trasporto sanitario, centrale operativa e area autisti. Con la configurazione Supabase locale, `npm run dev` avvia il gestionale su [localhost:3000](http://localhost:3000).

## Stato del rilascio

Il rilascio operativo di dicembre 2026 comprende la conferma WhatsApp con condizioni economiche, il foglio di servizio per gli autisti assegnati, il conteggio delle ore extra e la registrazione degli incassi. Il collaudo manuale in localhost è stato approvato. La migrazione [`20261201000100_incassi_autisti.sql`](supabase/migrations/20261201000100_incassi_autisti.sql) è già installata sul database ufficiale e il [controllo post-installazione](supabase/checks/postinstallazione_incassi_autisti.sql) ha restituito 6 PASS su 6.

### Servizio e incasso

- La conferma WhatsApp iniziale e il reinvio dalla scheda riportano la modalità di pagamento prevista dalla prenotazione quando è valorizzata. Il metodo usato per l’incasso resta nel riepilogo dell’incasso.
- Il tempo di servizio deriva dalle marcature della prenotazione, condivise fra gli autisti assegnati. I primi 15 minuti oltre la durata inclusa sono gratuiti. Oltre la soglia si addebita ogni ora extra iniziata a partire dalla prima, secondo la tariffa concordata.
- La conferma dell’incasso richiede un’azione esplicita e può avvenire dopo la chiusura. Le RPC di autista e centrale usano la stessa transazione con blocco della prenotazione. Il totale indicato dal client serve a confermare il valore mostrato e viene confrontato con quello ricalcolato nel database.
- `roma_rta_incassi` conserva supplemento, totale effettivo, metodo, autore e data. L’importo concordato resta in `prenotazioni.costo`. Le nuove ricevute usano il totale registrato e i documenti già emessi sono conservati. La centrale segnala eventuali supplementi residui sulle corse già incassate o documentate.

### Verifica e pubblicazione

- Suite applicativa con `node --test tests/*.test.mjs`, verifica TypeScript con `node node_modules/typescript/bin/tsc --noEmit --incremental false` e build con `npm run build`.
- Collaudo SQL con `node tests/nuove-funzioni-db.mjs <psql> <porta>` su un cluster locale isolato. Copre soglie, concorrenza degli incassi e conservazione delle ricevute storiche.
- Il rilascio di produzione avviene tramite push fast-forward su `main`, collegato al progetto Vercel `118-roma-rta`. Dopo il rilascio si verificano l’esito Vercel del commit e il dominio [gestionale.romarta.it](https://gestionale.romarta.it).
