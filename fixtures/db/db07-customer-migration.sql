CREATE TABLE customers_new (
  id INTEGER PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL
);
-- The last name is the text after the last space.
WITH RECURSIVE cut(id, full_name, pos) AS (
  SELECT id, full_name, instr(full_name, ' ') FROM customers
  UNION ALL
  SELECT c.id, c.full_name, c.pos + instr(substr(c.full_name, c.pos + 1), ' ')
  FROM cut c WHERE instr(substr(c.full_name, c.pos + 1), ' ') > 0
)
INSERT INTO customers_new (id, first_name, last_name)
SELECT id,
       CASE WHEN MAX(pos) = 0 THEN full_name ELSE substr(full_name, 1, MAX(pos) - 1) END,
       CASE WHEN MAX(pos) = 0 THEN '' ELSE substr(full_name, MAX(pos) + 1) END
FROM cut GROUP BY id;
CREATE TABLE phones (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers_new(id) ON DELETE CASCADE,
  phone TEXT NOT NULL
);
INSERT INTO phones (customer_id, phone) SELECT id, phone FROM customers WHERE phone IS NOT NULL;
DROP TABLE customers;
ALTER TABLE customers_new RENAME TO customers;

-- name: customer
SELECT first_name, last_name FROM customers WHERE id = :id;

-- name: add_customer
INSERT INTO customers (first_name, last_name) VALUES (:first_name, :last_name) RETURNING id;

-- name: add_phone
INSERT INTO phones (customer_id, phone) VALUES (:customer_id, :phone);

-- name: phones_for_customer
SELECT phone FROM phones WHERE customer_id = :customer_id ORDER BY phone;
