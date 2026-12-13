import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('../../src/auth/authUtils.ts', import.meta.url), 'utf8');
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const { validPassword, validUsername, safeReturnPath, authErrorMessage, signupErrorMessage, returnLinkError } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

test('usernames accept only 3–30 ASCII letters, numbers and underscores', () => {
  for (const value of ['abc', 'A_b123', 'X'.repeat(30), '123']) assert.equal(validUsername(value), true);
  for (const value of ['', 'ab', 'a'.repeat(31), 'alice-b', 'a b', 'élise', 'abc\n', 'a@b', null, 123]) assert.equal(validUsername(value), false);
});
test('login return paths cannot redirect to another origin or an auth loop', () => {
  for (const path of ['/brodle', '/brodle/create', '/brodle/create/classic', '/brodle/melodies', '/brodle/admin', '/energy-drinks', '/testing']) assert.equal(safeReturnPath(path), path);
  for (const path of ['https://evil.test', '//evil.test', '/\\evil.test', '/login', '/auth/reset-password', 'https://example.test/testing', '//example.test/testing', '/testing-other', '/testing/unknown', '/testing?next=https://example.test', null]) assert.equal(safeReturnPath(path), '/account');
});
test('raw Auth errors never expose credentials or internal details', () => {
  const sensitive = 'someone@example.test password=do-not-display';
  assert.doesNotMatch(authErrorMessage({ message: sensitive }), /someone|do-not-display/);
  assert.match(authErrorMessage({ code: 'email_not_confirmed' }), /Confirm your email/);
  assert.match(authErrorMessage({ status: 429 }), /Too many requests/);
  assert.match(authErrorMessage({ code: 'over_request_rate_limit' }), /Too many requests/);
  const emailLimit = authErrorMessage({ code: 'over_email_send_rate_limit', status: 429, message: sensitive });
  assert.match(emailLimit, /Too many emails/);
  assert.doesNotMatch(emailLimit, /a minute|someone|do-not-display/);
  assert.match(authErrorMessage({ code: 'invalid_credentials' }), /incorrect/);
});
test('confirmation and recovery errors handle both query and fragment returns', () => {
  assert.equal(returnLinkError('', '#access_token=opaque&type=recovery'), null);
  assert.match(returnLinkError('?error=access_denied&error_code=otp_expired', ''), /expired/);
  assert.match(returnLinkError('', '#error=access_denied&error_code=otp_expired'), /expired/);
  assert.doesNotMatch(returnLinkError('?error=private@example.test&error_description=secret', ''), /private|secret/);
});

test('signup constraint errors are helpful without exposing private database messages', () => {
  const message = signupErrorMessage({ status: 500, message: 'Database error saving new user: private@example.test' });
  assert.match(message, /username may already be taken/);
  assert.doesNotMatch(message, /private@example|Database error/);
  assert.match(signupErrorMessage({ code: 'weak_password' }), /stronger password/);
});

test('new passwords require length, both letter cases, a digit, and a supported symbol', () => {
  for (const password of ['SafePassword1!', 'ValidPass12!', 'A1!' + 'x'.repeat(125), 'Long password 2~']) assert.equal(validPassword(password), true);
  for (const password of ['', 'Short1!', 'lowercase123!', 'UPPERCASE123!', 'NoNumbersHere!', 'NoSymbols12345', 'NoSymbol12345 ', 'UnicodeOnly12🙂', 'A1!' + 'x'.repeat(126)]) assert.equal(validPassword(password), false);
});

test('brand-specific drink links survive login without permitting extra redirect parameters', () => {
  assert.equal(safeReturnPath('/energy-drinks?brand=Monster'),'/energy-drinks?brand=Monster');
  assert.equal(safeReturnPath('/energy-drinks?brand=Local%20%26%20Lime'),'/energy-drinks?brand=Local+%26+Lime');
  for(const path of ['/redbull?brand=','/redbull?brand=Monster&next=https://evil.test','/redbull?brand=Monster&brand=Red+Bull','/redbull?brand=Monster#https://evil.test','/redbull?brand='+'x'.repeat(61)]) assert.equal(safeReturnPath(path),'/account');
});

test('legacy drink return URLs normalize to the energy-drinks route', () => {
  assert.equal(safeReturnPath('/redbull'),'/energy-drinks');
  assert.equal(safeReturnPath('/redbull?brand=Monster'),'/energy-drinks?brand=Monster');
  assert.equal(safeReturnPath('/redbull?brand=Local%20%26%20Lime'),'/energy-drinks?brand=Local+%26+Lime');
  for(const path of ['/energy-drinks?brand=','/energy-drinks?brand=Monster&next=https://evil.test','/energy-drinks?brand=Monster#bad','/energy-drinks-other?brand=Monster','https://evil.test/energy-drinks?brand=Monster']) assert.equal(safeReturnPath(path),'/account');
});
