-- Migración 002: Soporte de personalidad, contexto, emociones, estado de ánimo y parámetros Chatterbox en perfiles clonados

alter table public.cloned_voices
  add column if not exists profile_config jsonb not null default '{}'::jsonb;
