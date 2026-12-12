-- RETURNi: performance indexes. Safe to run again. Changes no data and no behaviour.
-- Each index matches a lookup the app already does on every sale or screen load.
-- Plain "create index" briefly blocks writes on that table; run it at a quiet time on a big database.

begin;

-- Reverse / earn lookups per receipt (Recent Transactions, Gold Drop, receipts)
create index if not exists idx_ledger_receipt
  on public.backpay_ledger (receipt_id) where receipt_id is not null;
-- BackPay balance for one customer at one business (every sale, every customer row)
create index if not exists idx_ledger_merchant_customer
  on public.backpay_ledger (merchant_id, customer_id, created_at);
-- Customer history at one business (repeat-customer checks, segments, promotions)
create index if not exists idx_receipts_merchant_customer
  on public.receipts (merchant_id, customer_id, purchased_at);
-- Redemptions per receipt and per business
create index if not exists idx_redemptions_receipt
  on public.redemptions (receipt_id) where receipt_id is not null;
create index if not exists idx_redemptions_merchant_status
  on public.redemptions (merchant_id, status, created_at desc);
create index if not exists idx_redemptions_offer_status
  on public.redemptions (offer_id, status);
-- Gold Drop entries by receipt and by draw
create index if not exists idx_gold_entries_receipt
  on public.gold_drop_entries (receipt_id) where receipt_id is not null;
create index if not exists idx_gold_entries_draw_customer
  on public.gold_drop_entries (gold_drop_id, customer_id);
-- Winners lists
create index if not exists idx_gold_winners_selected
  on public.gold_drop_winners (selected_at desc);
-- Leaderboard: only registered customers with earnings are ranked
create index if not exists idx_ledger_earn_customer
  on public.backpay_ledger (customer_id) include (amount_cents)
  where entry_type in ('earn', 'reverse');

-- The admin receipt queue (created by the WhatsApp outbox migration), if it exists here
do $$
begin
  if to_regclass('public.whatsapp_outbox') is not null then
    execute 'create index if not exists idx_outbox_status_created on public.whatsapp_outbox (status, created_at)';
    execute 'create index if not exists idx_outbox_customer on public.whatsapp_outbox (customer_id)';
  end if;
end;
$$;

analyze public.receipts;
analyze public.backpay_ledger;

commit;
