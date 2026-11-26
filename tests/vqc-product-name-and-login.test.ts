import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('the product is called just VQC: no version in the tab title or on any screen', () => {
  assert.match(src('index.html'), /<title>VQC<\/title>/);
  assert.match(src('src/App.tsx'), /document\.title = 'VQC';/);
  for (const f of ['src/App.tsx', 'src/components/LoginView.tsx', 'src/components/Navigation.tsx']) {
    assert.doesNotMatch(src(f), /APP_VERSION/, f);
  }
});

test('the login offers password recovery without revealing whether an account exists', () => {
  const login = src('src/components/LoginView.tsx');
  assert.match(login, /sendPasswordReset\(email\)/);
  assert.match(login, /Forgot password\?/);
  assert.match(login, /PixelFootballMascot/);
  const auth = src('src/auth/AuthContext.tsx');
  assert.match(auth, /sendPasswordResetEmail\(auth, email\.trim\(\)\)/);
  // only a malformed address, rate limiting or a network failure surface; "user-not-found" looks like success
  assert.match(auth, /auth\/invalid-email/);
  assert.doesNotMatch(auth, /auth\/user-not-found/);
});
