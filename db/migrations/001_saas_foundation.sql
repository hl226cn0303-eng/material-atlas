CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid
$$;

CREATE OR REPLACE FUNCTION app.current_workspace_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid
$$;

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  password_hash text NOT NULL,
  display_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_email', 'suspended', 'deleted')),
  region text NOT NULL CHECK (region IN ('cn', 'global')),
  email_verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  name text NOT NULL,
  slug citext NOT NULL,
  kind text NOT NULL DEFAULT 'personal' CHECK (kind IN ('personal', 'team')),
  region text NOT NULL CHECK (region IN ('cn', 'global')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT workspaces_slug_region_unique UNIQUE (region, slug)
);

CREATE TABLE IF NOT EXISTS workspace_members (
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended', 'removed')),
  invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  joined_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  active_workspace_id uuid REFERENCES workspaces(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  user_agent text NOT NULL DEFAULT '',
  ip_hash text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS users_status_created_idx ON users (status, created_at);
CREATE INDEX IF NOT EXISTS workspaces_owner_idx ON workspaces (owner_user_id);
CREATE INDEX IF NOT EXISTS workspaces_region_status_idx ON workspaces (region, status);
CREATE INDEX IF NOT EXISTS workspace_members_user_status_idx ON workspace_members (user_id, status);
CREATE INDEX IF NOT EXISTS workspace_members_workspace_role_idx ON workspace_members (workspace_id, role) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS sessions_user_active_idx ON sessions (user_id, expires_at) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS email_verification_user_idx ON email_verification_tokens (user_id, expires_at) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS password_reset_user_idx ON password_reset_tokens (user_id, expires_at) WHERE used_at IS NULL;

CREATE OR REPLACE FUNCTION app.is_workspace_member(target_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM workspace_members wm
    WHERE wm.workspace_id = target_workspace_id
      AND wm.user_id = app.current_user_id()
      AND wm.status = 'active'
  )
$$;

CREATE OR REPLACE FUNCTION app.is_workspace_manager(target_workspace_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM workspace_members wm
    WHERE wm.workspace_id = target_workspace_id
      AND wm.user_id = app.current_user_id()
      AND wm.status = 'active'
      AND wm.role IN ('owner', 'admin')
  )
$$;

CREATE OR REPLACE FUNCTION app.register_personal_user(
  p_email citext,
  p_password_hash text,
  p_display_name text,
  p_region text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user users;
  v_workspace workspaces;
BEGIN
  IF p_region NOT IN ('cn', 'global') THEN
    RAISE EXCEPTION 'unsupported region';
  END IF;
  INSERT INTO users(email, password_hash, display_name, status, region)
  VALUES (lower(p_email), p_password_hash, left(coalesce(p_display_name, ''), 120), 'pending_email', p_region)
  RETURNING * INTO v_user;
  INSERT INTO workspaces(owner_user_id, name, slug, kind, region)
  VALUES (v_user.id, left(coalesce(nullif(v_user.display_name, ''), v_user.email::text) || ' 的工作空间', 160), v_user.id::text || '-personal', 'personal', p_region)
  RETURNING * INTO v_workspace;
  INSERT INTO workspace_members(workspace_id, user_id, role, status, joined_at)
  VALUES (v_workspace.id, v_user.id, 'owner', 'active', now());
  RETURN jsonb_build_object(
    'user', jsonb_build_object('id', v_user.id, 'email', v_user.email, 'display_name', v_user.display_name, 'status', v_user.status, 'region', v_user.region, 'created_at', v_user.created_at),
    'workspace', jsonb_build_object('id', v_workspace.id, 'owner_user_id', v_workspace.owner_user_id, 'name', v_workspace.name, 'slug', v_workspace.slug, 'kind', v_workspace.kind, 'region', v_workspace.region, 'status', v_workspace.status, 'created_at', v_workspace.created_at)
  );
END
$$;

CREATE OR REPLACE FUNCTION app.find_login_user(p_email citext)
RETURNS TABLE(id uuid, email citext, password_hash text, display_name text, status text, region text, email_verified_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id,u.email,u.password_hash,u.display_name,u.status,u.region,u.email_verified_at
  FROM users u
  WHERE u.email=lower(p_email) AND u.deleted_at IS NULL
$$;

CREATE OR REPLACE FUNCTION app.find_user(p_user_id uuid)
RETURNS TABLE(id uuid, email citext, display_name text, status text, region text, email_verified_at timestamptz, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT u.id,u.email,u.display_name,u.status,u.region,u.email_verified_at,u.created_at
  FROM users u
  WHERE u.id=p_user_id AND u.deleted_at IS NULL
$$;

CREATE OR REPLACE FUNCTION app.create_session(
  p_user_id uuid,
  p_active_workspace_id uuid,
  p_token_hash text,
  p_expires_at timestamptz,
  p_user_agent text,
  p_ip_hash text
)
RETURNS sessions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session sessions;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM workspace_members wm
    WHERE wm.workspace_id = p_active_workspace_id
      AND wm.user_id = p_user_id
      AND wm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'active workspace membership required';
  END IF;

  INSERT INTO sessions(user_id,active_workspace_id,token_hash,expires_at,user_agent,ip_hash)
  VALUES(p_user_id,p_active_workspace_id,p_token_hash,p_expires_at,left(coalesce(p_user_agent,''),500),left(coalesce(p_ip_hash,''),128))
  RETURNING *
  INTO v_session;

  RETURN v_session;
END
$$;

CREATE OR REPLACE FUNCTION app.find_session(p_token_hash text)
RETURNS TABLE(id uuid, user_id uuid, active_workspace_id uuid, expires_at timestamptz, revoked_at timestamptz, email citext, display_name text, status text, region text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT s.id,s.user_id,s.active_workspace_id,s.expires_at,s.revoked_at,u.email,u.display_name,u.status,u.region
  FROM sessions s JOIN users u ON u.id=s.user_id
  WHERE s.token_hash=p_token_hash AND s.revoked_at IS NULL AND s.expires_at>now() AND u.deleted_at IS NULL
$$;

CREATE OR REPLACE FUNCTION app.revoke_session(p_session_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE sessions
  SET revoked_at=now()
  WHERE id=p_session_id
    AND user_id=app.current_user_id()
$$;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_verification_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE password_reset_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_self_access ON users;
CREATE POLICY users_self_access ON users
  USING (id = app.current_user_id())
  WITH CHECK (id = app.current_user_id());

DROP POLICY IF EXISTS workspaces_member_read ON workspaces;
CREATE POLICY workspaces_member_read ON workspaces
  FOR SELECT USING (app.is_workspace_member(id));

DROP POLICY IF EXISTS workspaces_owner_insert ON workspaces;
CREATE POLICY workspaces_owner_insert ON workspaces
  FOR INSERT WITH CHECK (owner_user_id = app.current_user_id());

DROP POLICY IF EXISTS workspaces_manager_update ON workspaces;
CREATE POLICY workspaces_manager_update ON workspaces
  FOR UPDATE USING (app.is_workspace_manager(id))
  WITH CHECK (app.is_workspace_manager(id));

DROP POLICY IF EXISTS workspace_members_self_or_manager_read ON workspace_members;
CREATE POLICY workspace_members_self_or_manager_read ON workspace_members
  FOR SELECT USING (user_id = app.current_user_id() OR app.is_workspace_manager(workspace_id));

DROP POLICY IF EXISTS workspace_members_manager_write ON workspace_members;
CREATE POLICY workspace_members_manager_write ON workspace_members
  FOR ALL USING (app.is_workspace_manager(workspace_id))
  WITH CHECK (app.is_workspace_manager(workspace_id));

DROP POLICY IF EXISTS sessions_self_access ON sessions;
CREATE POLICY sessions_self_access ON sessions
  FOR ALL USING (user_id = app.current_user_id())
  WITH CHECK (user_id = app.current_user_id());

DROP POLICY IF EXISTS email_tokens_self_access ON email_verification_tokens;
CREATE POLICY email_tokens_self_access ON email_verification_tokens
  FOR ALL USING (user_id = app.current_user_id())
  WITH CHECK (user_id = app.current_user_id());

DROP POLICY IF EXISTS password_tokens_self_access ON password_reset_tokens;
CREATE POLICY password_tokens_self_access ON password_reset_tokens
  FOR ALL USING (user_id = app.current_user_id())
  WITH CHECK (user_id = app.current_user_id());

REVOKE ALL ON FUNCTION app.find_login_user(citext) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.find_user(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.register_personal_user(citext, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.create_session(uuid, uuid, text, timestamptz, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.find_session(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.revoke_session(uuid) FROM PUBLIC;
