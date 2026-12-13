-- 012_show_prices.sql
-- One switch for whether the public website shows prices.
--
-- Off (the default): every service, package, add-on and course on the website says "Price on
-- request", the booking form shows no estimate, and the policy pages describe charges without
-- amounts ("agreed in your quotation"). Prices stay in the admin and on each client's own
-- quotation, which is where the studio gives them.

ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS show_prices BOOLEAN NOT NULL DEFAULT false;
