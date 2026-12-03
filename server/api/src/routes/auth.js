'use strict';

const { randomUUID } = require('node:crypto');
const {
  createOpaqueToken,
  hashOpaqueToken,
  hashIdentifier
} = require('../auth/crypto');
const {
  hashPassword,
  verifyPassword,
  createDummyPasswordHash
} = require('../auth/passwords');

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name || '',
    role: row.role,
    org: row.organization_id,
    store: row.store_id,
    isSuperAdmin: row.is_super_admin === true
  };
}

function getBearerToken(request) {
  const header = String(request.headers.authorization || '');
  const match = header.match(/^Bearer\s+([A-Za-z0-9_-]+)$/i);
  return match ? match[1] : null;
}

function cookieOptions(config) {
  const options = {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
    path: '/v1/auth',
    maxAge: config.refreshTokenTtlDays * 24 * 60 * 60
  };
  if (config.cookieDomain) options.domain = config.cookieDomain;
  return options;
}

function setRefreshCookie(reply, config, token) {
  reply.setCookie(config.cookieName, token, cookieOptions(config));
}

function clearRefreshCookie(reply, config) {
  reply.clearCookie(config.cookieName, cookieOptions(config));
}

function sendAuthError(reply, statusCode, code, message) {
  reply.header('Cache-Control', 'no-store');
  return reply.code(statusCode).send({ error: code, message });
}

async function issueSession(pool, reply, config, user) {
  const sessionId = randomUUID();
  const accessToken = createOpaqueToken(32);
  const refreshToken = createOpaqueToken(48);
  const accessExpiresAt = new Date(Date.now() + config.accessTokenTtlSeconds * 1000);
  const refreshExpiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);

  await pool.query(
    'INSERT INTO user_sessions(' +
      'id, user_id, access_token_hash, access_expires_at, refresh_token_hash, expires_at' +
    ') VALUES ($1, $2, $3, $4, $5, $6)',
    [
      sessionId,
      user.id,
      hashOpaqueToken(accessToken),
      accessExpiresAt,
      hashOpaqueToken(refreshToken),
      refreshExpiresAt
    ]
  );

  setRefreshCookie(reply, config, refreshToken);
  reply.header('Cache-Control', 'no-store');
  return {
    accessToken,
    tokenType: 'Bearer',
    expiresIn: config.accessTokenTtlSeconds,
    user: publicUser(user)
  };
}

async function authenticateAccessToken(pool, request, reply) {
  const token = getBearerToken(request);
  const tokenHash = hashOpaqueToken(token);
  if (!tokenHash) {
    sendAuthError(reply, 401, 'UNAUTHENTICATED', 'Требуется войти в приложение.');
    return false;
  }

  const result = await pool.query(
    'SELECT s.id AS session_id, u.id, u.username, u.display_name, u.role, ' +
      'u.organization_id, u.store_id, u.is_super_admin ' +
    'FROM user_sessions s ' +
    'JOIN users u ON u.id = s.user_id ' +
    'WHERE s.access_token_hash = $1 ' +
      'AND s.access_expires_at > NOW() ' +
      'AND s.revoked_at IS NULL ' +
      'AND u.is_active = TRUE ' +
      'AND u.password_reset_required = FALSE ' +
    'LIMIT 1',
    [tokenHash]
  );

  if (!result.rowCount) {
    sendAuthError(reply, 401, 'SESSION_EXPIRED', 'Сессия истекла. Войдите снова.');
    return false;
  }

  request.auth = {
    sessionId: result.rows[0].session_id,
    userId: result.rows[0].id,
    username: result.rows[0].username,
    name: result.rows[0].display_name || '',
    role: result.rows[0].role,
    organizationId: result.rows[0].organization_id,
    storeId: result.rows[0].store_id,
    isSuperAdmin: result.rows[0].is_super_admin === true
  };
  return true;
}

async function recordFailedLogin(pool, usernameHash) {
  await pool.query(
    'INSERT INTO auth_login_attempts(username_hash) VALUES ($1)',
    [usernameHash]
  );
}

