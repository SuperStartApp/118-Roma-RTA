-- Eseguire l'intero script. Risultato aggregato, senza dati anagrafici o token.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';

WITH oggetti AS (
  SELECT to_regclass('public.pazienti') AS pazienti,
         to_regclass('roma_rta_private.tessere_progressivi') AS progressivi,
         to_regclass('roma_rta_private.tessere_config') AS config,
         to_regclass('supabase_migrations.schema_migrations') AS registro
), funzioni_attese(canale, firma) AS (
  VALUES ('Numerazione', 'roma_rta_private.numerazione_tessera()'),
         ('Creazione link WhatsApp', 'public.roma_rta_condividi_tessera(uuid,text)'),
         ('Lettura WhatsApp', 'public.roma_rta_leggi_tessera(text)'),
         ('Lettura email', 'public.roma_rta_leggi_tessera_email(text)')
), funzioni AS (
  SELECT f.*, p.oid, p.prosecdef, p.proconfig,
    pg_get_function_result(p.oid) AS risultato,
    p.proargnames @> ARRAY['codice_fiscale']::text[] AS espone_cf,
    p.proargnames @> ARRAY['p_hash','nome','cognome','numero','anno','emissione','scadenza']::text[] AS contratto_lettura,
    CASE WHEN p.oid IS NOT NULL THEN has_function_privilege('anon', p.oid, 'EXECUTE') END AS anon,
    CASE WHEN p.oid IS NOT NULL THEN has_function_privilege('authenticated', p.oid, 'EXECUTE') END AS autenticato,
    CASE WHEN p.oid IS NOT NULL THEN has_function_privilege('service_role', p.oid, 'EXECUTE') END AS servizio,
    EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
            WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS pubblico
  FROM funzioni_attese f LEFT JOIN pg_proc p ON p.oid = to_regprocedure(f.firma)
), migrazione AS (
  SELECT CASE WHEN registro IS NOT NULL THEN
    (xpath('//esito/text()', query_to_xml(
      'SELECT EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version = ''20261203000100'')::text AS esito',
      false, false, '')))[1]::text::boolean END AS registrata
  FROM oggetti
), controlli AS (
  SELECT 1 AS ordine, 'Trigger di numerazione' AS controllo,
    CASE WHEN t.oid IS NOT NULL AND t.tgenabled IN ('O','A')
      AND t.tgfoid = to_regprocedure('roma_rta_private.numerazione_tessera()')
      AND (t.tgtype & 23) = 23
      AND (SELECT count(*) FROM pg_attribute a WHERE a.attrelid = t.tgrelid
           AND a.attnum = ANY(t.tgattr) AND a.attname IN ('numero_tessera','anno_tessera')) = 2
      THEN 'PASS' ELSE 'FAIL' END AS esito,
    jsonb_build_object('abilitazione',t.tgenabled,'definizione',pg_get_triggerdef(t.oid)) AS dettaglio
  FROM oggetti o LEFT JOIN pg_trigger t ON t.tgrelid = o.pazienti
    AND t.tgname = 'roma_rta_numerazione_tessera' AND NOT t.tgisinternal
  UNION ALL
  SELECT 2, canale,
    CASE WHEN oid IS NULL OR pubblico OR anon OR NOT prosecdef THEN 'FAIL'
      WHEN canale LIKE 'Lettura%' AND (autenticato OR NOT servizio OR contratto_lettura IS NOT TRUE) THEN 'FAIL'
      WHEN canale = 'Numerazione' AND (autenticato OR servizio) THEN 'FAIL'
      WHEN canale = 'Creazione link WhatsApp' AND (NOT autenticato OR servizio) THEN 'FAIL'
      WHEN canale LIKE 'Lettura%' AND espone_cf IS NOT TRUE THEN 'WARNING' ELSE 'PASS' END,
    jsonb_build_object('firma',firma,'risultato',risultato,'codice_fiscale',espone_cf,
      'security_definer',prosecdef,'configurazione',proconfig,
      'execute_public',pubblico,'execute_anon',anon,'execute_authenticated',autenticato,'execute_service_role',servizio)
  FROM funzioni
  UNION ALL
  SELECT 3, 'Migrazione 20261203000100',
    CASE WHEN NOT (SELECT bool_and(espone_cf IS TRUE) FROM funzioni WHERE canale LIKE 'Lettura%')
      THEN CASE WHEN registrata THEN 'FAIL' ELSE 'WARNING' END
      WHEN registrata IS TRUE THEN 'PASS' ELSE 'WARNING' END,
    jsonb_build_object('registrata',registrata,'rpc_con_codice_fiscale',
      (SELECT count(*) FROM funzioni WHERE canale LIKE 'Lettura%' AND espone_cf IS TRUE))
  FROM migrazione
  UNION ALL
  SELECT 3, 'Prerequisiti SQL codice fiscale',
    CASE WHEN NOT c.colonna OR c.rpc_presenti <> 2 OR c.dipendenze > 0 THEN 'FAIL' ELSE 'PASS' END,
    jsonb_build_object('colonna_pazienti',c.colonna,'rpc_presenti',c.rpc_presenti,
      'dipendenze_ddl',c.dipendenze)
  FROM (
    SELECT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = o.pazienti AND a.attname = 'codice_fiscale'
                    AND a.attnum > 0 AND NOT a.attisdropped) AS colonna,
      (SELECT count(oid) FROM funzioni WHERE canale LIKE 'Lettura%') AS rpc_presenti,
      (SELECT count(*) FROM funzioni f JOIN pg_depend d
        ON ((d.refclassid = 'pg_proc'::regclass AND d.refobjid = f.oid AND d.deptype = 'n')
         OR (d.classid = 'pg_proc'::regclass AND d.objid = f.oid AND d.deptype = 'e'))
        WHERE f.canale LIKE 'Lettura%') AS dipendenze
    FROM oggetti o
  ) c
  UNION ALL
  SELECT 4, 'Contatori e coerenza',
    CASE WHEN o.pazienti IS NULL OR o.progressivi IS NULL OR o.config IS NULL THEN 'FAIL' ELSE 'INFO' END,
    CASE WHEN o.pazienti IS NOT NULL AND o.progressivi IS NOT NULL AND o.config IS NOT NULL THEN
      (xpath('//risultato/text()', query_to_xml($q$
        WITH assegnati AS (
          SELECT anno_tessera AS anno, numero_tessera AS numero, count(*) AS occorrenze
          FROM public.pazienti WHERE numero_tessera > 0 GROUP BY 1,2
        ), annuali AS (
          SELECT anno, max(numero) AS massimo, sum(occorrenze) AS emesse,
            count(*) FILTER (WHERE occorrenze > 1) AS numeri_duplicati
          FROM assegnati WHERE anno IS NOT NULL GROUP BY anno
        )
        SELECT jsonb_build_object(
          'config', (SELECT to_jsonb(c) FROM roma_rta_private.tessere_config c WHERE unico),
          'assegnate_senza_anno', (SELECT coalesce(sum(occorrenze),0) FROM assegnati WHERE anno IS NULL),
          'richieste_zero_residue', (SELECT count(*) FROM public.pazienti WHERE numero_tessera=0),
          'anni', coalesce((SELECT jsonb_agg(jsonb_build_object(
            'anno',coalesce(a.anno,p.anno),'prossimo',p.prossimo,'massimo_assegnato',a.massimo,
            'emesse',coalesce(a.emesse,0),'numeri_duplicati',coalesce(a.numeri_duplicati,0),
            'prossimo_non_supera_massimo',p.prossimo <= a.massimo,
            'prossimo_occupato',EXISTS (SELECT 1 FROM assegnati x WHERE x.numero=p.prossimo
              AND (x.anno=p.anno OR x.anno IS NULL)),
            'prossimo_entra_nel_limite',p.prossimo <= 99999
          ) ORDER BY coalesce(a.anno,p.anno)) FROM annuali a FULL JOIN roma_rta_private.tessere_progressivi p USING (anno)), '[]'::jsonb)
        ) AS risultato
      $q$, false, false, '')))[1]::text::jsonb END
  FROM oggetti o
  UNION ALL
  SELECT 5, 'Lock rilevanti', 'INFO',
    coalesce(jsonb_agg(jsonb_build_object('pid',l.pid,'relazione',l.relation::regclass::text,
      'modo',l.mode,'concesso',l.granted,'bloccanti',pg_blocking_pids(l.pid))) FILTER (WHERE l.pid IS NOT NULL), '[]'::jsonb)
  FROM oggetti o LEFT JOIN pg_locks l ON
    (l.relation IN (o.pazienti,o.progressivi,o.config,to_regclass('roma_rta_private.tessere_condivisioni'),
      to_regclass('public.roma_rta_comunicazioni_email'))
     OR (l.locktype = 'transactionid' AND NOT l.granted AND EXISTS (
       SELECT 1 FROM pg_locks r WHERE r.pid = l.pid AND r.relation IN (o.pazienti,o.progressivi,o.config))))
    AND l.pid <> pg_backend_pid()
)
SELECT controllo, esito, dettaglio FROM controlli ORDER BY ordine, controllo;

COMMIT;
