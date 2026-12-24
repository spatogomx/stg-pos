-- STG POS · Migración 40 (24-dic-2026): tasas reales de Zettle, sacadas de cobros reales de diciembre 2026
-- Tasa = comisión cobrada ÷ total, tal como la descuenta Zettle.
-- Contado 159.50/5,500 · 3 MSI 203.58/2,700 · 6 MSI 198.36/1,800 · 9 MSI 320.16/2,400 · 12 MSI 2,697/15,000
set search_path = public;

insert into pl_tasas (terminal, msi, tasa) values
 ('zettle', -1, 0.0290),
 ('zettle',  0, 0.0290),
 ('zettle',  3, 0.0754),
 ('zettle',  6, 0.1102),
 ('zettle',  9, 0.1334),
 ('zettle', 12, 0.1798)
on conflict (terminal, msi) do update set tasa = excluded.tasa;

select terminal, msi, round(tasa * 100, 2) as porcentaje from pl_tasas where terminal = 'zettle' order by msi;
