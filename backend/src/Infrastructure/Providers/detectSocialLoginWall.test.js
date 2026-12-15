import test from 'node:test';
import assert from 'node:assert/strict';
import { detectLoginRequired } from './detectSocialLoginWall.js';

test('detects social platform login routes', () => {
  assert.equal(detectLoginRequired({ url: 'https://www.instagram.com/accounts/login/' }), true);
  assert.equal(detectLoginRequired({ url: 'https://www.facebook.com/login/' }), true);
  assert.equal(detectLoginRequired({ url: 'https://www.tiktok.com/login' }), true);
});

test('detects explicit login walls and password forms', () => {
  assert.equal(detectLoginRequired({ url: 'https://www.facebook.com/example', html: '<h1>Log in to continue</h1>' }), true);
  assert.equal(detectLoginRequired({ url: 'https://www.instagram.com/example/', html: '<form><input type="password"></form>' }), true);
});

test('does not classify ordinary public page HTML as a login wall', () => {
  assert.equal(detectLoginRequired({
    url: 'https://www.facebook.com/example',
    title: 'Example public page',
    html: '<html><body><h1>Example</h1><p>Public business information</p></body></html>',
  }), false);
});
