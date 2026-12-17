-- app_operations (0124) is read and written by the server only, over the owner connection. Row
-- level security with no policies, like the as_* and channel tables.
ALTER TABLE "app_operations" ENABLE ROW LEVEL SECURITY;
