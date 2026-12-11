CREATE TABLE staff (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE services (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0)
);
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  starts_at TEXT NOT NULL
);
CREATE INDEX appointments_staff_time ON appointments(staff_id, starts_at);

-- name: add_staff
INSERT INTO staff (name) VALUES (:name) RETURNING id;

-- name: add_service
INSERT INTO services (name, duration_min, price_cents) VALUES (:name, :duration_min, :price_cents) RETURNING id;

-- name: book
INSERT INTO appointments (staff_id, service_id, starts_at) VALUES (:staff_id, :service_id, :starts_at) RETURNING id;

-- name: schedule_for_staff
SELECT a.starts_at, s.name AS service_name
FROM appointments a JOIN services s ON s.id = a.service_id
WHERE a.staff_id = :staff_id AND a.starts_at >= :from AND a.starts_at < :to
ORDER BY a.starts_at;

-- name: delete_service
DELETE FROM services WHERE id = :service_id;
