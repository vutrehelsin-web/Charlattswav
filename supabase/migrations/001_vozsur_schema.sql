-- Migración inicial de VozSur Studio para ejecutar vía Supabase MCP (apply_migration) o SQL Editor

create table if not exists public.cloned_voices (
  id text primary key,
  name text not null,
  role_title text not null,
  department text not null,
  region text not null,
  base_voice text not null check (base_voice in ('Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir')),
  style_prompt text not null,
  traits jsonb not null default '[]'::jsonb,
  sample_transcript text,
  sample_storage_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.generated_clips (
  id text primary key,
  mode text not null check (mode in ('single', 'dialogue', 'qa_batch')),
  voice_id text not null,
  voice_name text not null,
  title text not null,
  text_preview text not null,
  storage_path text not null,
  duration_sec numeric(8, 2) not null default 0,
  latency_ms integer not null default 0,
  model text not null default 'gemini-3.8-flash-tts',
  created_at timestamptz not null default now()
);

create index if not exists idx_generated_clips_created_at
  on public.generated_clips (created_at desc);

create index if not exists idx_cloned_voices_created_at
  on public.cloned_voices (created_at desc);

-- Seguridad: habilitar RLS sin políticas públicas; solo el servidor con service_role opera estas tablas
alter table public.cloned_voices enable row level security;
alter table public.generated_clips enable row level security;

-- Bucket privado para clips WAV y muestras de voz de referencia
insert into storage.buckets (id, name, public)
values ('vozsur-audio', 'vozsur-audio', false)
on conflict (id) do nothing;

-- Perfiles clonados iniciales de prueba
insert into public.cloned_voices (
  id, name, role_title, department, region, base_voice, style_prompt, traits, sample_transcript, created_at
)
values
  (
    'clone-qa-palermo',
    'Agustina (Clon QA · Palermo)',
    'Perfil Clonado de Prueba — Retención',
    'Retención y Fidelización',
    'Buenos Aires (Rioplatense)',
    'Kore',
    'Cloned test persona modeled on a soft-spoken 30-year-old female supervisor from Palermo. Intimate microphone proximity, calm de-escalation inflection, smooth Rioplatense voseo.',
    '["Perfil de prueba", "Desescalamiento", "Baja sibilancia"]'::jsonb,
    'Hola, quedate tranquilo que lo revisamos juntos ahora mismo para darte una solución.',
    '2026-02-10T14:30:00.000Z'
  ),
  (
    'clone-qa-ivr',
    'Micaela (Clon QA · IVR Bancario)',
    'Perfil Clonado de Prueba — IVR & Validación',
    'Atención al Cliente',
    'Buenos Aires (Rioplatense)',
    'Zephyr',
    'Cloned test persona modeled on an Argentine institutional IVR announcer. Neutral-warm tone, crisp enunciation of digits and menu options, studio clarity.',
    '["Perfil de prueba", "Lectura de dígitos", "IVR"]'::jsonb,
    'Bienvenido al centro de atención. Por favor, ingresá los ocho dígitos de tu DNI seguidos de numeral.',
    '2026-02-14T09:15:00.000Z'
  )
on conflict (id) do nothing;
