CREATE TABLE products (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0)
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_email TEXT NOT NULL
);
CREATE TABLE order_lines (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  unit_price_cents INTEGER NOT NULL
);

-- name: add_product
INSERT INTO products (name, price_cents) VALUES (:name, :price_cents) RETURNING id;

-- name: set_price
UPDATE products SET price_cents = :price_cents WHERE id = :product_id;

-- name: create_order
INSERT INTO orders (customer_email) VALUES (:customer_email) RETURNING id;

-- name: add_line
INSERT INTO order_lines (order_id, product_id, quantity, unit_price_cents)
SELECT :order_id, :product_id, :quantity, price_cents FROM products WHERE id = :product_id
RETURNING id;

-- name: order_total
SELECT COALESCE(SUM(quantity * unit_price_cents), 0) AS total_cents FROM order_lines WHERE order_id = :order_id;
