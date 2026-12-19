import React, { useEffect, useState } from 'react';
import {
  Cookie,
  Database,
  FileText,
  KeyRound,
  LifeBuoy,
  Lock,
  Mail,
  Scale,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import {
  LEGAL_TAB_EVENT,
  openCookiePreferencesDialog,
  type LegalTabId,
} from '../lib/consent';

const SUPPORT_EMAIL = 'aldoosmazen25@gmail.com';

export function PrivacyPolicyView() {
  const { language, setActivePage, firebaseUser, profile, setAuthModalOpen, pushToast } = useApp();
  const isAr = language === 'ar';

  const [activeTab, setActiveTab] = useState<LegalTabId>(() => {
    if (typeof window !== 'undefined') {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab === 'privacy' || tab === 'terms' || tab === 'cookies' || tab === 'support') {
        return tab;
      }
    }
    return 'privacy';
  });

  // Technical Support Form state
  const [supportEmail, setSupportEmail] = useState('');
  const [supportCategory, setSupportCategory] = useState('technical');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportBusy, setSupportBusy] = useState(false);
  const [supportReceipt, setSupportReceipt] = useState<string | null>(null);

  // Personal Data Deletion Request state
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteReceipt, setDeleteReceipt] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.email || firebaseUser?.email) {
      setSupportEmail((prev) => prev || profile?.email || firebaseUser?.email || '');
    }
  }, [profile?.email, firebaseUser?.email]);

  useEffect(() => {
    const onTabSwitch = (e: Event) => {
      const next = (e as CustomEvent<LegalTabId>).detail;
      if (next === 'privacy' || next === 'terms' || next === 'cookies' || next === 'support') {
        setActiveTab(next);
      }
    };
    window.addEventListener(LEGAL_TAB_EVENT, onTabSwitch);
    return () => window.removeEventListener(LEGAL_TAB_EVENT, onTabSwitch);
  }, []);

  const tabs: Array<{ id: LegalTabId; label: string; icon: React.ReactNode }> = [
    {
      id: 'privacy',
      label: isAr ? 'سياسة الخصوصية' : 'Privacy Policy',
      icon: <ShieldCheck className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'terms',
      label: isAr ? 'شروط الاستخدام' : 'Terms of Use',
      icon: <Scale className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'cookies',
      label: isAr ? 'سياسة الكوكيز' : 'Cookie Policy',
      icon: <Cookie className="h-4 w-4" aria-hidden="true" />,
    },
    {
      id: 'support',
      label: isAr ? 'الدعم الفني والتواصل' : 'Support & Contact',
      icon: <LifeBuoy className="h-4 w-4" aria-hidden="true" />,
    },
  ];

  const privacySections = isAr
    ? [
        {
          icon: UserCheck,
          title: '1. البيانات التي نجمعها وسبب استخدامها',
          body: 'نجمع فقط البيانات اللازمة لتشغيل منصة العمل الحر: معرّف المصادقة، الاسم الكامل، البريد الإلكتروني، صورة الحساب (إن وجدت)، التخصص، المهارات، الأعمال السابقة، والمحتوى الذي تنشئه طوعاً (المشاريع، العروض، المهام، الرسائل المباشرة، وجلسات لينز AI). نستخدم هذه البيانات لتشغيل ملفك المهني ومطابقة المشاريع وتأمين الحساب فقط، ولا نبيع بياناتك لأي جهة خارجية.',
        },
        {
          icon: Database,
          title: '2. تخزين البيانات وأمان الخادم',
          body: 'تُحفظ سجلات المنصة في قاعدة بيانات Firebase Cloud Firestore مع التحقق من الهوية وقواعد أمان Firestore وصلاحيات الوصول (RBAC). تبقى جميع المفاتيح السرية (مثل Gemini API وإعدادات الخادم) على الخادم حصراً ولا تُكشف في المتصفح مطلقاً.',
        },
        {
          icon: KeyRound,
          title: '3. لينز AI وتكامل Google Workspace الاختياري',
          body: 'يعالج لينز AI الأوامر والنصوص والروابط والصور التي ترسلها أنت فقط عبر خادم المنصة. كما أن ربط Google Workspace (Gmail وDocs وTasks وForms وMeet) اختياري بالكامل ولا يُطلب أثناء تسجيل الدخول الأساسي، وتُستخدم صلاحياته فقط لتنفيذ الإجراءات التي تطلبها.',
        },
        {
          icon: Mail,
          title: '4. التواصل البريدي وإلغاء الاشتراك',
          body: 'الرسائل التسويقية أو التحديثات الاختيارية معطّلة افتراضياً ولا تُرسل إلا بموافقتك الصريحة، مع توفير رابط إلغاء اشتراك فوري في كل رسالة وخيار إيقاف مباشر من إعدادات حسابك. الإشعارات الضرورية تقتصر على أمان الحساب ونشاط المشاريع.',
        },
        {
          icon: Lock,
          title: '5. الخدمات الخارجية الاختيارية',
          body: 'تعتمد المصادقة على Firebase Authentication، والذكاء الاصطناعي على Google Gemini API عند توفر مفتاح الخادم. أي بوابات خارجية إضافية (مثل Stripe أو Resend) تبقى معطّلة بالكامل ما لم يقم مدير المنصة بتفعيلها صراحةً.',
        },
        {
          icon: Trash2,
          title: '6. حقوقك وطلب حذف البيانات الشخصية',
          body: 'يحق لك في أي وقت تعديل ملفك الشخصي، إخفاء ظهورك من دليل المستقلين، حذف محادثات لينز AI، تغيير تفضيلات ملفات تعريف الارتباط، أو تقديم طلب رسمي لحذف بياناتك الشخصية مباشرة من النموذج أدناه أو من صفحة الإعدادات.',
        },
      ]
    : [
        {
          icon: UserCheck,
          title: '1. Data We Collect & How It Is Used',
          body: 'We collect only the information needed to operate a freelancing and project collaboration workspace: your Firebase Auth identifier, full name, email address, optional profile photo, professional title, skills, portfolio items, and records you voluntarily create (projects, proposals, tasks, direct messages, and Lens AI sessions). We use this data solely to operate your profile, match projects, secure your account, and provide features you initiate. We never sell personal data.',
        },
        {
          icon: Database,
          title: '2. Storage & Server-Side Security',
          body: 'Workspace records are stored in Firebase Cloud Firestore behind Firebase Authentication, Firestore security rules, and role-based access controls. All private server credentials remain exclusively in server environment variables and are never exposed to client code.',
        },
        {
          icon: KeyRound,
          title: '3. Lens AI & Optional Google Workspace Access',
          body: 'Lens AI processes prompts, URLs, and uploaded images/PDFs that you explicitly submit through authenticated server routes. Google Workspace access (Gmail, Docs, Tasks, Forms, Meet) is strictly opt-in, separated from basic sign-in, and used solely for actions you trigger.',
        },
        {
          icon: Mail,
          title: '4. Communications & Instant Unsubscribe',
          body: 'Optional product updates and marketing emails are disabled by default and require explicit opt-in. Every marketing email includes an immediate unsubscribe link, and you can opt out anytime inside Settings.',
        },
        {
          icon: Lock,
          title: '5. External Services Disclosure',
          body: 'Core authentication uses Firebase Authentication and AI features use Google Gemini API when configured on the server. Optional third-party billing (Stripe) or email relay (Resend) integrations remain inactive unless explicitly configured by the platform administrator.',
        },
        {
          icon: Trash2,
          title: '6. Your Rights & Personal Data Deletion',
          body: 'You may update your profile, adjust directory visibility, delete Lens AI conversations, modify cookie preferences, or submit a verified request to delete your personal data directly below or in Settings.',
        },
      ];

  const termsSections = isAr
    ? [
        {
          title: '1. طبيعة منصة Firework AI',
          body: 'Firework AI هي منصة عمل حر وإدارة مشاريع وتعاون ذكي تربط بين أصحاب المشاريع (العملاء) والمستقلين، وتوفر أدوات تنظيم العمل والمساعد الذكي لينز AI. المنصة ليست متجراً إلكترونياً لبيع سلع مادية، وتُتفق تفاصيل التنفيذ والمخرجات مباشرة بين العميل والمستقل.',
        },
        {
          title: '2. دقة الحساب والملف المهني',
          body: 'يلتزم المستخدم بتقديم معلومات حقيقية ودقيقة في ملفه الشخصي ومهاراته وأعماله السابقة، والحفاظ على سرية بيانات الدخول الخاصة به. يُحظر إنشاء حسابات وهمية أو انتحال هوية أفراد أو شركات.',
        },
        {
          title: '3. النزاهة ومنع التقييمات الوهمية والشفافية المالية',
          body: 'تلتزم المنصة بالشفافية الكاملة: لا توجد رسوم خفية أو عمولات غير معلنة على تقديم العروض أو نشر المشاريع (عمولة المنصة الحالية على العروض هي 0% وتُعرض بوضوح قبل إرسال أي عرض). كما يُحظر تماماً نشر تقييمات وهمية أو شهادات غير حقيقية أو تضليل الأطراف حول الميزانية أو نطاق العمل.',
        },
        {
          title: '4. الملكية الفكرية والمحتوى',
          body: 'تحتفظ بملكية المحتوى والمشاريع وأعمال المعرض التي تنشرها على المنصة، وتمنح المنصة ترخيصاً تقنياً محدوداً لعرضها وتشغيلها داخل مساحة العمل وفق إعدادات الخصوصية التي تختارها. يتحمل كل مستخدم مسؤولية امتلاك حقوق ما يرفعه من نصوص أو صور أو ملفات.',
        },
        {
          title: '5. الاستخدام المسؤول لأدوات لينز AI وتحليل الروابط والرؤية',
          body: 'مخرجات لينز AI (مثل مسودات العروض أو تحليل الروابط والصور) هي أدوات مساعدة مهنية ويجب مراجعتها من قِبل المستخدم قبل اعتمادها في العقود أو القرارات المهنية. يُحظر استخدام محلل الروابط أو الرؤية لمحاولة تجاوز أنظمة حماية المواقع أو تحليل محتوى ينتهك حقوق الآخرين.',
        },
        {
          title: '6. الإبلاغ والتعليق وإنهاء الحساب',
          body: 'يمكن للمستخدمين الإبلاغ عن أي مشروع أو سلوك مخالف عبر زر الإبلاغ. يحق لإدارة المنصة مراجعة البلاغات واتخاذ إجراءات لحماية المستخدمين، كما يحق لك التوقف عن استخدام المنصة وطلب حذف بياناتك الشخصية في أي وقت.',
        },
      ]
    : [
        {
          title: '1. Nature of the Firework AI Platform',
          body: 'Firework AI is a freelancing, project collaboration, and intelligent workspace platform connecting clients and independent professionals with project workflows and Lens AI. It is a collaborative work platform—not a retail e-commerce storefront—and project deliverables and agreements are established transparently between clients and freelancers.',
        },
        {
          title: '2. Account Accuracy & Professional Conduct',
          body: 'You agree to provide accurate identity, skill, and portfolio details and to keep your credentials secure. Impersonation, fake profiles, or deceptive project briefs are prohibited.',
        },
        {
          title: '3. Pricing Transparency & Zero Fabricated Reviews',
          body: 'Firework AI enforces strict fee transparency: there are no hidden charges or undisclosed commissions on project briefs or freelance proposals (current platform commission on proposals is 0%, clearly itemized before submission). Fabricated testimonials, synthetic ratings, and misleading fee claims are strictly prohibited.',
        },
        {
          title: '4. Content Ownership & Intellectual Property',
          body: 'You retain ownership of the briefs, proposals, portfolio items, and files you submit. You grant Firework AI only the limited technical permission needed to store and display your content according to your visibility settings. You are responsible for ensuring uploaded materials do not infringe third-party rights.',
        },
        {
          title: '5. Responsible Use of Lens AI, URL Analysis & Vision',
          body: 'AI-generated drafts, URL analyses, and visual reports are decision-support tools that you should review before sharing with clients or relying upon professionally. Attempting to bypass website authentication, scrape private networks, or misuse automated tools is prohibited.',
        },
        {
          title: '6. Reporting, Moderation & Termination',
          body: 'Users may report abusive listings or conduct directly in-app. Platform administrators review reports to protect community integrity. You may discontinue use and request deletion of your personal data at any time.',
        },
      ];

  const cookieCategories = isAr
    ? [
        {
          name: 'ملفات وتخزين ضروري (مفعّل دائماً)',
          storage: 'Firebase Auth IndexedDB/LocalStorage · fw_cookie_consent_v1 · fw_lang · fw_theme',
          purpose:
            'يحافظ على جلسة تسجيل الدخول الآمنة، تفضيل اللغة واتجاه الواجهة (عربي/إنجليزي)، المظهر اللوني، وحفظ قرارك بشأن موافقة الكوكيز.',
        },
        {
          name: 'تفضيلات وظيفية اختيارية (تتطلب موافقتك)',
          storage: 'fw_remembered_email · fw_sidebar_collapsed',
          purpose:
            'تتذكر بريد الدخول عند تفعيل "تذكرني" وحالة طيّ القائمة الجانبية. إذا رفضت الكوكيز غير الضرورية، يتم مسح البريد المحفوظ ولا يُخزَّن.',
        },
        {
          name: 'تشخيصات الأداء الداخلية (اختياري — معطّل افتراضياً)',
          storage: 'تفضيل موافقة داخلي فقط',
          purpose:
            'تُستخدم فقط لتحسين استقرار الواجهة عند تفعيلها. لا يستخدم فايروورك AI أي ملفات تتبع إعلانية أو بيكسلات طرف ثالث.',
        },
        {
          name: 'التحديثات الاختيارية (اختياري — معطّل افتراضياً)',
          storage: 'تفضيل موافقة داخلي فقط',
          purpose:
            'يتحكم في الموافقة على تحديثات المنصة الاختيارية فقط دون أي مشاركة للبيانات مع شبكات إعلانية.',
        },
      ]
    : [
        {
          name: 'Strictly Necessary Storage (Always Active)',
          storage: 'Firebase Auth session · fw_cookie_consent_v1 · fw_lang · fw_theme',
          purpose:
            'Maintains authenticated Firebase sessions, language/RTL direction, accessibility theme contrast, and stores your cookie consent decision.',
        },
        {
          name: 'Functional Preferences (Optional — Opt-In)',
          storage: 'fw_remembered_email · fw_sidebar_collapsed',
          purpose:
            'Remembers optional convenience choices such as a remembered login email and collapsed sidebar state. Declining functional cookies immediately clears stored login email.',
        },
        {
          name: 'Internal Performance Diagnostics (Optional — Off by Default)',
          storage: 'Consent flag only',
          purpose:
            'Optional internal stability diagnostics when enabled. Firework AI loads zero third-party advertising cookies or cross-site tracking pixels.',
        },
        {
          name: 'Optional Product Updates (Optional — Off by Default)',
          storage: 'Consent flag only',
          purpose:
            'Controls optional platform update preferences only. Personal data is never shared with external advertising networks.',
        },
      ];

  const handleSubmitDeletionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setAuthModalOpen(true);
      return;
    }
    if (!deleteConfirmed) {
      pushToast(
        isAr
          ? 'يرجى تأكيد رغبتك في تقديم طلب حذف البيانات الشخصية.'
          : 'Please confirm that you want to submit a personal data deletion request.',
        'warning',
      );
      return;
    }
    setDeleteBusy(true);
    try {
      const res = await apiRequest<{ referenceId: string }>('/api/privacy/deletion-request', {
        method: 'POST',
        body: JSON.stringify({
          confirmed: true,
          reason: deleteReason.trim(),
        }),
      });
      setDeleteReceipt(res.referenceId);
      setDeleteReason('');
      setDeleteConfirmed(false);
      pushToast(
        isAr
          ? `تم تسجيل طلب حذف بياناتك برقم مرجعي ${res.referenceId}.`
          : `Personal data deletion request recorded (${res.referenceId}).`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : isAr ? 'تعذّر إرسال الطلب.' : 'Unable to submit request.',
        'error',
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupportBusy(true);
    setSupportReceipt(null);
    try {
      const res = await apiRequest<{ ticketId: string }>('/api/support/ticket', {
        method: 'POST',
        body: JSON.stringify({
          email: supportEmail.trim(),
          category: supportCategory,
          subject: supportSubject.trim(),
          message: supportMessage.trim(),
        }),
      });
      setSupportReceipt(res.ticketId);
      setSupportSubject('');
      setSupportMessage('');
      pushToast(
        isAr
          ? `تم استلام رسالة الدعم الفني بنجاح (${res.ticketId}).`
          : `Support request received (${res.ticketId}).`,
        'success',
      );
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : isAr
            ? 'تعذّر إرسال رسالة الدعم.'
            : 'Unable to send support message.',
        'error',
      );
    } finally {
      setSupportBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <header className="fw-glass-card rounded-lg p-4 sm:p-6 lg:p-8 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold tracking-wide text-fire">
              {isAr
                ? 'مركز السياسات والشفافية والدعم · فايروورك AI'
                : 'Trust, Policies & Support · Firework AI'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-ink">
              {isAr
                ? 'الخصوصية، شروط الاستخدام، الكوكيز والدعم الفني'
                : 'Privacy, Terms of Use, Cookies & Support'}
            </h1>
            <p className="max-w-2xl text-sm text-ink-secondary leading-relaxed">
              {isAr
                ? 'معلومات واضحة وشفافة حول كيفية عمل منصة العمل الحر Firework AI، وحقوقك في بياناتك الشخصية، وتفضيلات ملفات تعريف الارتباط، وقنوات الدعم المباشر.'
                : 'Clear, transparent policies tailored to Firework AI’s freelancing workspace, your personal data controls, cookie preferences, and direct technical support.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openCookiePreferencesDialog}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-hover transition-colors"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>{isAr ? 'تفضيلات الكوكيز' : 'Cookie Settings'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActivePage('settings')}
              className="rounded-md border border-line bg-panel px-3.5 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-hover transition-colors"
            >
              {isAr ? 'إعدادات الحساب' : 'Account Settings'}
            </button>
          </div>
        </div>

        {/* Accessible Policy Tabs */}
        <div
          role="tablist"
          aria-label={isAr ? 'أقسام السياسات والدعم' : 'Policy and support sections'}
          className="flex flex-wrap gap-2 border-t border-line pt-4"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                type="button"
                id={`legal-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`legal-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-md border px-3.5 py-2 text-xs font-medium transition-colors ${
                  selected
                    ? 'border-brand-border bg-brand-soft text-ink'
                    : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                }`}
              >
                <span className={selected ? 'text-brand' : 'text-ink-muted'}>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* TAB 1: PRIVACY POLICY */}
      {activeTab === 'privacy' && (
        <div
          id="legal-panel-privacy"
          role="tabpanel"
          aria-labelledby="legal-tab-privacy"
          className="space-y-5"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {privacySections.map((section) => {
              const Icon = section.icon;
              return (
                <article key={section.title} className="fw-glass-card rounded-lg p-5 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-md bg-brand-soft text-brand shrink-0">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <h2 className="text-sm font-semibold text-ink">{section.title}</h2>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed text-ink-secondary">
                    {section.body}
                  </p>
                </article>
              );
            })}
          </div>

          {/* Direct Personal Data Deletion Request Card */}
          <section className="fw-glass-card rounded-lg p-4 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-md bg-danger-soft text-danger shrink-0">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-ink">
                  {isAr ? 'طلب حذف البيانات الشخصية' : 'Request Personal Data Deletion'}
                </h2>
                <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                  {isAr
                    ? 'يمكنك طلب حذف حسابك وجميع بياناتك الشخصية المرتبطة بك من فايروورك AI. يتم توثيق الطلب برقم مرجعي وإرساله لإدارة المنصة للتنفيذ.'
                    : 'Submit a verified request to permanently delete your Firework AI profile and associated personal workspace data. Your request is logged with a tracking reference ID for completion.'}
                </p>
              </div>
            </div>

            {deleteReceipt && (
              <div
                role="status"
                className="rounded-md border border-success/30 bg-success-soft px-4 py-3 text-xs text-success"
              >
                {isAr
                  ? `تم تسجيل طلب حذف البيانات بنجاح. الرقم المرجعي: ${deleteReceipt}. للمتابعة المباشرة تواصل عبر ${SUPPORT_EMAIL}.`
                  : `Your personal data deletion request has been logged. Reference ID: ${deleteReceipt}. For direct follow-up, email ${SUPPORT_EMAIL}.`}
              </div>
            )}

            <form onSubmit={handleSubmitDeletionRequest} className="space-y-3">
              <div>
                <label
                  htmlFor="privacy-delete-reason"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  {isAr ? 'سبب الطلب أو ملاحظات إضافية (اختياري)' : 'Reason or additional notes (optional)'}
                </label>
                <textarea
                  id="privacy-delete-reason"
                  rows={2}
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder={
                    isAr
                      ? 'اذكر أي تفاصيل تود تأكيد حذفها...'
                      : 'Specify any details regarding your deletion request...'
                  }
                  className="w-full rounded-md border border-line bg-input px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={deleteConfirmed}
                  onChange={(e) => setDeleteConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                />
                <span>
                  {isAr
                    ? 'أؤكد رغبتي في تقديم طلب حذف بياناتي الشخصية المرتبطة بحسابي على فايروورك AI.'
                    : 'I confirm that I want to request deletion of my personal data associated with my Firework AI account.'}
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-ink-muted">
                  {firebaseUser
                    ? `${isAr ? 'الحساب الموثّق:' : 'Verified account:'} ${firebaseUser.email}`
                    : isAr
                      ? 'يتطلب تسجيل الدخول للتحقق من ملكية الحساب.'
                      : 'Sign in required to verify account ownership.'}
                </span>
                <button
                  type="submit"
                  disabled={deleteBusy}
                  className="rounded-md border border-danger/40 bg-danger-soft px-4 py-2 text-xs font-semibold text-danger hover:bg-danger hover:text-brand-contrast transition-colors disabled:opacity-50"
                >
                  {deleteBusy
                    ? isAr
                      ? 'جاري إرسال الطلب...'
                      : 'Submitting...'
                    : firebaseUser
                      ? isAr
                        ? 'إرسال طلب حذف البيانات'
                        : 'Submit Data Deletion Request'
                      : isAr
                        ? 'سجّل الدخول لتقديم الطلب'
                        : 'Sign In to Request Deletion'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* TAB 2: TERMS OF USE */}
      {activeTab === 'terms' && (
        <div
          id="legal-panel-terms"
          role="tabpanel"
          aria-labelledby="legal-tab-terms"
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {termsSections.map((sec) => (
              <article key={sec.title} className="fw-glass-card rounded-lg p-5 space-y-2">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-brand shrink-0" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-ink">{sec.title}</h2>
                </div>
                <p className="text-xs sm:text-sm leading-relaxed text-ink-secondary">{sec.body}</p>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: COOKIE POLICY */}
      {activeTab === 'cookies' && (
        <div
          id="legal-panel-cookies"
          role="tabpanel"
          aria-labelledby="legal-tab-cookies"
          className="space-y-4"
        >
          <div className="fw-glass-card rounded-lg p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  {isAr
                    ? 'ملفات تعريف الارتباط والتخزين المحلي في Firework AI'
                    : 'Cookies & Local Storage Used by Firework AI'}
                </h2>
                <p className="mt-1 text-xs sm:text-sm text-ink-secondary">
                  {isAr
                    ? 'لا نستخدم أي ملفات تعريف ارتباط إعلانية أو شبكات تتبع خارجية. جميع الفئات غير الضرورية اختيارية ويمكن تعديلها في أي وقت.'
                    : 'We do not load third-party ad cookies or cross-site trackers. All non-essential categories are optional and adjustable anytime.'}
                </p>
              </div>
              <button
                type="button"
                onClick={openCookiePreferencesDialog}
                className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isAr ? 'تعديل تفضيلات الكوكيز' : 'Manage Cookie Preferences'}</span>
              </button>
            </div>

            <div className="divide-y divide-line">
              {cookieCategories.map((cat) => (
                <div key={cat.name} className="py-4 space-y-1">
                  <h3 className="text-sm font-semibold text-ink">{cat.name}</h3>
                  <p className="font-mono text-[11px] text-brand">{cat.storage}</p>
                  <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                    {cat.purpose}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SUPPORT & CONTACT */}
      {activeTab === 'support' && (
        <div
          id="legal-panel-support"
          role="tabpanel"
          aria-labelledby="legal-tab-support"
          className="grid grid-cols-1 gap-5 lg:grid-cols-12"
        >
          <section className="lg:col-span-5 fw-glass-card rounded-lg p-4 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-ink">
              {isAr ? 'قنوات الدعم الفني المباشر' : 'Direct Technical Support'}
            </h2>
            <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
              {isAr
                ? 'إذا واجهت أي مشكلة في الحساب أو المشاريع أو العروض أو لينز AI، أو كان لديك استفسار حول الخصوصية وإلغاء الاشتراك البريدي، تواصل معنا مباشرة.'
                : 'If you encounter an issue with your account, projects, proposals, or Lens AI—or have questions about privacy or email opt-outs—reach out directly.'}
            </p>
            <div className="rounded-md border border-line bg-panel p-4 space-y-2 text-xs">
              <p className="font-medium text-ink">
                {isAr ? 'البريد الإلكتروني للدعم الفني' : 'Support Email'}
              </p>
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=Firework%20AI%20Support%20Request`}
                className="inline-flex items-center gap-2 font-mono text-sm font-medium text-brand hover:underline"
              >
                <Mail className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{SUPPORT_EMAIL}</span>
              </a>
            </div>
            <div className="rounded-md border border-line bg-panel p-4 space-y-1.5 text-xs text-ink-secondary">
              <p className="font-medium text-ink">
                {isAr ? 'إلغاء الاشتراك في الرسائل التسويقية' : 'Marketing Email Unsubscribe'}
              </p>
              <p className="leading-relaxed">
                {isAr
                  ? 'يمكنك إيقاف الرسائل التسويقية في أي لحظة من صفحة الإعدادات ← الإشعارات، أو عبر رابط إلغاء الاشتراك أسفل أي رسالة.'
                  : 'Disable optional product emails anytime under Settings → Notifications, or via the unsubscribe link at the bottom of any email.'}
              </p>
            </div>
          </section>

          <section className="lg:col-span-7 fw-glass-card rounded-lg p-4 sm:p-6 space-y-4">
            <h2 className="text-base font-semibold text-ink">
              {isAr ? 'إرسال تذكرة دعم فني' : 'Send a Support Message'}
            </h2>

            {supportReceipt && (
              <div
                role="status"
                className="rounded-md border border-success/30 bg-success-soft px-4 py-3 text-xs text-success"
              >
                {isAr
                  ? `تم تسجيل تذكرة الدعم الفني بنجاح. رقم التذكرة: ${supportReceipt}.`
                  : `Your support message has been logged. Ticket ID: ${supportReceipt}.`}
              </div>
            )}

            <form onSubmit={handleSupportSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="support-email"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    {isAr ? 'بريدك الإلكتروني' : 'Your email'}
                  </label>
                  <input
                    id="support-email"
                    type="email"
                    required
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="support-category"
                    className="mb-1 block text-xs font-medium text-ink-secondary"
                  >
                    {isAr ? 'نوع الاستفسار' : 'Topic'}
                  </label>
                  <select
                    id="support-category"
                    value={supportCategory}
                    onChange={(e) => setSupportCategory(e.target.value)}
                    className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  >
                    <option value="technical">{isAr ? 'مشكلة تقنية' : 'Technical issue'}</option>
                    <option value="account">{isAr ? 'الحساب والمصادقة' : 'Account & Sign-in'}</option>
                    <option value="privacy">{isAr ? 'الخصوصية والبيانات' : 'Privacy & Data'}</option>
                    <option value="freelancing">{isAr ? 'المشاريع والعروض' : 'Projects & Proposals'}</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="support-subject"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  {isAr ? 'الموضوع' : 'Subject'}
                </label>
                <input
                  id="support-subject"
                  type="text"
                  required
                  minLength={3}
                  value={supportSubject}
                  onChange={(e) => setSupportSubject(e.target.value)}
                  placeholder={isAr ? 'ملخص قصير للمشكلة أو السؤال' : 'Short summary of your issue or question'}
                  className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="support-message"
                  className="mb-1 block text-xs font-medium text-ink-secondary"
                >
                  {isAr ? 'التفاصيل' : 'Details'}
                </label>
                <textarea
                  id="support-message"
                  rows={4}
                  required
                  minLength={10}
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  placeholder={
                    isAr
                      ? 'اشرح المشكلة أو خطوات تكرارها لنتمكن من مساعدتك بدقة...'
                      : 'Describe the issue or question in detail so we can help quickly...'
                  }
                  className="w-full rounded-md border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={supportBusy}
                  className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-xs font-semibold text-brand-contrast hover:bg-brand-hover disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {supportBusy
                      ? isAr
                        ? 'جاري الإرسال...'
                        : 'Sending...'
                      : isAr
                        ? 'إرسال للدعم الفني'
                        : 'Submit Support Request'}
                  </span>
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <footer className="fw-glass-card rounded-lg px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-secondary">
        <span>
          {isAr
            ? 'فايروورك AI · سياسات شفافة بدون معلومات قانونية مختلقة'
            : 'Firework AI · Transparent Platform Policies'}
        </span>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="font-mono text-brand hover:underline"
        >
          {SUPPORT_EMAIL}
        </a>
      </footer>
    </div>
  );
}
