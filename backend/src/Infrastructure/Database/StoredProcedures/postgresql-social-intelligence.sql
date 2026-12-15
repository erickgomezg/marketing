-- Social Intelligence page registry. Additive migration; does not collect external data.
CREATE TABLE IF NOT EXISTS public.si_tracked_page (
  page_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.business(business_id),
  social_platform_id integer NOT NULL REFERENCES public.social_platform(social_platform_id),
  page_type varchar(20) NOT NULL CHECK (page_type IN ('client','competitor')),
  page_name varchar(160) NOT NULL,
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


-- Historical public metadata snapshots. Metrics not exposed by the page remain NULL.
CREATE TABLE IF NOT EXISTS public.si_page_snapshot (
  snapshot_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES public.si_tracked_page(page_id) ON DELETE CASCADE,
  observed_at timestamptz NOT NULL DEFAULT now(),
  availability varchar(30) NOT NULL CHECK (availability IN ('available','access_required','unavailable','unsupported')),
  error_code varchar(80),
  http_status integer,
  page_title varchar(300),
  description text,
  image_url varchar(2048),
  canonical_url varchar(2048),
  follower_count bigint,
  metrics_availability jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_si_page_snapshot_history ON public.si_page_snapshot(page_id, observed_at DESC);
REVOKE ALL ON public.si_page_snapshot FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.usp_social_intelligence_capture_manage(
  p_accion varchar(30), p_user_id uuid, p_page_id uuid, p_payload jsonb
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE v_page record; v_snapshot_id uuid; v_role varchar(20);
BEGIN
  IF p_accion='due' THEN
    RETURN QUERY
      WITH due AS (
        SELECT page_id FROM public.si_tracked_page
        WHERE status IN ('PendingValidation','Active')
          AND (next_capture_at IS NULL OR next_capture_at <= now())
        ORDER BY coalesce(next_capture_at,created_at), created_at
        LIMIT greatest(1,least(coalesce((p_payload->>'limit')::integer,10),25))
        FOR UPDATE SKIP LOCKED
      ), claimed AS (
        UPDATE public.si_tracked_page p SET next_capture_at=now()+interval '5 minutes'
        FROM due WHERE p.page_id=due.page_id RETURNING p.page_id
      )
      SELECT jsonb_build_object('pageId',p.page_id,'canonicalUrl',p.canonical_url,
        'platform',sp.code,'captureIntervalMinutes',p.capture_interval_minutes)
      FROM claimed d JOIN public.si_tracked_page p ON p.page_id=d.page_id
      JOIN public.social_platform sp ON sp.social_platform_id=p.social_platform_id;
    RETURN;
  END IF;

  IF p_accion='save' THEN
    SELECT * INTO v_page FROM public.si_tracked_page WHERE page_id=p_page_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Page not found'; END IF;
    INSERT INTO public.si_page_snapshot(page_id,availability,error_code,http_status,page_title,
      description,image_url,canonical_url,follower_count,metrics_availability)
    VALUES(p_page_id,
      coalesce(p_payload->>'availability','unavailable'),
      p_payload->>'errorCode',
      nullif(p_payload->>'httpStatus','')::integer,
      left(p_payload->>'pageTitle',300),p_payload->>'description',
      p_payload->>'imageUrl',p_payload->>'canonicalUrl',
      nullif(p_payload->>'followerCount','')::bigint,
      coalesce(p_payload->'metricsAvailability','{}'::jsonb))
    RETURNING snapshot_id INTO v_snapshot_id;
    UPDATE public.si_tracked_page SET
      status=CASE p_payload->>'availability'
        WHEN 'available' THEN 'Active'
        WHEN 'access_required' THEN 'AccessRequired'
        WHEN 'unsupported' THEN 'Unavailable'
        ELSE 'PendingValidation' END,
      validation_error_code=p_payload->>'errorCode',
      last_capture_at=now(),
      next_capture_at=now()+make_interval(mins=>capture_interval_minutes),
      updated_at=now()
    WHERE page_id=p_page_id;
    RETURN NEXT jsonb_build_object('snapshotId',v_snapshot_id,'pageId',p_page_id);
    RETURN;
  END IF;

  IF p_accion='history' THEN
    SELECT role INTO v_role FROM public.app_user WHERE user_id=p_user_id AND is_active=true;
    IF v_role IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Active user required'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.si_tracked_page p
      WHERE p.page_id=p_page_id AND (
        v_role='Administrador' OR EXISTS (
          SELECT 1 FROM public.user_business_platform_permission perm
          WHERE perm.user_id=p_user_id AND perm.business_id=p.business_id
            AND perm.social_platform_id=p.social_platform_id AND perm.is_active=true
        )
      )
    ) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Page access denied'; END IF;
    RETURN QUERY SELECT jsonb_build_object(
      'snapshotId',s.snapshot_id,'observedAt',s.observed_at,'availability',s.availability,
      'errorCode',s.error_code,'httpStatus',s.http_status,'pageTitle',s.page_title,
      'description',s.description,'imageUrl',s.image_url,'canonicalUrl',s.canonical_url,
      'followerCount',s.follower_count,'metricsAvailability',s.metrics_availability)
      FROM public.si_page_snapshot s WHERE s.page_id=p_page_id
      ORDER BY s.observed_at DESC LIMIT 100;
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unsupported capture action';
END;
$$;
REVOKE ALL ON FUNCTION public.usp_social_intelligence_capture_manage(varchar,uuid,uuid,jsonb) FROM PUBLIC;


-- Social Intelligence commerce groups. Each commerce owns many tracked social URLs.
CREATE TABLE IF NOT EXISTS public.si_commerce (
  commerce_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.business(business_id),
  name varchar(160) NOT NULL,
  description varchar(500),
  status varchar(20) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
  created_by_user_id uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_si_commerce_business_name_active
  ON public.si_commerce(business_id, lower(name)) WHERE status='Active';
CREATE INDEX IF NOT EXISTS ix_si_commerce_business_status
  ON public.si_commerce(business_id,status,created_at DESC);
REVOKE ALL ON public.si_commerce FROM PUBLIC;


-- URL registry attached to a commerce. One URL has exactly one social platform.
CREATE TABLE IF NOT EXISTS public.si_commerce_page (
  commerce_page_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  commerce_id uuid NOT NULL REFERENCES public.si_commerce(commerce_id),
  social_platform_id integer NOT NULL REFERENCES public.social_platform(social_platform_id),
  submitted_url varchar(2048) NOT NULL,
  canonical_url varchar(2048) NOT NULL,
  normalized_handle varchar(120) NOT NULL,
  status varchar(30) NOT NULL DEFAULT 'PendingValidation'
    CHECK (status IN ('PendingValidation','Active','Paused','Unavailable','AccessRequired')),
  created_by_user_id uuid NOT NULL REFERENCES public.app_user(user_id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(commerce_id,social_platform_id,canonical_url)
);
ALTER TABLE public.si_commerce_page ADD COLUMN IF NOT EXISTS page_name varchar(160);
UPDATE public.si_commerce_page SET page_name=normalized_handle WHERE page_name IS NULL;
ALTER TABLE public.si_commerce_page ALTER COLUMN page_name SET NOT NULL;
CREATE INDEX IF NOT EXISTS ix_si_commerce_page_commerce
  ON public.si_commerce_page(commerce_id,created_at DESC);
REVOKE ALL ON public.si_commerce_page FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.usp_social_intelligence_commerce_manage(
  p_accion varchar(20), p_user_id uuid, p_commerce_id uuid, p_business_id uuid, p_payload jsonb
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE v_role varchar(20); v_name varchar(160); v_description varchar(500); v_result uuid;
BEGIN
  SELECT role INTO v_role FROM public.app_user
  WHERE user_id=p_user_id AND is_active=true;
  IF v_role IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Active user required'; END IF;

  IF p_accion='list' THEN
    IF p_business_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.business b WHERE b.business_id=p_business_id AND b.status='Active'
      AND (v_role='Administrador' OR EXISTS (
        SELECT 1 FROM public.user_business_platform_permission x
        WHERE x.user_id=p_user_id AND x.business_id=b.business_id AND x.is_active=true
      ))
    ) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Business access denied'; END IF;
    RETURN QUERY SELECT jsonb_build_object(
      'commerceId',c.commerce_id,'businessId',c.business_id,'name',c.name,
      'description',c.description,'status',c.status,'createdAt',c.created_at,'updatedAt',c.updated_at,
      'pageCount',(SELECT count(*) FROM public.si_commerce_page p WHERE p.commerce_id=c.commerce_id)
    ) FROM public.si_commerce c
    WHERE c.business_id=p_business_id
    ORDER BY c.status DESC,c.name;
    RETURN;
  END IF;

  IF v_role <> 'Administrador' THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Administrator role required';
  END IF;

  IF p_accion='create' THEN
    v_name:=nullif(btrim(p_payload->>'name'),'');
    v_description:=nullif(btrim(p_payload->>'description'),'');
    IF p_business_id IS NULL OR v_name IS NULL OR length(v_name)>160 OR length(v_description)>500 THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid commerce data';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM public.business WHERE business_id=p_business_id AND status='Active') THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Active business required';
    END IF;
    BEGIN
      INSERT INTO public.si_commerce(business_id,name,description,created_by_user_id)
      VALUES(p_business_id,v_name,v_description,p_user_id)
      RETURNING commerce_id INTO v_result;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='A commerce with this name already exists in this workspace';
    END;
    INSERT INTO public.audit_log(actor_user_id,action,details)
    VALUES(p_user_id,'social_intelligence.commerce_created',
      jsonb_build_object('commerceId',v_result,'businessId',p_business_id,'name',v_name)::text);
    RETURN QUERY SELECT jsonb_build_object('commerceId',commerce_id,'businessId',business_id,
      'name',name,'description',description,'status',status,'createdAt',created_at,'pageCount',0)
      FROM public.si_commerce WHERE commerce_id=v_result;
    RETURN;
  END IF;

  IF p_accion='update' THEN
    v_name:=nullif(btrim(p_payload->>'name'),'');
    v_description:=nullif(btrim(p_payload->>'description'),'');
    IF v_name IS NULL OR length(v_name)>160 OR length(v_description)>500 THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid commerce data';
    END IF;
    UPDATE public.si_commerce SET name=v_name,description=v_description,updated_at=now()
    WHERE commerce_id=p_commerce_id RETURNING commerce_id INTO v_result;
    IF v_result IS NULL THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Commerce not found'; END IF;
    INSERT INTO public.audit_log(actor_user_id,action,details)
    VALUES(p_user_id,'social_intelligence.commerce_updated',jsonb_build_object('commerceId',v_result)::text);
    RETURN QUERY SELECT jsonb_build_object('commerceId',commerce_id,'businessId',business_id,
      'name',name,'description',description,'status',status,'createdAt',created_at,'updatedAt',updated_at,
      'pageCount',(SELECT count(*) FROM public.si_commerce_page p WHERE p.commerce_id=si_commerce.commerce_id))
      FROM public.si_commerce WHERE commerce_id=v_result;
    RETURN;
  END IF;

  IF p_accion='deactivate' THEN
    UPDATE public.si_commerce SET status='Inactive',updated_at=now()
    WHERE commerce_id=p_commerce_id RETURNING commerce_id INTO v_result;
    IF v_result IS NULL THEN RAISE EXCEPTION USING ERRCODE='P0002',MESSAGE='Commerce not found'; END IF;
    INSERT INTO public.audit_log(actor_user_id,action,details)
    VALUES(p_user_id,'social_intelligence.commerce_deactivated',jsonb_build_object('commerceId',v_result)::text);
    RETURN NEXT jsonb_build_object('commerceId',v_result,'status','Inactive');
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unsupported commerce action';
END;
$$;
REVOKE ALL ON FUNCTION public.usp_social_intelligence_commerce_manage(varchar,uuid,uuid,uuid,jsonb) FROM PUBLIC;


-- Commerce fanpage registry. Registration stores the supplied URL and chosen network as-is;
-- no remote validation, crawling or profile lookup is performed at this stage.
CREATE OR REPLACE FUNCTION public.usp_social_intelligence_commerce_page_manage(
  p_accion varchar(20), p_user_id uuid, p_commerce_id uuid, p_page_id uuid, p_payload jsonb
) RETURNS SETOF jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp
AS $$
DECLARE
  v_role varchar(20);
  v_platform_id integer;
  v_platform_code varchar(30);
  v_page_id uuid;
  v_name varchar(160);
  v_url varchar(2048);
  v_commerce record;
BEGIN
  SELECT role INTO v_role FROM public.app_user
  WHERE user_id=p_user_id AND is_active=true;
  IF v_role IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Active user required'; END IF;

  IF p_accion='list' THEN
    SELECT * INTO v_commerce FROM public.si_commerce WHERE commerce_id=p_commerce_id AND status='Active';
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Active commerce required'; END IF;
    IF v_role <> 'Administrador' AND NOT EXISTS (
      SELECT 1 FROM public.user_business_platform_permission perm
      JOIN public.si_commerce_page allowed_page ON allowed_page.commerce_id=p_commerce_id
        AND allowed_page.social_platform_id=perm.social_platform_id
      WHERE perm.user_id=p_user_id AND perm.business_id=v_commerce.business_id AND perm.is_active=true
    ) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Commerce access denied'; END IF;
    RETURN QUERY
      SELECT jsonb_build_object(
        'pageId',p.commerce_page_id,'commerceId',p.commerce_id,'name',p.page_name,
        'url',p.submitted_url,'platform',sp.code,'platformName',sp.name,
        'status',p.status,'createdAt',p.created_at
      )
      FROM public.si_commerce_page p
      JOIN public.social_platform sp ON sp.social_platform_id=p.social_platform_id
      WHERE p.commerce_id=p_commerce_id
        AND (v_role='Administrador' OR EXISTS (
          SELECT 1 FROM public.user_business_platform_permission perm
          WHERE perm.user_id=p_user_id AND perm.business_id=v_commerce.business_id
            AND perm.social_platform_id=p.social_platform_id AND perm.is_active=true
        ))
      ORDER BY p.created_at DESC;
    RETURN;
  END IF;

  IF v_role <> 'Administrador' THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Administrator role required';
  END IF;

  IF p_accion='register' THEN
    SELECT * INTO v_commerce FROM public.si_commerce WHERE commerce_id=p_commerce_id AND status='Active';
    IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Active commerce required'; END IF;
    v_name:=nullif(btrim(p_payload->>'name'),'');
    v_url:=nullif(btrim(p_payload->>'url'),'');
    v_platform_code:=lower(coalesce(p_payload->>'platform',''));
    IF v_name IS NULL OR length(v_name)>160 OR v_url IS NULL OR length(v_url)>2048 THEN
      RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Name and URL are required';
    END IF;
    SELECT social_platform_id INTO v_platform_id
    FROM public.social_platform WHERE code=v_platform_code AND is_active=true
      AND v_platform_code IN ('facebook','instagram','tiktok');
    IF v_platform_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unsupported social platform'; END IF;

    INSERT INTO public.si_commerce_page(
      commerce_id,social_platform_id,page_name,submitted_url,canonical_url,
      normalized_handle,status,created_by_user_id
    ) VALUES (
      p_commerce_id,v_platform_id,v_name,v_url,v_url,v_name,'PendingValidation',p_user_id
    ) RETURNING commerce_page_id INTO v_page_id;

    INSERT INTO public.audit_log(actor_user_id,action,details)
    VALUES(p_user_id,'social_intelligence.fanpage_registered',
      jsonb_build_object('pageId',v_page_id,'commerceId',p_commerce_id,'platform',v_platform_code)::text);

    RETURN QUERY SELECT jsonb_build_object(
      'pageId',p.commerce_page_id,'commerceId',p.commerce_id,'name',p.page_name,
      'url',p.submitted_url,'platform',sp.code,'platformName',sp.name,
      'status',p.status,'createdAt',p.created_at
    ) FROM public.si_commerce_page p
    JOIN public.social_platform sp ON sp.social_platform_id=p.social_platform_id
    WHERE p.commerce_page_id=v_page_id;
    RETURN;
  END IF;
  RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Unsupported commerce page action';
END;
$$;
REVOKE ALL ON FUNCTION public.usp_social_intelligence_commerce_page_manage(varchar,uuid,uuid,uuid,jsonb) FROM PUBLIC;
