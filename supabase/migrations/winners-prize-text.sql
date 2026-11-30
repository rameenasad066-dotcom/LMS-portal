-- Study With Rameen · Winner prizes that aren't cash (2026-11-30)
--
-- A winner notice can now name its prize in words (e.g. "Doomsday tickets")
-- instead of a cash amount. Set EITHER prize_amount (shown as "a cash prize
-- of Rs 3,000") OR prize_text (shown as "You have won <prize_text>").
-- Students still can't change either column: their only write grant on
-- winners is seen_at. Safe to re-run.

alter table public.winners add column if not exists prize_text text;
alter table public.winners alter column prize_amount drop not null;

alter table public.winners drop constraint if exists winners_prize_text_length;
alter table public.winners add constraint winners_prize_text_length
  check (prize_text is null or char_length(prize_text) between 1 and 80);

alter table public.winners drop constraint if exists winners_has_prize;
alter table public.winners add constraint winners_has_prize
  check (prize_amount is not null or prize_text is not null);

notify pgrst, 'reload schema';
