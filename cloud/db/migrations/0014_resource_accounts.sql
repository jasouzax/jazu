-- Addresses are never recycled: a retired account cannot transfer an existing grant.
CREATE TABLE auth_accounts (
    subject TEXT PRIMARY KEY REFERENCES auth_users(subject),
    address TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT,
    version TEXT NOT NULL,
    disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE auth_account_invites (
    token_hash TEXT PRIMARY KEY,
    subject TEXT NOT NULL UNIQUE REFERENCES auth_accounts(subject),
    expires_at INTEGER NOT NULL
);
CREATE TABLE auth_login_limits (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX auth_login_limits_expiry ON auth_login_limits(expires_at);
CREATE TABLE resource_access (
    resource TEXT PRIMARY KEY,
    base_revision TEXT NOT NULL,
    policy TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE resource_tokens (
    token_hash TEXT PRIMARY KEY,
    subject TEXT NOT NULL REFERENCES auth_users(subject),
    username TEXT NOT NULL,
    resource TEXT NOT NULL,
    policy_revision TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX resource_tokens_expiry ON resource_tokens(expires_at);
CREATE INDEX resource_tokens_resource ON resource_tokens(resource);
CREATE INDEX resource_tokens_scope ON resource_tokens(subject, resource, policy_revision);
