-- 013_show_packages.sql
-- Whether the public website shows each service's packages.
--
-- Off (the default): packages are the studio's own pricing tiers. The team creates them under
-- Website → Services and picks one on enquiries, bookings and quotations, but the website shows
-- only the services: no package list on service pages, no package step in the booking form, and
-- a service's public price is its own (never the cheapest package's).

ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS show_packages BOOLEAN NOT NULL DEFAULT false;
