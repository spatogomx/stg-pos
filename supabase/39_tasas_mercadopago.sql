-- STG POS · Migración 39 (24-dic-2026): tasas reales de Mercado Pago Point (dic-2026), con IVA (×1.16)
-- Cobro al instante: crédito 0.80%, débito 0.75%. Ofrecer MSI suma: 3=3.56%, 6=5.84%, 9=8.11%, 12=11.02%, 18=14.00%, 24=22.20%.
set search_path = public;

-- msi = -1 es débito (antes débito usaba la tasa de contado de crédito)
insert into pl_tasas (terminal, msi, tasa) values
 ('mercadopago', -1, round(0.0075 * 1.16, 5)),
 ('mercadopago',  0, round(0.0080 * 1.16, 5)),
 ('mercadopago',  3, round((0.0080 + 0.0356) * 1.16, 5)),
 ('mercadopago',  6, round((0.0080 + 0.0584) * 1.16, 5)),
 ('mercadopago',  9, round((0.0080 + 0.0811) * 1.16, 5)),
 ('mercadopago', 12, round((0.0080 + 0.1102) * 1.16, 5)),
 ('mercadopago', 18, round((0.0080 + 0.1400) * 1.16, 5)),
 ('mercadopago', 24, round((0.0080 + 0.2220) * 1.16, 5))
on conflict (terminal, msi) do update set tasa = excluded.tasa;

-- El estado de resultados busca la tasa de débito (-1) y, si no hay, usa la de contado
do $$ declare d text; begin
  d := pg_get_functiondef('pl(date,date)'::regprocedure);
  execute replace(d, 'when pg.metodo = ''tarjeta_debito'' then 0 else pg.msi end', 'when pg.metodo = ''tarjeta_debito'' then -1 else pg.msi end');
end $$;

select terminal, msi, round(tasa * 100, 2) as porcentaje from pl_tasas where terminal = 'mercadopago' order by msi;
