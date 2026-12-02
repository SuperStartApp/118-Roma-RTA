-- Unico controllo di sola lettura dopo la migrazione comunicazioni email.
WITH oggetti AS (
  SELECT to_regclass('public.roma_rta_comunicazioni_email') AS storico,
    to_regclass('public.roma_rta_email_auto_unica') AS deduplica,
    to_regclass('public.roma_rta_email_storico') AS indice_storico
),
routine(nome, firma, ruolo, definer) AS (VALUES
  ('Creazione prenotazione con recapito', 'public.roma_rta_crea_prenotazione_email(uuid,jsonb,uuid[],text)', 'authenticated', false),
  ('Modifica recapiti', 'public.roma_rta_salva_recapiti_email(uuid,text,text,text,text)', 'authenticated', false),
  ('Lettura ricevuta via email', 'public.roma_rta_leggi_ricevuta_email(text)', 'service_role', true),
  ('Lettura tessera via email', 'public.roma_rta_leggi_tessera_email(text)', 'service_role', true)
),
esiti(controllo, esito, dettaglio) AS (
  SELECT 'Campi email facoltativi',
    CASE WHEN (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
      AND (table_name, column_name) IN (('pazienti','email'), ('prenotazioni','email_alternativa'))
      AND data_type = 'text' AND is_nullable = 'YES') = 2
      AND has_column_privilege('authenticated', 'public.prenotazioni', 'email_alternativa', 'UPDATE')
      THEN 'PASS' ELSE 'FAIL' END,
    'Due colonne testuali facoltative e abilitazione della modifica per la centrale.'
  WHERE EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name = 'prenotazioni' AND column_name = 'email_alternativa')
  UNION ALL
  SELECT 'Campi email facoltativi', 'FAIL', 'Email alternativa assente.'
  WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
    AND table_name = 'prenotazioni' AND column_name = 'email_alternativa')
  UNION ALL
  SELECT 'Accesso allo storico',
    CASE WHEN EXISTS (SELECT 1 FROM pg_class WHERE oid = storico AND relrowsecurity)
      AND NOT has_any_column_privilege('anon', storico, 'SELECT,INSERT,UPDATE,REFERENCES')
      AND NOT has_any_column_privilege('authenticated', storico, 'SELECT,INSERT,UPDATE,REFERENCES')
      AND NOT has_table_privilege('anon', storico, 'DELETE,TRUNCATE,TRIGGER')
      AND NOT has_table_privilege('authenticated', storico, 'DELETE,TRUNCATE,TRIGGER')
      AND has_table_privilege('service_role', storico, 'SELECT')
      AND has_table_privilege('service_role', storico, 'INSERT')
      AND has_table_privilege('service_role', storico, 'UPDATE')
      THEN 'PASS' ELSE 'FAIL' END,
    'RLS attiva e accesso allo storico tramite il servizio server.'
  FROM oggetti
  UNION ALL
  SELECT 'Deduplicazione e indice storico',
    CASE WHEN indice_storico IS NOT NULL AND EXISTS (SELECT 1 FROM pg_index
      WHERE indexrelid = deduplica AND indrelid = storico AND indisunique AND indisvalid
        AND pg_get_expr(indpred, indrelid) = 'automatico')
      THEN 'PASS' ELSE 'FAIL' END,
    'Un solo invio automatico per documento, versione e modalità.'
  FROM oggetti
  UNION ALL
  SELECT r.nome,
    CASE WHEN p.oid IS NOT NULL AND p.prosecdef = r.definer AND 'search_path=""' = ANY(p.proconfig)
      AND (SELECT count(*) FROM pg_roles u WHERE u.rolname IN ('anon','authenticated','service_role')
        AND has_function_privilege(u.oid, p.oid, 'EXECUTE') = (u.rolname = r.ruolo)) = 3
      THEN 'PASS' ELSE 'FAIL' END,
    'Esecuzione riservata al ruolo ' || r.ruolo || '.'
  FROM routine r LEFT JOIN pg_proc p ON p.oid = to_regprocedure(r.firma)
  UNION ALL
  SELECT 'Resend e consegna', 'WARNING',
    'Verificare separatamente impostazioni Vercel, ricezione webhook firmati e collaudo con recapito istituzionale.'
)
SELECT controllo, esito, dettaglio FROM esiti
ORDER BY CASE esito WHEN 'FAIL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END, controllo;
