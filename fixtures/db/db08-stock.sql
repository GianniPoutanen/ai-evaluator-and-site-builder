CREATE TABLE items (
  id INTEGER PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE
);
CREATE TABLE movements (
  id INTEGER PRIMARY KEY,
  item_id INTEGER NOT NULL REFERENCES items(id),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER movements_no_negative_stock
BEFORE INSERT ON movements
WHEN NEW.direction = 'out'
 AND NEW.quantity > (SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN quantity ELSE -quantity END), 0)
                     FROM movements WHERE item_id = NEW.item_id)
BEGIN
  SELECT RAISE(ABORT, 'not enough stock');
END;

-- name: add_item
INSERT INTO items (sku) VALUES (:sku) RETURNING id;

-- name: receive
INSERT INTO movements (item_id, direction, quantity) VALUES (:item_id, 'in', :quantity);

-- name: ship
INSERT INTO movements (item_id, direction, quantity) VALUES (:item_id, 'out', :quantity);

-- name: stock
SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN quantity ELSE -quantity END), 0) AS quantity
FROM movements WHERE item_id = :item_id;
