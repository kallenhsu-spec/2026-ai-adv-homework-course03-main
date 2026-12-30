const request = require('supertest');
const app = require('../app');

// Bind to 127.0.0.1 explicitly. supertest's default listens on "::" and then connects to 127.0.0.1,
// so a port another local program already holds on 127.0.0.1 would receive our test requests.
const server = app.listen(0, '127.0.0.1');
server.unref();
server.locals = app.locals;
// listen() with a host is asynchronous. A request made before it is ready would make supertest
// listen again on "::" and close the server afterwards, so every test file waits here first.
beforeAll(() => (server.listening ? null : new Promise((resolve) => server.once('listening', resolve))));

/**
 * Login with the seed admin account and return the JWT token.
 */
async function getAdminToken() {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'admin@hexschool.com', password: '12345678' });
  return res.body.data.token;
}

/**
 * Register a new user and return { token, user }.
 */
async function registerUser(overrides = {}) {
  const email = overrides.email || `test-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`;
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      email,
      password: overrides.password || 'password123',
      name: overrides.name || '測試使用者',
    });
  return { token: res.body.data.token, user: res.body.data.user };
}

module.exports = { app: server, request, getAdminToken, registerUser };
