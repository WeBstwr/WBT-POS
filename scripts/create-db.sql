-- WBT POS: creates its own login and database. Changes nothing else, deletes nothing.
-- Run in pgAdmin's Query Tool while connected as "postgres" (database: postgres).

-- 1) the login (run this first)
CREATE ROLE wbt_pos LOGIN PASSWORD '4321';

-- 2) the database, owned by that login (run this on its own)
CREATE DATABASE wbt_pos OWNER wbt_pos;
