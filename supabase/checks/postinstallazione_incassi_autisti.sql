WITH oggetti AS (
  SELECT to_regclass('public.roma_rta_incassi') AS incassi,
         to_regprocedure('public.roma_rta_incassa_autista(uuid,uuid,text,numeric)') AS autista,
         to_regprocedure('public.roma_rta_incassa_centrale(uuid,text,numeric)') AS centrale,
         to_regprocedure('public.roma_rta_preventivo(public.prenotazioni)') AS preventivo,
         to_regprocedure('public.roma_rta_emetti_ricevuta(uuid,text,text,text,text,numeric,text,date,text,jsonb,jsonb)') AS ricevuta
), controlli(ordine, controllo, esito, dettaglio) AS (
  SELECT 1, 'Archivio incassi', CASE WHEN
    (SELECT relrowsecurity FROM pg_class WHERE oid = incassi)
    AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = incassi AND contype = 'p')
    AND EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = incassi AND polname = 'roma_rta_leggi_incassi' AND polcmd = 'r')
    AND has_table_privilege('authenticated', incassi, 'SELECT')
    AND has_table_privilege('service_role', incassi, 'SELECT')
    AND NOT has_any_column_privilege('anon', incassi, 'SELECT')
    AND NOT EXISTS (
      SELECT 1 FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS ruoli(ruolo)
      WHERE has_table_privilege(ruolo, incassi, 'INSERT,UPDATE,DELETE,TRUNCATE')
         OR has_any_column_privilege(ruolo, incassi, 'INSERT,UPDATE')
    )
    THEN 'PASS' ELSE 'FAIL' END, 'RLS, chiave unica per prenotazione e scrittura tramite RPC' FROM oggetti
  UNION ALL
  SELECT 2, 'RPC autista', CASE WHEN has_function_privilege('service_role', autista, 'EXECUTE')
    AND NOT has_function_privilege('authenticated', autista, 'EXECUTE')
    AND NOT has_function_privilege('anon', autista, 'EXECUTE')
    THEN 'PASS' ELSE 'FAIL' END, 'Accesso riservato al server delle sessioni PIN' FROM oggetti
  UNION ALL
  SELECT 3, 'RPC centrale', CASE WHEN has_function_privilege('authenticated', centrale, 'EXECUTE')
    AND NOT has_function_privilege('anon', centrale, 'EXECUTE')
    AND NOT has_function_privilege('service_role', centrale, 'EXECUTE')
    AND position('operatore_abilitato' in pg_get_functiondef(centrale)) > 0
    AND has_function_privilege('authenticated', preventivo, 'EXECUTE')
    AND has_function_privilege('service_role', preventivo, 'EXECUTE')
    AND NOT has_function_privilege('anon', preventivo, 'EXECUTE')
    THEN 'PASS' ELSE 'FAIL' END, 'Controllo operatore e transazione condivisa' FROM oggetti
  UNION ALL
  SELECT 4, 'Protezione prenotazione', CASE WHEN EXISTS (
    SELECT 1 FROM pg_trigger WHERE tgrelid = to_regclass('public.prenotazioni')
      AND tgname = 'roma_rta_proteggi_incasso' AND tgenabled IN ('O', 'A')
    ) THEN 'PASS' ELSE 'FAIL' END, 'Protezione anche per i client della versione precedente'
  UNION ALL
  SELECT 5, 'Emissione ricevute', CASE WHEN
    position('coalesce(incasso.totale' in pg_get_functiondef(ricevuta)) > 0
    AND has_function_privilege('authenticated', ricevuta, 'EXECUTE')
    AND NOT has_function_privilege('anon', ricevuta, 'EXECUTE')
    THEN 'PASS' ELSE 'FAIL' END, 'Nuovi importi da incasso, fallback storico e ricevute emesse conservate' FROM oggetti
  UNION ALL
  SELECT 6, 'Configurazione ricevute', CASE WHEN NOT EXISTS (SELECT 1 FROM roma_rta_private.ricevute_config)
    THEN 'FAIL' WHEN EXISTS (SELECT 1 FROM roma_rta_private.ricevute_config WHERE emissione_attiva)
    THEN 'PASS' ELSE 'WARNING' END, 'L’emissione definitiva dipende dalla configurazione esistente'
)
SELECT controllo, esito, dettaglio FROM controlli ORDER BY ordine;
