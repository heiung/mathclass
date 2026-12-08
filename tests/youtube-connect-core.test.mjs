import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAuthorization,
  exchangeCode,
  validState,
  validateClient,
  youtubeScope,
  redirectUri,
  officialEmail
} from '../scripts/youtube-connect-core.mjs';

const clientId = '000000000000-example123.apps.googleusercontent.com';
const clientSecret = 'fake-secret';

test('YouTube setup requests youtube scope with PKCE, state, and official account hint', () => {
  const flow = createAuthorization({ clientId });
  const url = new URL(flow.url);
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.ok(url.searchParams.get('scope').split(' ').includes(youtubeScope));
  assert.equal(url.searchParams.get('redirect_uri'), redirectUri);
  assert.equal(url.searchParams.get('login_hint'), officialEmail);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(validState(flow.state, flow.state));
  assert.equal(validState(flow.state, 'x'.repeat(43)), false);

  assert.deepEqual(
    validateClient({ web: { client_id: clientId, client_secret: clientSecret, redirect_uris: [redirectUri] } }),
    { clientId, clientSecret }
  );
  assert.throws(() =>
    validateClient({ web: { client_id: clientId, client_secret: clientSecret, redirect_uris: ['https://evil.example'] } })
  );
  assert.throws(() =>
    validateClient({ web: { client_id: '999-example123.apps.googleusercontent.com', client_secret: clientSecret, redirect_uris: [redirectUri] } })
  );
});

test('YouTube setup exchanges code with Google and rejects Drive scopes or missing refresh token', async () => {
  let call;
  const opts = { clientId, clientSecret, code: 'fake-code', verifier: 'fake-verifier' };
  const fetchImpl = async (url, init) => {
    call = { url, init };
    return Response.json({
      access_token: 'fake-access',
      refresh_token: 'fake-refresh',
      token_type: 'Bearer',
      scope: `${youtubeScope} openid email`
    });
  };
  assert.deepEqual(await exchangeCode({ ...opts, fetchImpl }), {
    accessToken: 'fake-access',
    refreshToken: 'fake-refresh'
  });
  assert.equal(call.url, 'https://oauth2.googleapis.com/token');
  assert.equal(call.init.redirect, 'error');

  for (const token of [
    { access_token: 'a', token_type: 'Bearer', scope: youtubeScope },
    { access_token: 'a', refresh_token: 'r', token_type: 'Bearer', scope: `${youtubeScope} https://www.googleapis.com/auth/drive` },
    { access_token: 'a', refresh_token: 'r', token_type: 'Bearer', scope: 'openid email' }
  ]) {
    await assert.rejects(
      exchangeCode({ ...opts, fetchImpl: async () => Response.json(token) }),
      (e) => e.name === 'ConnectError' && !e.message.includes('fake')
    );
  }
});
