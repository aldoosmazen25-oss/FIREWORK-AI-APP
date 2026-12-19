import { recordLog } from './ops.ts';

export function isEmailServiceConfigured(): boolean {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const from = (process.env.EMAIL_FROM || '').trim();
  return apiKey.length > 0 && apiKey !== 're_...' && from.length > 0;
}

export function appendMarketingUnsubscribeFooter(params: {
  html: string;
  text?: string;
  unsubscribeUrl: string;
}): { html: string; text: string } {
  let safeHref = '#';
  try {
    const parsed = new URL(params.unsubscribeUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      safeHref = parsed.toString().replace(/["<>]/g, '');
    }
  } catch {
    safeHref = '#';
  }
  const htmlFooter = `
<hr style="border:none;border-top:1px solid #e5e0d8;margin:24px 0;" />
<p style="font-size:12px;color:#63574e;line-height:1.5;">
  You are receiving this message because you opted in to Firework AI updates.
  <a href="${safeHref}" style="color:#d64608;text-decoration:underline;">Unsubscribe from marketing emails</a>
  &nbsp;|&nbsp;
  <a href="${safeHref}" style="color:#d64608;text-decoration:underline;">إلغاء الاشتراك في الرسائل التسويقية</a>
</p>`;
  const textFooter = `\n\n---\nUnsubscribe from Firework AI marketing emails / إلغاء الاشتراك: ${safeHref}`;
  return {
    html: `${params.html}${htmlFooter}`,
    text: `${params.text ?? ''}${textFooter}`.trim(),
  };
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  category?: 'transactional' | 'marketing';
  unsubscribeUrl?: string;
}): Promise<{ id: string }> {
  if (!isEmailServiceConfigured()) {
    const err = new Error(
      'Transactional email provider is not configured. Set RESEND_API_KEY and EMAIL_FROM in Settings > Secrets.',
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const recipient = params.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    const err = new Error('Invalid recipient email address.') as Error & { status?: number };
    err.status = 400;
    throw err;
  }

  const isMarketing = params.category === 'marketing';
  const appOrigin = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  const resolvedUnsubUrl =
    params.unsubscribeUrl ||
    (appOrigin && appOrigin !== 'MY_APP_URL'
      ? `${appOrigin}/api/unsubscribe`
      : 'http://localhost:3000/api/unsubscribe');

  const content = isMarketing
    ? appendMarketingUnsubscribeFooter({
        html: params.html,
        text: params.text,
        unsubscribeUrl: resolvedUnsubUrl,
      })
    : { html: params.html, text: params.text };

  const headers: Record<string, string> | undefined = isMarketing
    ? {
        'List-Unsubscribe': `<${resolvedUnsubUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      }
    : undefined;

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM!.trim(),
      to: [recipient],
      subject: params.subject.trim().slice(0, 160),
      html: content.html,
      text: content.text,
      ...(headers ? { headers } : {}),
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    id?: string;
    message?: string;
  };

  if (!response.ok || !payload.id) {
    recordLog({
      level: 'error',
      category: 'email',
      message: `Email delivery failed: ${payload.message || response.status}`,
      statusCode: response.status,
    });
    throw new Error(payload.message || 'Transactional email delivery failed.');
  }

  recordLog({
    level: 'info',
    category: 'email',
    message: `Transactional email dispatched (${payload.id})`,
  });

  return { id: payload.id };
}
