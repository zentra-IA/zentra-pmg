-- Amigo Secreto de Natal 2026 | tabelas independentes da PMG
-- Execute SOMENTE no Supabase SQL Editor do banco usado pelo Zentra PMG.
-- Idempotente: não apaga nem redefine sorteios existentes.
-- O aplicativo acessa essas tabelas apenas pelo servidor Next.js via Prisma.

BEGIN;

CREATE TABLE IF NOT EXISTS public.natal_2026_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  display_name text NOT NULL,
  password_hash text,
  fail_count integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  recipient_id uuid UNIQUE REFERENCES public.natal_2026_people(id),
  revealed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT natal_2026_no_self CHECK (recipient_id IS NULL OR recipient_id <> id)
);

CREATE TABLE IF NOT EXISTS public.natal_2026_wishes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES public.natal_2026_people(id) ON DELETE CASCADE,
  sort_order integer NOT NULL CHECK (sort_order BETWEEN 0 AND 9),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  details text,
  product_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (person_id, sort_order)
);

CREATE TABLE IF NOT EXISTS public.natal_2026_sessions (
  token_hash char(64) PRIMARY KEY,
  person_id uuid NOT NULL REFERENCES public.natal_2026_people(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS natal_2026_sessions_person_idx ON public.natal_2026_sessions(person_id);
CREATE INDEX IF NOT EXISTS natal_2026_sessions_expire_idx ON public.natal_2026_sessions(expires_at);
CREATE INDEX IF NOT EXISTS natal_2026_wishes_person_idx ON public.natal_2026_wishes(person_id, sort_order);

INSERT INTO public.natal_2026_people (slug, display_name) VALUES
 ('marcelo', 'Marcelo'),
 ('monize', 'Monize'),
 ('jhonatan', 'Jhonatan'),
 ('gregory', 'Gregory'),
 ('julia', 'Júlia'),
 ('zoe', 'Zoe'),
 ('zyan', 'Zyan')
ON CONFLICT (slug) DO NOTHING;

-- Supabase: não expor senhas, sessões, desejos ou resultados pela API pública.
-- Sem políticas RLS: anon/authenticated não conseguem consultar diretamente.
ALTER TABLE public.natal_2026_people ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.natal_2026_wishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.natal_2026_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.natal_2026_people FROM anon, authenticated;
REVOKE ALL ON public.natal_2026_wishes FROM anon, authenticated;
REVOKE ALL ON public.natal_2026_sessions FROM anon, authenticated;

COMMIT;

-- Verificação opcional:
-- SELECT slug, display_name, (password_hash IS NOT NULL) AS senha_preparada
-- FROM public.natal_2026_people ORDER BY display_name;
