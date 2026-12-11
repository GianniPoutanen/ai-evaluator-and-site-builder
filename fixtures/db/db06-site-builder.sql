CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE
);
CREATE TABLE sites (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL
);
CREATE TABLE pages (
  id INTEGER PRIMARY KEY,
  site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  UNIQUE (site_id, slug)
);
CREATE INDEX sites_account ON sites(account_id);

-- name: add_account
INSERT INTO accounts (email) VALUES (:email) RETURNING id;

-- name: add_site
INSERT INTO sites (account_id, name) VALUES (:account_id, :name) RETURNING id;

-- name: add_page
INSERT INTO pages (site_id, slug, title) VALUES (:site_id, :slug, :title) RETURNING id;

-- name: pages_for_account
SELECT s.name AS site_name, p.slug FROM pages p JOIN sites s ON s.id = p.site_id
WHERE s.account_id = :account_id
ORDER BY s.name, p.slug;

-- name: delete_account
DELETE FROM accounts WHERE id = :account_id;
