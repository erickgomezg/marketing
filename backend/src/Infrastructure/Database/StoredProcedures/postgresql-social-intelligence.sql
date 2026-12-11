-- Social Intelligence page registry. Additive migration; does not collect external data.
CREATE TABLE IF NOT EXISTS public.si_tracked_page (
  page_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.business(business_id),
  social_platform_id integer NOT NULL REFERENCES public.social_platform(social_platform_id),
  page_type varchar(20) NOT NULL CHECK (page_type IN ('client','competitor')),
  submitted_url varchar(2048) NOT NULL,
  canonical_url varchar(2048) NOT NULL,
  normalized_handle varchar(120) NOT NULL,
  display_name varchar(200) NOT NULL,
  status varchar(30) NOT NULL DEFAULT 'PendingValidation'
    CHECK (status IN ('PendingValidation','Active','Paused','Unavailable','AccessRequired')),
  capture_interval_minutes integer NOT NULL DEFAULT 1440
    CHECK (capture_interval_minutes BETWEEN 60 AND 10080),
  last_capture_at timestamptz,
  next_capture_at timestamptz,
  validation_error_code varchar(80),
  created_by_user_id uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, social_platform_id, canonical_url)
);
CREATE INDEX IF NOT EXISTS ix_si_tracked_page_business_status
  ON public.si_tracked_page(business_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_si_tracked_page_due_capture
  ON public.si_tracked_page(next_capture_at) WHERE status='Active';

REVOKE ALL ON public.si_tracked_page FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.usp_social_intelligence_page_manage(
  p_accion varchar(30),
  p_user_id uuid,
  p_business_id uuid,
  p_page_id uuid,
  p_payload jsonb
) RETURNS SETOF jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role varchar(20);
  v_platform_id integer;
  v_platform_code varchar(30);
  v_page_type varchar(20);
  v_url varchar(2048);
  v_handle varchar(120);
  v_capture_interval integer;
  v_page_id uuid;
BEGIN
  SELECT role INTO v_role
  FROM public.app_user
  WHERE user_id=p_user_id AND is_active=true;

  IF v_role IS NULL THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Active user required';
  END IF;

  IF p_accion='list' THEN
    IF p_business_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Business is required';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.business
      WHERE business_id=p_business_id AND status='Active'
    ) THEN
      RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Business is unavailable';
    END IF;
    IF v_role <> 'Administrador' AND NOT EXISTS (
      SELECT 1 FROM public.user_business_platform_permission
      WHERE user_id=p_user_id AND business_id=p_business_id AND is_active=true
    ) THEN
      RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='User has no access to this business';
    END IF;
    RETURN QUERY
    SELECT jsonb_build_object(
      'pageId', p.page_id,
      'businessId', p.business_id,
      'platform', sp.code,
      'platformName', sp.name,
      'pageType', p.page_type,
      'submittedUrl', p.submitted_url,
      'canonicalUrl', p.canonical_url,
      'handle', p.normalized_handle,
      'displayName', p.display_name,
      'status', p.status,
      'captureIntervalMinutes', p.capture_interval_minutes,
      'lastCaptureAt', p.last_capture_at,
      'nextCaptureAt', p.next_capture_at,
      'createdAt', p.created_at
    )
    FROM public.si_tracked_page p
    JOIN public.social_platform sp ON sp.social_platform_id=p.social_platform_id
    WHERE p.business_id=p_business_id
      AND (
        v_role='Administrador'
        OR EXISTS (
          SELECT 1
          FROM public.user_business_platform_permission permission
          WHERE permission.user_id=p_user_id
            AND permission.business_id=p.business_id
            AND permission.social_platform_id=p.social_platform_id
            AND permission.is_active=true
        )
      )
    ORDER BY p.created_at DESC;
    RETURN;
  END IF;

  IF p_accion='register' THEN
    IF v_role <> 'Administrador' THEN
      RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Administrator role required';
    END IF;
    IF p_business_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.business
      WHERE business_id=p_business_id AND status='Active'
    ) THEN
      RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Active business required';
    END IF;

    v_platform_code := lower(coalesce(p_payload->>'platform',''));
    v_page_type := lower(coalesce(p_payload->>'pageType',''));
    v_url := nullif(p_payload->>'canonicalUrl','');
    v_handle := nullif(p_payload->>'handle','');
    v_capture_interval := coalesce(nullif(p_payload->>'captureIntervalMinutes','')::integer,1440);

    IF v_page_type IS NULL OR v_page_type NOT IN ('client','competitor')
       OR v_url IS NULL OR length(v_url)>2048
       OR v_handle IS NULL OR length(v_handle)>120
       OR v_capture_interval NOT BETWEEN 60 AND 10080
       OR (v_platform_code='facebook' AND v_url NOT LIKE 'https://www.facebook.com/%')
       OR (v_platform_code='instagram' AND v_url NOT LIKE 'https://www.instagram.com/%')
       OR (v_platform_code='tiktok' AND v_url NOT LIKE 'https://www.tiktok.com/@%') THEN
      RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Invalid page registration payload';
    END IF;

    SELECT social_platform_id INTO v_platform_id
    FROM public.social_platform
    WHERE code=v_platform_code AND is_active=true
      AND v_platform_code IN ('facebook','instagram','tiktok');

    IF v_platform_id IS NULL THEN
      RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Unsupported social platform';
    END IF;

    SELECT page_id INTO v_page_id
    FROM public.si_tracked_page
    WHERE business_id=p_business_id
      AND social_platform_id=v_platform_id
      AND canonical_url=v_url;

    IF v_page_id IS NOT NULL THEN
      RETURN NEXT jsonb_build_object(
        'status','duplicate',
        'pageId',v_page_id,
        'platform',v_platform_code,
        'canonicalUrl',v_url
      );
      RETURN;
    END IF;

    BEGIN
      INSERT INTO public.si_tracked_page(
        business_id,social_platform_id,page_type,submitted_url,canonical_url,
        normalized_handle,display_name,status,capture_interval_minutes,created_by_user_id
      ) VALUES (
        p_business_id,v_platform_id,v_page_type,
        coalesce(nullif(p_payload->>'submittedUrl',''),v_url),
        v_url,v_handle,
        coalesce(nullif(p_payload->>'displayName',''),v_handle),
        'PendingValidation',v_capture_interval,p_user_id
      )
      RETURNING page_id INTO v_page_id;
    EXCEPTION WHEN unique_violation THEN
      SELECT page_id INTO v_page_id
      FROM public.si_tracked_page
      WHERE business_id=p_business_id
        AND social_platform_id=v_platform_id
        AND canonical_url=v_url;
      RETURN NEXT jsonb_build_object(
        'status','duplicate',
        'pageId',v_page_id,
        'platform',v_platform_code,
        'canonicalUrl',v_url
      );
      RETURN;
    END;

    INSERT INTO public.audit_log(actor_user_id,action,details)
    VALUES (
      p_user_id,
      'social_intelligence.page_registered',
      jsonb_build_object('pageId',v_page_id,'businessId',p_business_id,'platform',v_platform_code,'pageType',v_page_type)::text
    );

    RETURN NEXT jsonb_build_object(
      'status','registered',
      'pageId',v_page_id,
      'platform',v_platform_code,
      'pageType',v_page_type,
      'canonicalUrl',v_url,
      'pageStatus','PendingValidation'
    );
    RETURN;
  END IF;

  RAISE EXCEPTION USING ERRCODE='22023', MESSAGE='Unsupported page action';
END;
$$;

REVOKE ALL ON FUNCTION public.usp_social_intelligence_page_manage(varchar,uuid,uuid,uuid,jsonb) FROM PUBLIC;
