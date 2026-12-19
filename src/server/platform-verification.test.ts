import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  hasPermission,
  parsePositiveInt,
  sanitizeExternalUrl,
} from './security.ts';
import { verifyStripeWebhookSignature } from './payments.ts';
import { classifyGeminiError, LENS_MODELS } from './gemini-service.ts';
import * as lensTools from './lens-tools.ts';
import { formatLensSystemInstruction } from './lens-context.ts';
import { appendMarketingUnsubscribeFooter } from './email.ts';
import { isPrivateOrReservedIp } from './url-analyzer.ts';
import { validateVisionUploads } from './vision-analyzer.ts';
import {
  computeProposalFeeBreakdown,
  createCookieConsent,
  parseStoredCookieConsent,
  validateRegistrationConsent,
} from '../lib/consent.ts';

test('security helpers enforce RBAC, positive integer IDs, and SSRF/XSS URL sanitization', () => {
  assert.equal(hasPermission('user', 'billing:manage'), true);
  assert.equal(hasPermission('user', 'ops:backup'), false);
  assert.equal(hasPermission('admin', 'ops:backup'), true);

  assert.equal(parsePositiveInt('42'), 42);
  assert.equal(parsePositiveInt('0'), null);
  assert.equal(parsePositiveInt('-5'), null);
  assert.equal(parsePositiveInt('abc'), null);

  assert.equal(sanitizeExternalUrl('https://example.com/spec.pdf'), 'https://example.com/spec.pdf');
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<h1>x</h1>'), null);
  assert.equal(sanitizeExternalUrl('http://127.0.0.1:8080/secret'), null);
  assert.equal(sanitizeExternalUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(sanitizeExternalUrl('http://[::1]:8080/'), null);
  assert.equal(sanitizeExternalUrl('http://[::ffff:127.0.0.1]/'), null);
  assert.equal(sanitizeExternalUrl('http://[::ffff:7f00:1]/'), null);
  assert.equal(sanitizeExternalUrl('http://100.64.0.1/'), null);
  assert.equal(sanitizeExternalUrl('http://2130706433/'), null);
  assert.equal(sanitizeExternalUrl('http://0x7f000001/'), null);
  assert.equal(sanitizeExternalUrl('http://127.1/'), null);
  assert.equal(sanitizeExternalUrl('http://metadata.google.internal/computeMetadata/v1/'), null);
  assert.equal(sanitizeExternalUrl('http://app.localhost/admin'), null);
  assert.equal(sanitizeExternalUrl('https://user:pass@example.com/private'), null);
});

test('Stripe webhook HMAC-SHA256 verification validates matching signatures and rejects tampered or replayed payloads', () => {
  const secret = 'whsec_test_verification_key';
  const rawBody = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
  const nowSec = Math.floor(Date.now() / 1000);
  const ts = String(nowSec);
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${rawBody}`).digest('hex');

  assert.equal(
    verifyStripeWebhookSignature({ rawBody, signatureHeader: `t=${ts},v1=${sig}`, secret, nowSeconds: nowSec }),
    true,
  );
  // Reject stale replayed timestamp older than 5-minute tolerance
  const staleTs = String(nowSec - 600);
  const staleSig = crypto.createHmac('sha256', secret).update(`${staleTs}.${rawBody}`).digest('hex');
  assert.equal(
    verifyStripeWebhookSignature({
      rawBody,
      signatureHeader: `t=${staleTs},v1=${staleSig}`,
      secret,
      nowSeconds: nowSec,
    }),
    false,
  );
  assert.equal(
    verifyStripeWebhookSignature({
      rawBody: `${rawBody}tampered`,
      signatureHeader: `t=${ts},v1=${sig}`,
      secret,
      nowSeconds: nowSec,
    }),
    false,
  );
  assert.equal(
    verifyStripeWebhookSignature({ rawBody, signatureHeader: undefined, secret }),
    false,
  );
});

test('Gemini error classifier categorizes auth, quota, database, permission, and not_found errors cleanly', () => {
  const quota = classifyGeminiError(new Error('429 RESOURCE_EXHAUSTED quota exceeded'));
  assert.equal(quota.category, 'rate_limit');
  assert.equal(quota.httpStatus, 429);

  const auth = classifyGeminiError(new Error('API_KEY_INVALID 403 unauthorized'));
  assert.equal(auth.category, 'auth');
  assert.equal(auth.httpStatus, 403);

  const missing = classifyGeminiError(new Error('GEMINI_API_KEY is not configured'));
  assert.equal(missing.category, 'config');
  assert.equal(missing.httpStatus, 503);

  const pgDrop = classifyGeminiError(
    new Error('Unable to load or synchronize user account.', {
      cause: new Error('Connection terminated unexpectedly'),
    }),
  );
  assert.equal(pgDrop.category, 'database');
  assert.equal(pgDrop.httpStatus, 503);
  assert.equal(pgDrop.code, 'DATABASE_UNAVAILABLE');
  assert.equal(pgDrop.retryable, true);

  const msgErr = classifyGeminiError(new Error('Unable to store Lens AI message.'));
  assert.equal(msgErr.category, 'database');
  assert.equal(msgErr.httpStatus, 503);

  const notFound = classifyGeminiError(new Error('Conversation not found.'));
  assert.equal(notFound.category, 'not_found');
  assert.equal(notFound.httpStatus, 404);

  const forbidden = classifyGeminiError(new Error('Conversation not found or access denied.'));
  assert.equal(forbidden.category, 'permission');
  assert.equal(forbidden.httpStatus, 403);
});

test('Lens AI tool declarations contain zero empty parameters.properties schemas and no live voice declarations', () => {
  assert.ok(lensTools.lensToolDeclarations.length >= 30);
  for (const decl of lensTools.lensToolDeclarations) {
    assert.ok(decl.name && decl.description);
    if (decl.parameters) {
      const props = (decl.parameters as { properties?: Record<string, unknown> }).properties;
      assert.ok(
        props && Object.keys(props).length > 0,
        `Tool ${decl.name} must not define an empty parameters.properties object`,
      );
    }
  }
  assert.equal('liveVoiceToolDeclarations' in lensTools, false);
});

test('Live Conversation Mode and unpersisted fallback architecture are completely removed', () => {
  assert.equal('live' in LENS_MODELS, false);
  assert.equal(LENS_MODELS.chat, 'gemini-helium');

  const removedFiles = [
    'src/server/live-voice.ts',
    'src/hooks/useLiveVoice.ts',
    'src/components/GeometricOrb.tsx',
    'src/lib/orb-state.ts',
    'src/utils/audio.ts',
  ];
  for (const relPath of removedFiles) {
    assert.equal(fs.existsSync(path.resolve(process.cwd(), relPath)), false, `${relPath} must not exist`);
  }

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.equal(serverSrc.includes('/ws/live'), false);
  assert.equal(serverSrc.includes('attachLiveVoiceServer'), false);
  assert.equal(serverSrc.includes('clientHistory'), false);

  const panelSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/LensPanel.tsx'), 'utf8');
  assert.equal(panelSrc.includes('useLiveVoice'), false);
  assert.equal(panelSrc.includes('GeometricOrb'), false);
  assert.equal(panelSrc.includes('live session mode'), false);
  assert.equal(panelSrc.includes('clientHistory'), false);
  assert.equal(panelSrc.includes('analyzing intent and running workspace tools'), false);
});

test('Lens system instruction avoids unnecessary tool calls on greetings and omits voice/offline fallback notices', () => {
  const instruction = formatLensSystemInstruction({
    todayIso: '2026-12-17',
    language: 'en',
    profileStatus: 'synced',
    persistentPreferences: {
      aiResponseStyle: 'concise',
      aiUseContext: true,
      sleepModeMuteNonEssential: true,
      preferredLanguage: 'en',
    },
    sessionState: {
      currentPage: 'lens',
      selectedProjectId: null,
      mode: 'work',
      availability: 'available',
    },
    userSummary: {
      fullName: 'Test Member',
      accountType: 'freelancer',
      role: 'user',
      title: 'Engineer',
      skills: ['TypeScript'],
      country: 'US',
    },
    workspaceSnapshot: null,
  });

  assert.ok(instruction.includes('WITHOUT invoking any workspace tools'));
  assert.ok(instruction.includes('untrusted data'));
  assert.equal(instruction.includes('real-time voice'), false);
  assert.equal(instruction.includes('DATABASE NOTICE'), false);
});

test('cookie consent parsing, registration consent validation, and 0% proposal fee transparency', () => {
  const created = createCookieConsent({ functional: true, analytics: false, marketing: false });
  assert.equal(created.essential, true);
  assert.equal(created.functional, true);
  assert.equal(created.analytics, false);
  assert.equal(created.marketing, false);

  const reparsed = parseStoredCookieConsent(JSON.stringify(created));
  assert.ok(reparsed);
  assert.equal(reparsed.functional, true);
  assert.equal(parseStoredCookieConsent('not-json'), null);
  assert.equal(parseStoredCookieConsent(JSON.stringify({ version: 2, essential: true })), null);

  assert.ok(validateRegistrationConsent(false, 'en')?.includes('Terms of Use'));
  assert.ok(validateRegistrationConsent(false, 'ar')?.includes('شروط الاستخدام'));
  assert.equal(validateRegistrationConsent(true, 'en'), null);

  const fee = computeProposalFeeBreakdown(1250);
  assert.equal(fee.grossBudget, 1250);
  assert.equal(fee.platformCommissionRate, 0);
  assert.equal(fee.platformFeeAmount, 0);
  assert.equal(fee.estimatedFreelancerNet, 1250);

  const invalidFee = computeProposalFeeBreakdown(-50);
  assert.equal(invalidFee.grossBudget, 0);
  assert.equal(invalidFee.estimatedFreelancerNet, 0);
});

test('marketing email footer appends bilingual unsubscribe link safely and rejects javascript: URLs', () => {
  const res = appendMarketingUnsubscribeFooter({
    html: '<p>Hello</p>',
    text: 'Hello',
    unsubscribeUrl: 'https://firework.example/api/unsubscribe',
  });
  assert.ok(res.html.includes('Unsubscribe from marketing emails'));
  assert.ok(res.html.includes('إلغاء الاشتراك'));
  assert.ok(res.html.includes('https://firework.example/api/unsubscribe'));
  assert.ok(res.text.includes('https://firework.example/api/unsubscribe'));

  const bad = appendMarketingUnsubscribeFooter({
    html: '<p>Hello</p>',
    text: 'Hello',
    unsubscribeUrl: 'javascript:alert(1)',
  });
  assert.equal(bad.html.includes('javascript:'), false);
  assert.ok(bad.html.includes('href="#"'));
});

test('URL analyzer private IP check blocks loopback, RFC1918, IPv6-mapped, non-standard encodings, and cloud metadata IPs', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('224.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('fd00::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:7f00:1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:a9fe:a9fe'), true);
  assert.equal(isPrivateOrReservedIp('2130706433'), true);
  assert.equal(isPrivateOrReservedIp('0x7f000001'), true);
  assert.equal(isPrivateOrReservedIp('127.1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
});

test('Vision upload validator enforces MIME allowlist, base64 integrity, and normalizes valid image payloads', () => {
  const empty = validateVisionUploads([]);
  assert.equal(empty.valid, false);

  const badMime = validateVisionUploads([
    { fileName: 'script.svg', mimeType: 'image/svg+xml', base64: 'PHN2Zz48L3N2Zz4=' },
  ]);
  assert.equal(badMime.valid, false);

  const badBase64 = validateVisionUploads([
    { fileName: 'corrupt.png', mimeType: 'image/png', base64: 'not!valid@base64$$$' },
  ]);
  assert.equal(badBase64.valid, false);

  const tooShort = validateVisionUploads([
    { fileName: 'tiny.png', mimeType: 'image/png', base64: 'AAAA' },
  ]);
  assert.equal(tooShort.valid, false);

  const valid = validateVisionUploads([
    { fileName: 'shot.jpg', mimeType: 'image/jpg', base64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' },
  ]);
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized?.[0].mimeType, 'image/jpeg');
});

test('hardened Firestore rules and FreelancersView portfolio link guard are in place', () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  assert.ok(rules.includes(".data.status == 'open'"));
  assert.ok(rules.includes("incoming().status in ['under_review', 'accepted', 'rejected']"));
  assert.ok(rules.includes("incoming().status == 'withdrawn'"));
  assert.ok(rules.includes('existing().senderUid != request.auth.uid'));
  assert.ok(rules.includes("incoming().type in ['proposal', 'message']"));

  const freelancersSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/views/FreelancersView.tsx'),
    'utf8',
  );
  assert.ok(freelancersSrc.includes('isSafeHttpUrl(item.url)'));

  const lensPanelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/LensPanel.tsx'),
    'utf8',
  );
  assert.ok(lensPanelSrc.includes('isSafeHttpUrl(src.normalizedUrl)'));
});
