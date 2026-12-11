CREATE TABLE posts (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE INDEX comments_post ON comments(post_id);

-- name: add_post
INSERT INTO posts (title, body) VALUES (:title, :body) RETURNING id;

-- name: add_comment
INSERT INTO comments (post_id, author, text) VALUES (:post_id, :author, :text) RETURNING id;

-- name: comments_for_post
SELECT author, text FROM comments WHERE post_id = :post_id ORDER BY id;

-- name: delete_post
DELETE FROM posts WHERE id = :post_id;
