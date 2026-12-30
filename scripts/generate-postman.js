// openapi.json -> postman/collection.json
const fs = require('fs');
const path = require('path');
const Converter = require('openapi-to-postmanv2');

const root = path.join(__dirname, '..');
const spec = JSON.parse(fs.readFileSync(path.join(root, 'openapi.json'), 'utf8'));
const outFile = path.join(root, 'postman', 'collection.json');

// "METHOD /path/:param" -> security requirement, taken from the spec so it stays the single source.
const security = new Map();
for (const [route, operations] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(operations)) {
    const key = `${method.toUpperCase()} ${route.replace(/\{(\w+)\}/g, ':$1')}`;
    security.set(key, (operation.security || []).flatMap(Object.keys));
  }
}

const saveToken = [{
  listen: 'test',
  script: {
    type: 'text/javascript',
    exec: [
      'if (pm.response.code === 200) {',
      "  pm.collectionVariables.set('token', pm.response.json().data.token);",
      '}',
    ],
  },
}];

function patch(item) {
  if (item.item) return item.item.forEach(patch);
  const { request } = item;
  const key = `${request.method} /${request.url.path.join('/')}`;
  if (!security.has(key)) throw new Error(`No OpenAPI operation for ${key}`);
  const schemes = security.get(key);

  request.header = (request.header || []).filter((h) => !/^(authorization|x-session-id)$/i.test(h.key));
  if (schemes.includes('sessionId')) request.header.push({ key: 'X-Session-Id', value: '{{sessionId}}' });
  // Requests without their own auth inherit the collection's Bearer token.
  if (schemes.includes('bearerAuth')) delete request.auth;
  else request.auth = { type: 'noauth' };
  if (key === 'POST /api/auth/login') {
    item.event = saveToken;
    request.body.raw = JSON.stringify({ email: 'admin@hexschool.com', password: '12345678' }, null, 2);
  }
}

Converter.convert({ type: 'json', data: spec }, { folderStrategy: 'Tags' }, (err, result) => {
  if (err || !result.result) throw new Error(err ? err.message : result.reason);
  const collection = result.output[0].data;
  collection.item.forEach(patch);
  collection.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] };
  collection.variable = [
    { key: 'baseUrl', value: 'http://localhost:3001' },
    { key: 'token', value: '' },
    { key: 'sessionId', value: 'postman-session' },
  ];
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, `${JSON.stringify(collection, null, 2)}\n`);
  JSON.parse(fs.readFileSync(outFile, 'utf8'));
  console.log(`postman/collection.json generated (${security.size} requests)`);
});
