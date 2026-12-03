BEGIN;

DROP FUNCTION public.roma_rta_leggi_tessera(text);
CREATE FUNCTION public.roma_rta_leggi_tessera(p_hash text)
RETURNS TABLE(nome text, cognome text, numero text, anno integer, emissione date, scadenza date, codice_fiscale text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.nome::text, p.cognome::text, c.numero, c.anno,
    p.data_tesseramento::date, make_date(c.anno, 12, 31), NULLIF(btrim(p.codice_fiscale::text), '')
  FROM roma_rta_private.tessere_condivisioni c JOIN public.pazienti p ON p.id = c.paziente_id
  WHERE c.token_hash = p_hash AND c.revocato_il IS NULL AND c.scade_il > statement_timestamp()
    AND p.numero_tessera::text = c.numero AND p.anno_tessera = c.anno
    AND statement_timestamp() < make_timestamptz(c.anno + 1, 1, 1, 0, 0, 0, 'Europe/Rome');
$$;
REVOKE ALL ON FUNCTION public.roma_rta_leggi_tessera(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.roma_rta_leggi_tessera(text) TO service_role;

DROP FUNCTION public.roma_rta_leggi_tessera_email(text);
CREATE FUNCTION public.roma_rta_leggi_tessera_email(p_hash text)
RETURNS TABLE(nome text, cognome text, numero text, anno integer, emissione date, scadenza date, codice_fiscale text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.nome::text, p.cognome::text, p.numero_tessera::text, p.anno_tessera,
         p.data_tesseramento::date, make_date(p.anno_tessera,12,31), NULLIF(btrim(p.codice_fiscale::text), '')
  FROM public.roma_rta_comunicazioni_email c JOIN public.pazienti p ON p.id = c.riferimento
  WHERE c.tipo = 'tessera' AND c.token_hash = p_hash AND c.revocato_il IS NULL
    AND c.scade_il > statement_timestamp()
    AND c.versione = concat(p.anno_tessera, '/', p.numero_tessera)
    AND p.anno_tessera >= extract(year from timezone('Europe/Rome', statement_timestamp()));
$$;
REVOKE ALL ON FUNCTION public.roma_rta_leggi_tessera_email(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.roma_rta_leggi_tessera_email(text) TO service_role;

COMMIT;