async function registerAuthRoutes(app, { pool, config }) {
  // Equalize the expensive password-verification path for unknown usernames.
  const dummyPasswordHash = await createDummyPasswordHash();

  const requireAuth = async (request, reply) => {
    return authenticateAccessToken(pool, request, reply);
  };

  app.post('/v1/auth/login', {
    config: { rateLimit: { max: 15, timeWindow: '1 minute' } }
  }, async (request, reply) => {
    const body = request.body && typeof request.body === 'object' ? request.body : {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';

    if (!username || username.length > 100 || !password || password.length > 200) {
      return sendAuthError(reply, 400, 'INVALID_REQUEST', 'Укажите логин и пароль.');
    }

    const usernameHash = hashIdentifier(username, config.authHashSecret);
    await pool.query("DELETE FROM auth_login_attempts WHERE attempted_at < NOW() - INTERVAL '1 day'");
    const attempts = await pool.query(
      'SELECT COUNT(*)::int AS total FROM auth_login_attempts ' +
      "WHERE username_hash = $1 AND attempted_at > NOW() - ($2::int * INTERVAL '1 minute')",
      [usernameHash, config.loginAttemptWindowMinutes]
    );
    if (Number(attempts.rows[0].total) >= config.loginAttemptLimit) {
      return sendAuthError(reply, 429, 'LOGIN_RATE_LIMITED', 'Слишком много неудачных попыток. Попробуйте позже.');
    }

    const users = await pool.query(
      'SELECT id, username, display_name, role, organization_id, store_id, ' +
        'is_super_admin, is_active, password_hash, password_reset_required ' +
      'FROM users WHERE username = $1 LIMIT 1',
      [username]
    );
    const user = users.rows[0] || null;
    const candidateHash = user && user.password_hash ? user.password_hash : dummyPasswordHash;
    const passwordMatches = await verifyPassword(candidateHash, password);

    if (!user || !user.is_active || !passwordMatches) {
      await recordFailedLogin(pool, usernameHash);
      return sendAuthError(reply, 401, 'INVALID_CREDENTIALS', 'Неверный логин или пароль.');
    }

    if (user.password_reset_required) {
      return sendAuthError(reply, 403, 'PASSWORD_RESET_REQUIRED', 'Для этой учётной записи требуется установить новый пароль.');
    }

    await pool.query('DELETE FROM auth_login_attempts WHERE username_hash = $1', [usernameHash]);
    return issueSession(pool, reply, config, user);
  });

  app.post('/v1/auth/activate', {
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } }
  }, async (request, reply) => {
    const body = request.body && typeof request.body === 'object' ? request.body : {};
    const inviteToken = typeof body.inviteToken === 'string' ? body.inviteToken : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const inviteHash = hashOpaqueToken(inviteToken);

    if (!inviteHash) {
      return sendAuthError(reply, 400, 'INVALID_INVITE', 'Ссылка приглашения недействительна или устарела.');
    }

    const client = await pool.connect();
    let user;
    try {
      await client.query('BEGIN');
      const inviteResult = await client.query(
        'SELECT i.id AS invite_id, u.id, u.username, u.display_name, u.role, ' +
          'u.organization_id, u.store_id, u.is_super_admin, u.is_active, u.password_reset_required ' +
        'FROM user_invites i ' +
        'JOIN users u ON u.id = i.user_id ' +
        'WHERE i.token_hash = $1 AND i.used_at IS NULL AND i.expires_at > NOW() ' +
        'FOR UPDATE OF i, u',
        [inviteHash]
      );

      if (!inviteResult.rowCount || inviteResult.rows[0].is_active !== true) {
        await client.query('ROLLBACK');
        return sendAuthError(reply, 400, 'INVALID_INVITE', 'Ссылка приглашения недействительна или устарела.');
      }

      user = inviteResult.rows[0];
      let passwordHash;
      try {
        passwordHash = await hashPassword(newPassword, user.username);
      } catch (error) {
        await client.query('ROLLBACK');
        return sendAuthError(reply, 400, 'WEAK_PASSWORD', error.message);
      }

      await client.query(
        'UPDATE users SET password_hash = $1, password_reset_required = FALSE, updated_at_ms = $2 WHERE id = $3',
        [passwordHash, Date.now(), user.id]
      );
      await client.query('UPDATE user_invites SET used_at = NOW() WHERE id = $1', [user.invite_id]);
      await client.query(
        'UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [user.id]
      );
      await client.query('COMMIT');
      user.password_reset_required = false;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    return issueSession(pool, reply, config, user);
  });

  app.get('/v1/admin/users', {
    preHandler: requireAuth,
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } }
  }, async (request, reply) => {
    if (request.auth.role !== 'admin') {
      return sendAuthError(reply, 403, 'FORBIDDEN', 'Недостаточно прав для просмотра сотрудников.');
    }

    const requestedOrganization = request.query && request.query.organizationId
      ? String(request.query.organizationId)
      : null;
    const organizationId = request.auth.isSuperAdmin
      ? requestedOrganization
      : request.auth.organizationId;

    if (!request.auth.isSuperAdmin && !organizationId) {
      return sendAuthError(reply, 403, 'ORGANIZATION_REQUIRED', 'У учётной записи не назначена организация.');
    }

    const result = await pool.query(
      'SELECT id, username, display_name, role, organization_id, store_id, ' +
        'is_super_admin, is_active, password_reset_required, created_at_ms, updated_at_ms ' +
      'FROM users WHERE ($1::text IS NULL OR organization_id = $1) ' +
      'ORDER BY display_name, username LIMIT 500',
      [organizationId]
    );

    return {
      users: result.rows.map((row) => ({
        ...publicUser(row),
        isActive: row.is_active === true,
        passwordResetRequired: row.password_reset_required === true,
        createdAt: row.created_at_ms == null ? null : new Date(Number(row.created_at_ms)).toISOString(),
        updatedAt: row.updated_at_ms == null ? null : new Date(Number(row.updated_at_ms)).toISOString()
      }))
    };
  });

  app.post('/v1/admin/users', {
    preHandler: requireAuth,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } }
  }, async (request, reply) => {
    if (request.auth.role !== 'admin') {
      return sendAuthError(reply, 403, 'FORBIDDEN', 'Недостаточно прав для создания сотрудников.');
    }

    const body = request.body && typeof request.body === 'object' ? request.body : {};
    const username = typeof body.username === 'string' ? body.username.trim() : '';
    const displayName = typeof body.name === 'string' ? body.name.trim() : '';
    const role = typeof body.role === 'string' ? body.role.trim() : '';
    const storeId = body.storeId == null || body.storeId === '' ? null : String(body.storeId);
    const requestedOrganization = body.organizationId == null ? null : String(body.organizationId);
    const organizationId = request.auth.isSuperAdmin
      ? (requestedOrganization || String(request.auth.organizationId || ''))
      : String(request.auth.organizationId || '');

    if (!username || username.length > 100 || !displayName || displayName.length > 120) {
      return sendAuthError(reply, 400, 'INVALID_USER', 'Укажите логин и имя сотрудника.');
    }
    if (!['admin', 'seller'].includes(role)) {
      return sendAuthError(reply, 400, 'INVALID_ROLE', 'Допустимые роли: admin или seller.');
    }
    if (!request.auth.isSuperAdmin && role !== 'seller') {
      return sendAuthError(reply, 403, 'ROLE_FORBIDDEN', 'Обычный администратор может создавать только продавцов.');
    }
    if (!organizationId || organizationId.length > 100) {
      return sendAuthError(reply, 400, 'INVALID_ORGANIZATION', 'Не удалось определить организацию сотрудника.');
    }
    if (role === 'seller' && !storeId) {
      return sendAuthError(reply, 400, 'STORE_REQUIRED', 'Для продавца необходимо назначить магазин.');
    }

    const organization = await pool.query(
      'SELECT id FROM organizations WHERE id = $1 LIMIT 1',
      [organizationId]
    );
    if (!organization.rowCount) {
      return sendAuthError(reply, 400, 'ORGANIZATION_NOT_FOUND', 'Организация не найдена.');
    }

    if (storeId) {
      const store = await pool.query(
        'SELECT id FROM stores WHERE id = $1 AND organization_id = $2 AND is_active = TRUE LIMIT 1',
        [storeId, organizationId]
      );
      if (!store.rowCount) {
        return sendAuthError(reply, 400, 'INVALID_STORE', 'Магазин не найден в выбранной организации.');
      }
    }

    const id = randomUUID();
    const now = Date.now();
    try {
      await pool.query(
        'INSERT INTO users(' +
          'id, username, display_name, role, organization_id, store_id, is_super_admin, ' +
          'is_active, password_hash, password_reset_required, source_data, created_at_ms, updated_at_ms' +
        ') VALUES ($1, $2, $3, $4, $5, $6, FALSE, TRUE, NULL, TRUE, $7::jsonb, $8, $8)',
        [id, username, displayName, role, organizationId, storeId, '{}', now]
      );
    } catch (error) {
      if (error && error.code === '23505') {
        return sendAuthError(reply, 409, 'USERNAME_EXISTS', 'Пользователь с таким логином уже существует.');
      }
      throw error;
    }

    reply.code(201).header('Cache-Control', 'no-store');
    return {
      user: {
        id,
        username,
        name: displayName,
        role,
        org: organizationId,
        store: storeId,
        isSuperAdmin: false,
        isActive: true,
        passwordResetRequired: true
      },
      nextStep: 'issue_invitation'
    };
  });

  app.post('/v1/admin/users/:userId/invite', {
    preHandler: requireAuth,
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } }
  }, async (request, reply) => {
    if (request.auth.role !== 'admin') {
      return sendAuthError(reply, 403, 'FORBIDDEN', 'Недостаточно прав для приглашения пользователя.');
    }

    const targetResult = await pool.query(
      'SELECT id, organization_id, is_active FROM users WHERE id = $1 LIMIT 1',
      [String(request.params.userId || '')]
    );
    if (!targetResult.rowCount || targetResult.rows[0].is_active !== true) {
      return sendAuthError(reply, 404, 'USER_NOT_FOUND', 'Пользователь не найден или отключён.');
    }

    const target = targetResult.rows[0];
    if (!request.auth.isSuperAdmin &&
        String(target.organization_id || '') !== String(request.auth.organizationId || '')) {
      return sendAuthError(reply, 403, 'FORBIDDEN', 'Нет доступа к этой организации.');
    }

    const inviteToken = createOpaqueToken(48);
    const inviteHash = hashOpaqueToken(inviteToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await client.query(
        'UPDATE user_invites SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL',
        [target.id]
      );
      await client.query(
        'INSERT INTO user_invites(id, user_id, token_hash, expires_at, created_by_user_id) ' +
        'VALUES ($1, $2, $3, $4, $5)',
        [randomUUID(), target.id, inviteHash, expiresAt, request.auth.userId]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    reply.header('Cache-Control', 'no-store');
    return {
      userId: target.id,
      inviteToken,
      expiresAt: expiresAt.toISOString(),
      expiresInHours: 24
    };
  });

  app.post('/v1/auth/refresh', {
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } }
  }, async (request, reply) => {
    const refreshToken = request.cookies && request.cookies[config.cookieName];
    const refreshHash = hashOpaqueToken(refreshToken);
    if (!refreshHash) {
      clearRefreshCookie(reply, config);
      return sendAuthError(reply, 401, 'REFRESH_REQUIRED', 'Сессия истекла. Войдите снова.');
    }

    const found = await pool.query(
      'SELECT s.id AS session_id, u.id, u.username, u.display_name, u.role, ' +
        'u.organization_id, u.store_id, u.is_super_admin ' +
      'FROM user_sessions s ' +
      'JOIN users u ON u.id = s.user_id ' +
      'WHERE s.refresh_token_hash = $1 AND s.expires_at > NOW() ' +
        'AND s.revoked_at IS NULL AND u.is_active = TRUE ' +
        'AND u.password_reset_required = FALSE ' +
      'LIMIT 1',
      [refreshHash]
    );

    if (!found.rowCount) {
      clearRefreshCookie(reply, config);
      return sendAuthError(reply, 401, 'REFRESH_EXPIRED', 'Сессия истекла. Войдите снова.');
    }

    const session = found.rows[0];
    const accessToken = createOpaqueToken(32);
    const newRefreshToken = createOpaqueToken(48);
    const accessExpiresAt = new Date(Date.now() + config.accessTokenTtlSeconds * 1000);
    const refreshExpiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);

    const rotated = await pool.query(
      'UPDATE user_sessions SET access_token_hash = $1, access_expires_at = $2, ' +
        'refresh_token_hash = $3, expires_at = $4, last_used_at = NOW() ' +
      'WHERE id = $5 AND refresh_token_hash = $6 AND revoked_at IS NULL',
      [
        hashOpaqueToken(accessToken),
        accessExpiresAt,
        hashOpaqueToken(newRefreshToken),
        refreshExpiresAt,
        session.session_id,
        refreshHash
      ]
    );

    if (!rotated.rowCount) {
      clearRefreshCookie(reply, config);
      return sendAuthError(reply, 401, 'REFRESH_REUSED', 'Сессия уже обновлена. Войдите снова.');
    }

    setRefreshCookie(reply, config, newRefreshToken);
    reply.header('Cache-Control', 'no-store');
    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: config.accessTokenTtlSeconds,
      user: publicUser(session)
    };
  });

  app.post('/v1/auth/logout', async (request, reply) => {
    const accessHash = hashOpaqueToken(getBearerToken(request));
    const refreshToken = request.cookies && request.cookies[config.cookieName];
    const refreshHash = hashOpaqueToken(refreshToken);

    if (accessHash || refreshHash) {
      await pool.query(
        'UPDATE user_sessions SET revoked_at = NOW() ' +
        'WHERE revoked_at IS NULL AND (' +
          '($1::text IS NOT NULL AND access_token_hash = $1) OR ' +
          '($2::text IS NOT NULL AND refresh_token_hash = $2)' +
        ')',
        [accessHash, refreshHash]
      );
    }

    clearRefreshCookie(reply, config);
    reply.header('Cache-Control', 'no-store');
    return { ok: true };
  });

  app.get('/v1/auth/me', { preHandler: requireAuth }, async (request) => ({
    user: {
      id: request.auth.userId,
      username: request.auth.username,
      name: request.auth.name,
      role: request.auth.role,
      org: request.auth.organizationId,
      store: request.auth.storeId,
      isSuperAdmin: request.auth.isSuperAdmin
    }
  }));

  app.post('/v1/auth/change-password', { preHandler: requireAuth }, async (request, reply) => {
    const body = request.body && typeof request.body === 'object' ? request.body : {};
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    const found = await pool.query(
      'SELECT id, username, password_hash FROM users WHERE id = $1 AND is_active = TRUE',
      [request.auth.userId]
    );
    if (!found.rowCount || !await verifyPassword(found.rows[0].password_hash, currentPassword)) {
      return sendAuthError(reply, 401, 'INVALID_CREDENTIALS', 'Текущий пароль неверен.');
    }

    let passwordHash;
    try {
      passwordHash = await hashPassword(newPassword, found.rows[0].username);
    } catch (error) {
      return sendAuthError(reply, 400, 'WEAK_PASSWORD', error.message);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'UPDATE users SET password_hash = $1, password_reset_required = FALSE, updated_at_ms = $2 WHERE id = $3',
        [passwordHash, Date.now(), request.auth.userId]
      );
      await client.query(
        'UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [request.auth.userId]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const updated = await pool.query(
      'SELECT id, username, display_name, role, organization_id, store_id, is_super_admin ' +
      'FROM users WHERE id = $1',
      [request.auth.userId]
    );
    return issueSession(pool, reply, config, updated.rows[0]);
  });
}

module.exports = { registerAuthRoutes };
