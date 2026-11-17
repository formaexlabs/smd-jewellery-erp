-- Exposed REST functions for the owner-only admin website.
-- Only Supabase service_role may call these functions; NEVER publish this
-- role's secret to the browser or a desktop binary.
-- Every function is SECURITY DEFINER inside one transaction with explicit
-- search_path and qualified erp_control references.
BEGIN;

CREATE OR REPLACE FUNCTION public.erp_portal_clients()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog AS $$
    SELECT coalesce(jsonb_agg(
        jsonb_build_object(
            'id', j.id,
            'email', j.approved_email,
            'business_name', j.trading_name,
            'display_name', b.display_name,
            'primary_hex', b.primary_hex,
            'accent_hex', b.accent_hex,
            'status', l.status,
            'term', l.subscription_term,
            'expires_at', l.expires_at,
            'renewed_at', l.last_renewed_at,
            'created_at', j.created_at
        ) ORDER BY j.created_at DESC
    ), '[]'::jsonb)
    FROM erp_control.jewellers AS j
    JOIN erp_control.licenses AS l ON l.jeweller_id = j.id
    JOIN erp_control.branding AS b ON b.jeweller_id = j.id
$$;

CREATE OR REPLACE FUNCTION public.erp_portal_approve(
    p_email text, p_business_name text, p_brand_name text,
    p_term text, p_receipt text, p_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
SET TimeZone = 'UTC' AS $$
DECLARE
    v_id uuid;
    v_grant record;
BEGIN
    v_id := erp_control.admin_approve_jeweller(
        p_email, p_business_name, nullif(btrim(p_brand_name), '')
    );
    SELECT * INTO v_grant FROM erp_control.admin_apply_subscription(
        p_email, p_term, p_receipt, p_amount, 'Initial manual activation'
    );
    IF v_id IS DISTINCT FROM v_grant.jeweller_id THEN
        RAISE EXCEPTION 'Unexpected licence binding mismatch';
    END IF;
    RETURN jsonb_build_object(
        'id', v_id, 'term', v_grant.selected_term,
        'expires_at', v_grant.renewed_until
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_portal_renew(
    p_email text, p_term text, p_receipt text,
    p_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
SET TimeZone = 'UTC' AS $$
DECLARE
    v_grant record;
BEGIN
    SELECT * INTO v_grant FROM erp_control.admin_apply_subscription(
        p_email, p_term, p_receipt, p_amount, 'Manual cash renewal'
    );
    RETURN jsonb_build_object(
        'id', v_grant.jeweller_id, 'term', v_grant.selected_term,
        'expires_at', v_grant.renewed_until
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_portal_brand(
    p_email text, p_display_name text,
    p_primary_hex text, p_accent_hex text
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog AS $$
DECLARE
    v_jeweller uuid;
BEGIN
    IF p_display_name IS NULL OR length(btrim(p_display_name)) NOT BETWEEN 1 AND 160 THEN
        RAISE EXCEPTION 'Invalid brand name';
    END IF;
    IF p_primary_hex IS NULL OR p_primary_hex !~ '^#[0-9A-Fa-f]{6}$'
       OR p_accent_hex IS NULL OR p_accent_hex !~ '^#[0-9A-Fa-f]{6}$' THEN
        RAISE EXCEPTION 'Invalid brand colour';
    END IF;

    SELECT id INTO v_jeweller FROM erp_control.jewellers
        WHERE approved_email = lower(btrim(p_email));
    IF v_jeweller IS NULL THEN RAISE EXCEPTION 'Unknown customer'; END IF;

    UPDATE erp_control.branding
    SET display_name = btrim(p_display_name),
        primary_hex = p_primary_hex, accent_hex = p_accent_hex,
        updated_at = now()
    WHERE jeweller_id = v_jeweller;
    RETURN FOUND;
END;
$$;

-- By default PostgreSQL grants EXECUTE on newly created routines to PUBLIC.
-- Revoke and narrowly regrant in the SAME transaction, so clients never
-- observe a callable privileged endpoint in between.
REVOKE ALL ON FUNCTION public.erp_portal_clients()
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_portal_approve(text,text,text,text,text,numeric)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_portal_renew(text,text,text,numeric)
    FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_portal_brand(text,text,text,text)
    FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.erp_portal_clients() TO service_role;
GRANT EXECUTE ON FUNCTION public.erp_portal_approve(text,text,text,text,text,numeric)
    TO service_role;
GRANT EXECUTE ON FUNCTION public.erp_portal_renew(text,text,text,numeric)
    TO service_role;
GRANT EXECUTE ON FUNCTION public.erp_portal_brand(text,text,text,text)
    TO service_role;
COMMIT;
