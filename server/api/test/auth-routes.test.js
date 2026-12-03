'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { buildApp } = require('../src/app');
const { hashPassword } = require('../src/auth/passwords');
const { hashOpaqueToken } = require('../src/auth/crypto');

const TEST_PASSWORD = 'Correct-Horse-Battery-42';
const TEST_ORIGIN = 'http://localhost:5173';

function createMockPool(user, sessions) {
  const failedAttempts = [];
  const createdUsers = [];
  return {
    failedAttempts,
    createdUsers,
    sessions,
    async query(sql, params = []) {
      const text = String(sql).replace(/\s+/g, ' ').trim();

      if (text.startsWith('SELECT COUNT(*)::int AS total FROM auth_login_attempts')) {
        return { rows: [{ total: failedAttempts.length }], rowCount: 1 };
      }

      if (text.startsWith('SELECT id, username, display_name, role, organization_id, store_id, is_super_admin, is_active, password_hash, password_reset_required FROM users WHERE username')) {
        return {
          rows: user && params[0] === user.username ? [{ ...user }] : [],
          rowCount: user && params[0] === user.username ? 1 : 0
        };
      }

      if (text.startsWith('SELECT id FROM organizations WHERE id = $1')) {
        return { rows: params[0] === user.organization_id ? [{ id: params[0] }] : [], rowCount: params[0] === user.organization_id ? 1 : 0 };
      }

      if (text.startsWith('SELECT id FROM stores WHERE id = $1 AND organization_id = $2')) {
        const valid = params[0] === 'store_main' && params[1] === user.organization_id;
        return { rows: valid ? [{ id: params[0] }] : [], rowCount: valid ? 1 : 0 };
      }

      if (text.startsWith('INSERT INTO users(')) {
        createdUsers.push({
          id: params[0],
          username: params[1],
          display_name: params[2],
          role: params[3],
          organization_id: params[4],
          store_id: params[5],
          is_super_admin: false,
          is_active: true,
          password_hash: null,
          password_reset_required: true
        });
        return { rows: [], rowCount: 1 };
      }

      if (text.startsWith('SELECT id, username, display_name, role, organization_id, store_id, is_super_admin, is_active, password_reset_required, created_at_ms, updated_at_ms FROM users WHERE')) {
        const rows = [user, ...createdUsers].filter((item) => !params[0] || item.organization_id === params[0]);
        return { rows: rows.map((item) => ({ ...item })), rowCount: rows.length };
      }

      if (text.startsWith('INSERT INTO auth_login_attempts')) {
        failedAttempts.push(params[0]);
        return { rows: [], rowCount: 1 };
      }

      if (text.startsWith('DELETE FROM auth_login_attempts')) {
        failedAttempts.length = 0;
        return { rows: [], rowCount: 1 };
      }

      if (text.startsWith('INSERT INTO user_sessions')) {
        sessions.push({
          id: params[0],
          user_id: params[1],
          access_token_hash: params[2],
          access_expires_at: params[3],
          refresh_token_hash: params[4],
          expires_at: params[5],
          revoked_at: null
        });
        return { rows: [], rowCount: 1 };
      }

      if (text.startsWith('SELECT s.id AS session_id, u.id, u.username, u.display_name, u.role, u.organization_id, u.store_id, u.is_super_admin FROM user_sessions s') && !text.includes('s.access_token_hash')) {
        const session = sessions.find((item) =>
          item.refresh_token_hash === params[0] &&
          item.expires_at > new Date() &&
          !item.revoked_at
        );
        if (!session || !user || !user.is_active || user.password_reset_required) {
          return { rows: [], rowCount: 0 };
        }
        return {
          rows: [{
            session_id: session.id,
            id: user.id,
            username: user.username,
            display_name: user.display_name,
            role: user.role,
            organization_id: user.organization_id,
            store_id: user.store_id,
            is_super_admin: user.is_super_admin
          }],
          rowCount: 1
        };
      }

      if (text.startsWith('UPDATE user_sessions SET access_token_hash =')) {
        const session = sessions.find((item) =>
          item.id === params[4] &&
          item.refresh_token_hash === params[5] &&
          !item.revoked_at
        );
        if (!session) return { rows: [], rowCount: 0 };
        session.access_token_hash = params[0];
        session.access_expires_at = params[1];
        session.refresh_token_hash = params[2];
        session.expires_at = params[3];
        return { rows: [], rowCount: 1 };
      }

      if (text.startsWith('SELECT s.id AS session_id, u.id, u.username, u.display_name, u.role, u.organization_id, u.store_id, u.is_super_admin FROM user_sessions s') &&
          text.includes('s.access_token_hash')) {
        const session = sessions.find((item) => item.access_token_hash === params[0] && !item.revoked_at);
        if (!session || !user || !user.is_active || user.password_reset_required) {
          return { rows: [], rowCount: 0 };
        }
        return {
          rows: [{
            session_id: session.id,
            id: user.id,
            username: user.username,
            display_name: user.display_name,
            role: user.role,
            organization_id: user.organization_id,
            store_id: user.store_id,
            is_super_admin: user.is_super_admin
          }],
          rowCount: 1
        };
      }

      if (text.startsWith('UPDATE user_sessions SET revoked_at = NOW()') && text.includes('access_token_hash')) {
        const [accessHash, refreshHash] = params;
        let count = 0;
        for (const session of sessions) {
          if (!session.revoked_at &&
              ((accessHash && session.access_token_hash === accessHash) ||
               (refreshHash && session.refresh_token_hash === refreshHash))) {
            session.revoked_at = new Date();
            count += 1;
          }
        }
        return { rows: [], rowCount: count };
      }

      throw new Error('Unexpected mock SQL: ' + text);
    },
    async connect() {
      throw new Error('Transaction connection is not used by these tests.');
    }
  };
}

