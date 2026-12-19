import crypto from 'crypto';
import { recordLog } from './ops.ts';

export interface BillingPlan {
  id: 'starter' | 'pro' | 'enterprise';
  nameEn: string;
  nameAr: string;
  priceMonthlyUsd: number;
  currency: 'usd';
  featuresEn: string[];
  featuresAr: string[];
}

export const BILLING_PLANS: readonly BillingPlan[] = [
  {
    id: 'starter',
    nameEn: 'Starter',
    nameAr: 'الباقة الأساسية',
    priceMonthlyUsd: 0,
    currency: 'usd',
    featuresEn: [
      'Up to 3 active projects & proposals',
      'Standard Lens AI workspace assistant',
      'Firestore task & milestone tracking',
    ],
    featuresAr: [
      'حتى 3 مشاريع وعروض نشطة',
      'مساعد لينز AI القياسي لمساحة العمل',
      'إدارة المهام والمعالم عبر قاعدة بيانات Firestore',
    ],
  },
  {
    id: 'pro',
    nameEn: 'Pro Workspace',
    nameAr: 'مساحة العمل الاحترافية',
    priceMonthlyUsd: 29,
    currency: 'usd',
    featuresEn: [
      'Unlimited projects, proposals & client workspaces',
      'Priority Lens AI streaming, URL intelligence & AI Vision',
      'Google Workspace native automation & priority support',
    ],
    featuresAr: [
      'مشاريع وعروض ومساحات عمل غير محدودة',
      'أولوية البث المباشر للينز AI وتحليل الروابط والرؤية الذكية',
      'تكامل كامل مع Google Workspace ودعم فني ذو أولوية',
    ],
  },
  {
    id: 'enterprise',
    nameEn: 'Enterprise',
    nameAr: 'باقة المؤسسات',
    priceMonthlyUsd: 99,
    currency: 'usd',
    featuresEn: [
      'Dedicated RBAC controls & compliance audit exports',
      'Automated database backup snapshots & alerts',
      'Custom domain, SLA & priority engineering support',
    ],
    featuresAr: [
      'صلاحيات مؤسسية متقدمة وتصدير سجلات التدقيق',
      'نسخ احتياطي تلقائي لقاعدة البيانات وتنبيهات فورية',
      'نطاق مخصص واتفاقية مستوى خدمة ودعم هندسي مباشر',
    ],
  },
] as const;

export function isStripeConfigured(): boolean {
  const key = (process.env.STRIPE_SECRET_KEY || '').trim();
  return key.length > 0 && key !== 'sk_test_...';
}

export function verifyStripeWebhookSignature(params: {
  rawBody: string;
  signatureHeader?: string;
  secret?: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): boolean {
  const secret = (params.secret ?? process.env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  if (!secret || !params.signatureHeader) return false;

  const parts = Object.fromEntries(
    params.signatureHeader.split(',').map((kv) => {
      const idx = kv.indexOf('=');
      if (idx === -1) return [kv.trim(), ''];
      return [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()];
    }),
  );

  const timestamp = parts.t;
  const signature = parts.v1;
  if (!timestamp || !signature || !/^\d+$/.test(timestamp)) return false;

  const tolerance = params.toleranceSeconds ?? 300;
  if (tolerance > 0) {
    const nowSec = params.nowSeconds ?? Math.floor(Date.now() / 1000);
    const tsNum = Number(timestamp);
    if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > tolerance) {
      return false;
    }
  }

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${params.rawBody}`)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function createStripeCheckoutSession(params: {
  planId: BillingPlan['id'];
  userEmail: string;
  userUid: string;
  originUrl: string;
}): Promise<{ checkoutUrl: string; sessionId: string }> {
  if (!isStripeConfigured()) {
    const err = new Error(
      'Stripe is not configured yet. Add STRIPE_SECRET_KEY in Settings > Secrets to enable live checkout.',
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const plan = BILLING_PLANS.find((p) => p.id === params.planId);
  if (!plan || plan.priceMonthlyUsd <= 0) {
    const err = new Error('Select a paid plan to start a checkout session.') as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const body = new URLSearchParams({
    mode: 'subscription',
    customer_email: params.userEmail,
    success_url: `${params.originUrl}/?billing=success&plan=${plan.id}`,
    cancel_url: `${params.originUrl}/?billing=cancelled`,
    'metadata[uid]': params.userUid,
    'metadata[planId]': plan.id,
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': plan.currency,
    'line_items[0][price_data][unit_amount]': String(plan.priceMonthlyUsd * 100),
    'line_items[0][price_data][recurring][interval]': 'month',
    'line_items[0][price_data][product_data][name]': `Firework AI — ${plan.nameEn}`,
  });

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY!.trim()}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  const payload = (await response.json()) as {
    id?: string;
    url?: string;
    error?: { message?: string };
  };

  if (!response.ok || !payload.url || !payload.id) {
    recordLog({
      level: 'error',
      category: 'billing',
      message: `Stripe checkout session failed: ${payload.error?.message || response.status}`,
      statusCode: response.status,
    });
    throw new Error(payload.error?.message || 'Unable to create Stripe checkout session.');
  }

  recordLog({
    level: 'info',
    category: 'billing',
    message: `Created Stripe checkout session ${payload.id} for plan ${plan.id}`,
  });

  return { checkoutUrl: payload.url, sessionId: payload.id };
}
