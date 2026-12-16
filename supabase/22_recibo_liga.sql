-- 16-dic-2026: liga única del recibo para mandarla al cliente por WhatsApp o SMS
alter table ventas add column if not exists token uuid default gen_random_uuid();
update ventas set token = gen_random_uuid() where token is null;
create unique index if not exists ventas_token on ventas (token);