let app;
let pool;
let user;
let sessions;

test.before(async () => {
  const passwordHash = await hashPassword(TEST_PASSWORD, 'owner');
  user = {
    id: 'user_owner',
    username: 'owner',
    display_name: 'Owner',
    role: 'admin',
    organization_id: 'org_main',
    store_id: null,
    is_super_admin: true,
    is_active: true,
    password_hash: passwordHash,
    password_reset_required: false
  };
  sessions = [];
  pool = createMockPool(user, sessions);
  const config = {
    appOrigins: [TEST_ORIGIN],
    authHashSecret: '0123456789abcdef0123456789abcdef',
    cookieName: 'easy_refresh',
    cookieDomain: undefined,
    cookieSameSite: 'lax',
    cookieSecure: false,
    accessTokenTtlSeconds: 900,
    refreshTokenTtlDays: 30,
    loginAttemptWindowMinutes: 15,
    loginAttemptLimit: 12,
    nodeEnv: 'test'
  };
  app = await buildApp({ pool, config });
});

test.after(async () => {
  if (app) await app.close();
});

test('login issues an opaque access token and an HttpOnly refresh cookie', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    headers: { origin: TEST_ORIGIN },
    payload: { username: 'owner', password: TEST_PASSWORD }
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.match(body.accessToken, /^[A-Za-z0-9_-]{40,}$/);
  assert.equal(body.tokenType, 'Bearer');
  assert.equal(body.user.id, user.id);
  assert.equal(Object.hasOwn(body.user, 'password'), false);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].access_token_hash, hashOpaqueToken(body.accessToken));
  assert.notEqual(sessions[0].access_token_hash, body.accessToken);

  const cookie = response.headers['set-cookie'];
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /easy_refresh=/);
});

test('login rejects wrong credentials and counts the failed attempt', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    headers: { origin: TEST_ORIGIN },
    payload: { username: 'owner', password: 'not-the-password' }
  });

  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, 'INVALID_CREDENTIALS');
  assert.equal(pool.failedAttempts.length, 1);
});

