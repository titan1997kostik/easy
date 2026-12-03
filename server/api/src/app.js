'use strict';

const Fastify = require('fastify');
const cors = require('@fastify/cors');
const helmet = require('@fastify/helmet');
const cookie = require('@fastify/cookie');
const rateLimit = require('@fastify/rate-limit');
const { registerAuthRoutes } = require('./routes/auth');

async function buildApp({ pool, config }) {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || 'info',
      redact: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.body.password',
        'req.body.currentPassword',
        'req.body.newPassword',
        'req.body.refreshToken',
        'req.body.inviteToken'
      ]
    },
    bodyLimit: 1024 * 1024
  });

  await app.register(cookie);
  await app.register(helmet, { global: true });
  await app.register(rateLimit, { global: false });
  await app.register(cors, {
    origin(origin, callback) {
      if (!origin || config.appOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Device-Id']
  });

  // CORS is not an authorization mechanism. Reject browser requests from
  // unexpected origins, including cookie-based refresh and invite activation.
  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && !config.appOrigins.includes(origin)) {
      return reply.code(403).send({ error: 'ORIGIN_FORBIDDEN', message: 'Источник запроса не разрешён.' });
    }
  });

  app.setNotFoundHandler(async (_request, reply) => {
    return reply.code(404).send({ error: 'NOT_FOUND', message: 'Маршрут не найден' });
  });

  app.setErrorHandler(async (error, request, reply) => {
    request.log.error({ err: error }, 'Unhandled API error');
    const statusCode = error.statusCode && error.statusCode >= 400 && error.statusCode < 600 ? error.statusCode : 500;
    return reply.code(statusCode).send({
      error: statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
      message: statusCode >= 500 ? 'Внутренняя ошибка сервера' : error.message
    });
  });

  await registerAuthRoutes(app, { pool, config });

  app.get('/health/live', async () => ({ ok: true, service: 'easy-yandex-api' }));

  app.get('/health/ready', async (request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { ok: true, database: 'ready' };
    } catch (error) {
      request.log.error({ err: error }, 'Database readiness check failed');
      return reply.code(503).send({ ok: false, database: 'unavailable' });
    }
  });

  return app;
}

module.exports = { buildApp };
