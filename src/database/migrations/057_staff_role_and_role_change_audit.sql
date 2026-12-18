ALTER TABLE profiles
  DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('customer', 'staff', 'admin', 'super_admin'));

CREATE TABLE profile_role_change_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  previous_role VARCHAR(20) NOT NULL CHECK (previous_role IN ('customer', 'staff', 'admin', 'super_admin')),
  new_role VARCHAR(20) NOT NULL CHECK (new_role IN ('customer', 'staff', 'admin', 'super_admin')),
  changed_by_profile_id UUID NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  change_source VARCHAR(20) NOT NULL DEFAULT 'super_admin'
    CHECK (change_source IN ('super_admin', 'bootstrap')),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT profile_role_change_audit_role_changed CHECK (previous_role <> new_role),
  CONSTRAINT profile_role_change_audit_actor_source_check CHECK (
    (change_source = 'super_admin' AND changed_by_profile_id IS NOT NULL) OR
    (change_source = 'bootstrap' AND changed_by_profile_id IS NULL)
  )
);

CREATE INDEX idx_profile_role_change_audit_target_changed
  ON profile_role_change_audit (target_user_id, changed_at DESC);
CREATE INDEX idx_profile_role_change_audit_actor_changed
  ON profile_role_change_audit (changed_by_profile_id, changed_at DESC)
  WHERE changed_by_profile_id IS NOT NULL;
