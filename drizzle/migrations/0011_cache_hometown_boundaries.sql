CREATE TABLE public.city_boundary_cache (label text PRIMARY KEY, geometry jsonb, updated_at timestamptz NOT NULL DEFAULT now());
GRANT ALL ON public.city_boundary_cache TO service_role;
ALTER TABLE public.city_boundary_cache ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Service role manages city boundary cache" ON public.city_boundary_cache FOR ALL TO service_role USING (true) WITH CHECK (true);