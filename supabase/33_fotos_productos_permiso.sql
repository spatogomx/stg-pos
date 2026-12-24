-- STG POS · Migración 33 (24-dic-2026): permitir subir/reemplazar fotos de productos
-- Al subir con "reemplazar si existe", Supabase necesita también permiso de lectura sobre el bucket.
drop policy if exists "fotos productos ver" on storage.objects;
create policy "fotos productos ver" on storage.objects for select to authenticated using (bucket_id = 'productos');