test('refresh rotates refresh cookie and access token; logout revokes session', async () => {
  const login = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    headers: { origin: TEST_ORIGIN },
    payload: { username: 'owner', password: TEST_PASSWORD }
  });
  assert.equal(login.statusCode, 200);

  const firstCookie = String(login.headers['set-cookie']).split(';')[0];
  const firstAccess = login.json().accessToken;

  const refresh = await app.inject({
    method: 'POST',
    url: '/v1/auth/refresh',
    headers: { origin: TEST_ORIGIN, cookie: firstCookie }
  });
  assert.equal(refresh.statusCode, 200);
  const secondCookie = String(refresh.headers['set-cookie']).split(';')[0];
  const secondAccess = refresh.json().accessToken;
  assert.notEqual(secondCookie, firstCookie);
  assert.notEqual(secondAccess, firstAccess);

  const me = await app.inject({
    method: 'GET',
    url: '/v1/auth/me',
    headers: { authorization: 'Bearer ' + secondAccess, origin: TEST_ORIGIN }
  });
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().user.username, 'owner');

  const logout = await app.inject({
    method: 'POST',
    url: '/v1/auth/logout',
    headers: {
      origin: TEST_ORIGIN,
      cookie: secondCookie,
      authorization: 'Bearer ' + secondAccess
    }
  });
  assert.equal(logout.statusCode, 200);

  const afterLogout = await app.inject({
    method: 'GET',
    url: '/v1/auth/me',
    headers: { authorization: 'Bearer ' + secondAccess, origin: TEST_ORIGIN }
  });
  assert.equal(afterLogout.statusCode, 401);
});

test('browser requests from an unapproved origin are rejected', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    headers: { origin: 'https://attacker.invalid' },
    payload: { username: 'owner', password: TEST_PASSWORD }
  });
  assert.equal(response.statusCode, 403);
});



test('admin creates a reset-required employee and reads only scoped users', async () => {
  const login = await app.inject({
    method: 'POST',
    url: '/v1/auth/login',
    headers: { origin: TEST_ORIGIN },
    payload: { username: 'owner', password: TEST_PASSWORD }
  });
  assert.equal(login.statusCode, 200);
  const accessToken = login.json().accessToken;

  const create = await app.inject({
    method: 'POST',
    url: '/v1/admin/users',
    headers: {
      origin: TEST_ORIGIN,
      authorization: 'Bearer ' + accessToken
    },
    payload: {
      username: 'seller-one',
      name: 'Seller One',
      role: 'seller',
      organizationId: 'org_main',
      storeId: 'store_main'
    }
  });
  assert.equal(create.statusCode, 201);
  assert.equal(create.json().user.passwordResetRequired, true);
  assert.equal(create.json().user.isSuperAdmin, false);
  assert.equal(Object.hasOwn(create.json().user, 'password'), false);

  const list = await app.inject({
    method: 'GET',
    url: '/v1/admin/users',
    headers: {
      origin: TEST_ORIGIN,
      authorization: 'Bearer ' + accessToken
    }
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().users.some((item) => item.username === 'seller-one'), true);

  const foreignStore = await app.inject({
    method: 'POST',
    url: '/v1/admin/users',
    headers: {
      origin: TEST_ORIGIN,
      authorization: 'Bearer ' + accessToken
    },
    payload: {
      username: 'seller-two',
      name: 'Seller Two',
      role: 'seller',
      organizationId: 'org_main',
      storeId: 'store_outside'
    }
  });
  assert.equal(foreignStore.statusCode, 400);
  assert.equal(foreignStore.json().error, 'INVALID_STORE');
});


test('ordinary admins cannot create other admin accounts', async () => {
  user.is_super_admin = false;
  try {
    const login = await app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { origin: TEST_ORIGIN },
      payload: { username: 'owner', password: TEST_PASSWORD }
    });
    assert.equal(login.statusCode, 200);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/admin/users',
      headers: {
        origin: TEST_ORIGIN,
        authorization: 'Bearer ' + login.json().accessToken
      },
      payload: {
        username: 'unexpected-admin',
        name: 'Unexpected Admin',
        role: 'admin',
        organizationId: 'org_main'
      }
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error, 'ROLE_FORBIDDEN');
  } finally {
    user.is_super_admin = true;
  }
});
