CREATE TABLE recipes (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL
);
CREATE TABLE tags (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE recipe_tags (
  recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (recipe_id, tag_id)
);

-- name: add_recipe
INSERT INTO recipes (title) VALUES (:title) RETURNING id;

-- name: add_tag
INSERT INTO tags (name) VALUES (:name) RETURNING id;

-- name: tag_recipe
INSERT OR IGNORE INTO recipe_tags (recipe_id, tag_id) VALUES (:recipe_id, :tag_id);

-- name: recipes_with_tag
SELECT r.title FROM recipes r
JOIN recipe_tags rt ON rt.recipe_id = r.id
JOIN tags t ON t.id = rt.tag_id
WHERE t.name = :tag_name
ORDER BY r.title;
