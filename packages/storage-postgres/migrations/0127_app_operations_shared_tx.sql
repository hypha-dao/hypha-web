-- One transaction can carry the user operations of several people (an ERC-4337 bundle), so two
-- operations may share a transaction hash. The user operation hash stays unique.
DROP INDEX IF EXISTS "app_operations_tx_hash_unique";
