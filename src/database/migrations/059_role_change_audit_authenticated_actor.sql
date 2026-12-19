ALTER TABLE profile_role_change_audit
  DROP CONSTRAINT profile_role_change_audit_actor_source_check;

ALTER TABLE profile_role_change_audit
  DROP CONSTRAINT profile_role_change_audit_change_source_check;

ALTER TABLE profile_role_change_audit
  ADD CONSTRAINT profile_role_change_audit_source_check
  CHECK (change_source IN ('super_admin', 'authenticated_user', 'bootstrap'));

ALTER TABLE profile_role_change_audit
  ADD CONSTRAINT profile_role_change_audit_actor_source_check
  CHECK (
    (change_source IN ('super_admin', 'authenticated_user') AND changed_by_profile_id IS NOT NULL) OR
    (change_source = 'bootstrap' AND changed_by_profile_id IS NULL)
  );
