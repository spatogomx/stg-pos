// Base de pruebas: levanta un Postgres en memoria y corre TODAS las migraciones de supabase/ en orden.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";

const DIR = path.join(import.meta.dirname, "..", "supabase");
const orden = () => ["schema.sql", ...fs.readdirSync(DIR).filter((f) => /^\d+_.*\.sql$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b))];

// Lo que Supabase ya trae hecho y las migraciones dan por existente
const SUPABASE = `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema extensions; create schema storage; create schema cron; create schema net;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, updated_at timestamptz, created_at timestamptz default now(), raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('prueba.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('session_id', nullif(current_setting('prueba.sesion', true), '')) $$;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create table cron.job (jobid serial, jobname text, schedule text, command text);
create function cron.schedule(a text, b text, c text) returns int language sql as $$ insert into cron.job(jobname,schedule,command) values(a,b,c) returning jobid $$;
create function cron.unschedule(a int) returns boolean language sql as $$ delete from cron.job where jobid=a; select true $$;
create function cron.unschedule(a text) returns boolean language sql as $$ delete from cron.job where jobname=a; select true $$;
create publication supabase_realtime;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export async function crearBase({ hasta = Infinity, verbose = false } = {}) {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SUPABASE);
  await db.exec("create extension if not exists pgcrypto schema extensions; set search_path = public, extensions;");
  const fallas = [];
  for (const f of orden()) {
    if (parseInt(f) > hasta) continue;
    const sql = fs.readFileSync(path.join(DIR, f), "utf8").replace(/create extension[^;]*;/gi, "");
    try { await db.exec(sql); } catch (e) { fallas.push(`${f}: ${e.message}`); if (verbose) console.log("FALLA", f, e.message); await db.exec("rollback").catch(() => {}); }
    await db.exec("set search_path = public, extensions;");
  }
  return { db, fallas };
}
