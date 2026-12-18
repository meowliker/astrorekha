begin;
do $$
declare cfg public.bundle_price_test_config%rowtype; original jsonb; updated jsonb; affected int;
begin
 select * into strict cfg from public.bundle_price_test_config where id='bundle-prices-729-999-1769-v1' for update;
 if cfg.status='completed' then raise exception 'Already completed; inspect before retry'; end if;
 if cfg.status <> 'active' or cfg.b_percent <> 100 then raise exception 'Test configuration changed'; end if;
 select value into strict original from public.settings where key='pricing' for update;
 if (select count(*) from jsonb_array_elements(original->'bundles') b where b->>'id' in ('palm-reading','palm-birth','palm-birth-sketch') and b->>'active'='true') <> 3 then raise exception 'Bundle catalog does not match'; end if;
 if (select jsonb_object_agg(b->>'id',(b->>'displayPrice')::numeric) from jsonb_array_elements(original->'bundles') b where b->>'id' in ('palm-reading','palm-birth','palm-birth-sketch')) <> '{"palm-reading":559,"palm-birth":839,"palm-birth-sketch":1599}'::jsonb then raise exception 'Standard prices changed'; end if;
 select jsonb_set(original,'{bundles}',jsonb_agg(case b->>'id'
 when 'palm-reading' then b || '{"price":729,"displayPrice":729,"discount":""}'::jsonb
 when 'palm-birth' then b || '{"price":999,"displayPrice":999,"discount":"17% OFF"}'::jsonb
 when 'palm-birth-sketch' then b || '{"price":1769,"displayPrice":1769,"discount":"45% OFF"}'::jsonb
 else b end order by ord)) into updated from jsonb_array_elements(original->'bundles') with ordinality as t(b,ord);
 update public.settings set value=updated,updated_at=now() where key='pricing';
 get diagnostics affected=row_count; if affected<>1 then raise exception 'Pricing update failed'; end if;
 update public.bundle_price_test_config set status='completed',winner='B',completed_at=now(),updated_at=now(),original_prices=(select jsonb_object_agg(b->>'id',(b->>'displayPrice')::numeric) from jsonb_array_elements(original->'bundles') b where b->>'id' in ('palm-reading','palm-birth','palm-birth-sketch')) where id=cfg.id;
end $$;
commit;
