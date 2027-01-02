-- The watchlist beyond its first five (APP-107, ENG-010). The five stay in `watchlist_items`, which the evening reads; what stands here is only followed
-- on the screens, and no code of the evening's run reads it. An ordinary table: the Owner changes it, and each change writes its row of `owner_actions`.
CREATE TABLE followed_names (
  account_id TEXT NOT NULL, symbol TEXT NOT NULL, place INTEGER NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, symbol)
);
