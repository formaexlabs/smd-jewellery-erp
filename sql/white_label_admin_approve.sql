-- Optional administrator provisioning helper for the existing private
-- erp_control schema. Customer access is never granted by provisioning alone.
BEGIN;

CREATE OR REPLACE FUNCTION erp_control.admin_approve_jeweller(
    p_email text,
    p_trading_name text,
    p_display_name text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE
    v_email text := lower(btrim(p_email));
    v_name text := btrim(p_trading_name);
    v_display text;
    v_id uuid;
BEGIN
    IF v_email IS NULL
       OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       OR length(v_email) > 254 THEN
        RAISE EXCEPTION 'Invalid approved email';
    END IF;
    IF v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 160 THEN
        RAISE EXCEPTION 'Jeweller name must contain 1-160 characters';
    END IF;
    v_display := coalesce(nullif(btrim(p_display_name), ''), v_name);
    IF length(v_display) > 160 THEN
        RAISE EXCEPTION 'Display name must contain 1-160 characters';
    END IF;

    INSERT INTO erp_control.jewellers(trading_name, approved_email)
    VALUES (v_name, v_email)
    RETURNING id INTO v_id;

    INSERT INTO erp_control.licenses(jeweller_id, status, expires_at)
    VALUES (v_id, 'PENDING', now());

    INSERT INTO erp_control.branding(jeweller_id, display_name)
    VALUES (v_id, v_display);

    RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION erp_control.admin_approve_jeweller(text,text,text)
FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
