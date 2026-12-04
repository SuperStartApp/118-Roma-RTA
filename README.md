# Gestionale ROMA R.T.A.

Applicazione Next.js per prenotazioni di trasporto sanitario, centrale operativa e area autisti. Con la configurazione Supabase locale, `npm run dev` avvia il gestionale su [localhost:3000](http://localhost:3000).

## Stato del rilascio

Il rilascio operativo di dicembre 2026 comprende la conferma WhatsApp con condizioni economiche, il foglio di servizio per gli autisti assegnati, il conteggio delle ore extra e la registrazione degli incassi. Il collaudo manuale in localhost è stato approvato. La migrazione [`20261201000100_incassi_autisti.sql`](supabase/migrations/20261201000100_incassi_autisti.sql) è già installata sul database ufficiale e il [controllo post-installazione](supabase/checks/postinstallazione_incassi_autisti.sql) ha restituito 6 PASS su 6.

### Stabilizzazione del 4 dicembre 2026

Il rilascio stabilizzato parte da `cd11f0a`. Corregge le due stringhe del login e accorpa le verifiche di sessione sovrapposte, mantenendo i controlli di ruolo, cambio account, rinnovo e revoca. Il pannello autisti aggiorna profilo e corse con un’unica richiesta autenticata. Agenda e prenotazioni evitano di sovrapporre gli aggiornamenti periodici. La creazione di una prenotazione aggiorna la rubrica locale quando viene aggiunto un paziente e il passaggio fra pannelli email già aperti riutilizza i dati del pannello.

Il collaudo manuale su localhost ha confermato una maggiore reattività. In un confronto controllato su HTTP locale con credenziali sintetiche, tre verifiche simultanee sono passate da tre richieste Auth a una, mantenendo una verifica del ruolo. Il collaudo SQL isolato copre emissione su scheda nuova o esistente, concorrenza, salto dei numeri occupati, cambio d’anno in ora di Roma e conservazione delle tessere emesse. La suite applicativa verifica anche il payload PostgREST e la ristampa senza nuove richieste di emissione.

La migrazione [`20261203000100`](supabase/migrations/20261203000100_codice_fiscale_tessera_condivisa.sql) è stata installata manualmente sul database ufficiale. Il [controllo post-installazione](supabase/checks/diagnostica_stabilizzazione_tessere.sql) ha restituito **6 PASS**, **1 WARNING** previsto per il registro migrazioni e nessun errore. Entrambe le RPC di lettura restituiscono il codice fiscale (`rpc_con_codice_fiscale = 2`), anche per i link già inviati e ancora validi. Al controllo il prossimo progressivo 2026 era **502**, con 7 tessere emesse, nessun duplicato e nessun lock rilevante. Il rilascio applicativo non richiede una nuova esecuzione della migrazione.

### Servizio e incasso

- La conferma WhatsApp iniziale e il reinvio dalla scheda riportano la modalità di pagamento prevista dalla prenotazione quando è valorizzata. Il metodo usato per l’incasso resta nel riepilogo dell’incasso.
- Il tempo di servizio deriva dalle marcature della prenotazione, condivise fra gli autisti assegnati. I primi 15 minuti oltre la durata inclusa sono gratuiti. Oltre la soglia si addebita ogni ora extra iniziata a partire dalla prima, secondo la tariffa concordata.
- La conferma dell’incasso richiede un’azione esplicita e può avvenire dopo la chiusura. Le RPC di autista e centrale usano la stessa transazione con blocco della prenotazione. Il totale indicato dal client serve a confermare il valore mostrato e viene confrontato con quello ricalcolato nel database.
- `roma_rta_incassi` conserva supplemento, totale effettivo, metodo, autore e data. L’importo concordato resta in `prenotazioni.costo`. Le nuove ricevute usano il totale registrato e i documenti già emessi sono conservati. La centrale segnala eventuali supplementi residui sulle corse già incassate o documentate.

### Verifica e pubblicazione

- Suite applicativa con `node --test tests/*.test.mjs`, verifica TypeScript con `node node_modules/typescript/bin/tsc --noEmit --incremental false` e build con `npm run build`.
- Collaudo SQL con `node tests/nuove-funzioni-db.mjs <psql> <porta>` su un cluster locale isolato. Copre soglie, concorrenza degli incassi e conservazione delle ricevute storiche.
- Il rilascio di produzione avviene tramite push fast-forward su `main`, collegato al progetto Vercel `118-roma-rta`. Dopo il rilascio si verificano l’esito Vercel del commit e il dominio [gestionale.romarta.it](https://gestionale.romarta.it).

## Comunicazioni email

La migrazione [`20261202000100_comunicazioni_email.sql`](supabase/migrations/20261202000100_comunicazioni_email.sql) è già installata sul database ufficiale. Il [controllo post-installazione](supabase/checks/postinstallazione_comunicazioni_email.sql), di sola lettura, ha restituito **7 PASS e 1 WARNING** previsto per la configurazione operativa di Resend, Vercel e webhook. Il rilascio applicativo non richiede una nuova esecuzione della migrazione.

La centrale tiene a disposizione conferma prenotazione, ricevuta digitale e tessera associativa. L’invio manuale chiede di verificare il destinatario. Lo storico distingue l’accettazione da parte di Resend dalla consegna al server di posta. L’email riutilizza ricevute e tessere già emesse con link personali revocabili fino a sette giorni, entro la validità della tessera. Gli invii non modificano le numerazioni, gli incassi o i link WhatsApp.

### Configurazione

| Variabile | Impostazione |
| --- | --- |
| `ROMA_RTA_EMAIL_MODE` | `off` al rilascio, `test` per il collaudo, `live` per gli invii reali solo in Vercel Production. In assenza della variabile gli invii sono sospesi. |
| `ROMA_RTA_EMAIL_AUTOMATIC` | `false` al rilascio. Solo `true` insieme a `live` in Vercel Production abilita le azioni automatiche richieste dall’operatore. |
| `RESEND_API_KEY` | Chiave di invio Resend, solo lato server. |
| `EMAIL_FROM` | Mittente autorizzato nel dominio verificato su Resend. |
| `EMAIL_REPLY_TO` | Recapito per le risposte. |
| `RESEND_WEBHOOK_SECRET` | Segreto di firma dell’endpoint, fornito da Resend, solo lato server. |
| `SUPABASE_SERVICE_ROLE_KEY` | Credenziale server del progetto Supabase, già prevista per lo storico e i documenti protetti. |

Il server usa inoltre `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` per verificare la sessione e l’abilitazione dell’operatore. Conservare le credenziali nell’ambiente Vercel o in `.env.local`.

### Collaudo e attivazione

1. In locale avviare il gestionale con `ROMA_RTA_EMAIL_MODE=test` e `ROMA_RTA_EMAIL_AUTOMATIC=false`. Aprire una prenotazione sintetica attiva, una ricevuta di prova già emessa e una tessera di prova già emessa e valida. Da **Invia email** inviare una prova per tipo. Resend riceve esclusivamente dati dimostrativi e il destinatario `servizi@romarta.it`. Il tentativo viene registrato nello storico del database collegato.
2. In Resend configurare il webhook `https://gestionale.romarta.it/api/comunicazioni-email/eventi` con gli eventi `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.failed` e `email.suppressed`. Impostare `RESEND_WEBHOOK_SECRET` in Vercel Production e verificare una richiesta firmata. L’endpoint verifica firma e timestamp prima di aggiornare gli esiti.
3. Tenere Vercel Production su `off` e `false` fino all’autorizzazione. Per attivare i soli invii manuali impostare `live` e lasciare `false`, quindi pubblicare la configurazione in un nuovo deploy Production autorizzato. Abilitare `true` solo dopo autorizzazione anche per gli automatici.
4. Verificare in **Storico email** che un invio accettato mostri successivamente l’esito del webhook. Per sospendere gli invii, ripristinare `off` e `false` e pubblicare la configurazione.
