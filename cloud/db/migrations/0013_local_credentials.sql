-- Keep local account identity stable while invalidating sessions after credential rotation.
ALTER TABLE auth_sessions ADD COLUMN local_credential TEXT;
