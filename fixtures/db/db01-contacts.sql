CREATE TABLE contacts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE
);

-- name: add_contact
INSERT INTO contacts (name, email) VALUES (:name, :email) RETURNING id;

-- name: contact_by_email
SELECT name FROM contacts WHERE email = :email;
