-- Create paper_types table
CREATE TABLE public.paper_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate names (case-insensitive)
CREATE UNIQUE INDEX paper_types_name_unique
ON public.paper_types (LOWER(name));

-- Enable RLS
ALTER TABLE public.paper_types ENABLE ROW LEVEL SECURITY;

-- Seed existing paper types
INSERT INTO public.paper_types (name)
VALUES
    ('สติกเกอร์ RONDA PG-88G (ไม่เหนียว)'),
    ('สติกเกอร์ MCL-AG-LP K-TAK (เหนียว)'),
    ('130 แกรม'),
    ('200 แกรม'),
    ('300 แกรม'),
    ('350 แกรม'),
    ('สติกเกอร์ PP')
ON CONFLICT DO NOTHING;