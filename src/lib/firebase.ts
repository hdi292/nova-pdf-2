import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  setLogLevel,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';
import type { SupportedLang } from '@/src/i18n/toolsI18n';

const app = initializeApp(firebaseConfig);

// Suppress transient internal OnlineStateTracker offline console errors on cellular/iframe drops;
// explicit permission & config failures are still surfaced through handleFirestoreError & testConnection.
setLogLevel('silent');

// Force HTTP long polling so Firestore bypasses fragile WebChannel streaming handshakes
// inside preview iframes, reverse proxies, and cellular networks without triggering [code=unavailable].
// Always pass the provisioned named database ID explicitly (never rely on default).
function createFirestoreInstance(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: {
          timeoutSeconds: 20,
        },
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);

auth.languageCode = 'ar';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_AUTH_HANDLER_URL = `https://${firebaseConfig.authDomain}/__/auth/handler`;
export const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;

// Blueprint constants (mirrored verbatim from firebase-blueprint.json)
export const PROFILE_LIMITS = {
  UID_MAX: 128,
  DISPLAY_NAME_MAX: 120,
  EMAIL_MAX: 254,
  PHOTO_URL_MAX: 1000,
  PROVIDER_MAX: 32,
  FAVORITES_MAX: 100,
  RECENT_TOOLS_MAX: 8,
  SLUG_MAX: 64,
} as const;

export const ALLOWED_PROVIDERS = [
  'google.com',
  'password',
  'unknown',
] as const;

export type AllowedProvider = (typeof ALLOWED_PROVIDERS)[number];

export function normalizeProvider(raw?: string | null): AllowedProvider {
  if (raw === 'google.com' || raw === 'password') {
    return raw;
  }
  return 'unknown';
}

export function sanitizeString(val: string | null | undefined, maxLen: number): string {
  return (val ?? '').trim().slice(0, maxLen);
}

export function sanitizePhotoUrl(val: string | null | undefined): string {
  const clean = sanitizeString(val, PROFILE_LIMITS.PHOTO_URL_MAX);
  return /^https:\/\/.+/i.test(clean) ? clean : '';
}

export function sanitizeSlugList(list: string[], maxItems: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, PROFILE_LIMITS.SLUG_MAX);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  if (import.meta.env.DEV) {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
  }
  throw new Error(`Firestore ${operationType} failed`);
}

// Startup connection validation
let connectionTested = false;

async function testConnection() {
  if (connectionTested) return;
  if (
    !firebaseConfig.projectId ||
    !firebaseConfig.apiKey ||
    !firebaseConfig.firestoreDatabaseId
  ) {
    if (import.meta.env.DEV) {
      console.error('Please check your Firebase configuration.');
    }
    return;
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void testConnection();
      }, { once: true });
    }
    return;
  }
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    // 'permission-denied' is expected from default-deny rules and confirms the backend is reachable
    if (code === 'permission-denied' || code === 'unauthenticated') {
      return;
    }
    // Transient network drop / slow mobile connection: keep working locally and retry when back online
    if (
      code === 'unavailable' ||
      code === 'deadline-exceeded' ||
      (error instanceof Error && error.message.includes('the client is offline'))
    ) {
      connectionTested = false;
      if (import.meta.env.DEV) {
        console.warn(
          'Firestore is temporarily unreachable; Nova PDF will keep working locally until the connection recovers.'
        );
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => {
          void testConnection();
        }, { once: true });
      }
      return;
    }
  }
}

if (typeof window !== 'undefined') {
  setTimeout(() => {
    void testConnection();
  }, 1500);
}

type AuthErrorKey =
  | 'popupClosed'
  | 'popupBlocked'
  | 'opNotAllowed'
  | 'unauthDomain'
  | 'diffCredential'
  | 'invalidCredential'
  | 'emailInUse'
  | 'weakPwd'
  | 'invalidEmail'
  | 'tooManyReq'
  | 'networkFail'
  | 'fallback';

const AUTH_ERROR_MSGS: Record<SupportedLang, Record<AuthErrorKey, string>> = {
  ar: {
    popupClosed: 'تم إغلاق نافذة تسجيل الدخول قبل الإكمال. يمكنك المحاولة مرة أخرى.',
    popupBlocked: 'منع المتصفح فتح النافذة المنبثقة. اسمح بالنوافذ المنبثقة (Pop-ups) لهذا الموقع ثم أعد المحاولة.',
    opNotAllowed: 'هذا المزوّد غير مفعّل بعد في لوحة تحكم Firebase (Authentication → Sign-in method).',
    unauthDomain: 'هذا النطاق غير مضاف إلى النطاقات المسموح بها (Authorized domains) في إعدادات Firebase Auth.',
    diffCredential: 'هذا البريد الإلكتروني مسجّل بالفعل بطريقة دخول مختلفة (مثل Google أو البريد وكلمة المرور). استخدم نفس الطريقة الأولى.',
    invalidCredential: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
    emailInUse: 'هذا البريد الإلكتروني مسجّل بالفعل. يمكنك تسجيل الدخول أو استعادة كلمة المرور.',
    weakPwd: 'كلمة المرور ضعيفة جداً. اختر كلمة مرور من 6 أحرف على الأقل تتضمن أرقاماً أو رموزاً.',
    invalidEmail: 'صيغة البريد الإلكتروني غير صحيحة.',
    tooManyReq: 'محاولات كثيرة متتالية. انتظر قليلاً ثم أعد المحاولة.',
    networkFail: 'تعذّر الاتصال بالإنترنت. تحقق من الشبكة وأعد المحاولة.',
    fallback: 'تعذر إتمام تسجيل الدخول.',
  },
  en: {
    popupClosed: 'Sign-in window was closed before completing. Please try again.',
    popupBlocked: 'Browser blocked the sign-in popup. Allow pop-ups for this site and try again.',
    opNotAllowed: 'This sign-in provider is not enabled yet in Firebase Console (Authentication -> Sign-in method).',
    unauthDomain: 'This domain is not added to Authorized Domains in Firebase Authentication settings.',
    diffCredential: 'An account already exists with this email using a different sign-in method.',
    invalidCredential: 'Incorrect email or password.',
    emailInUse: 'This email is already registered. Try signing in or resetting your password.',
    weakPwd: 'Password is too weak. Use at least 6 characters with letters and numbers.',
    invalidEmail: 'Invalid email address format.',
    tooManyReq: 'Too many consecutive attempts. Please wait a moment and try again.',
    networkFail: 'Network error. Check your internet connection and try again.',
    fallback: 'Could not complete sign-in.',
  },
  zh: {
    popupClosed: '登录窗口在完成前已关闭，请重试。',
    popupBlocked: '浏览器阻止了登录弹窗，请允许弹窗后重试。',
    opNotAllowed: '此登录方式尚未在 Firebase 控制台中启用。',
    unauthDomain: '当前域名尚未添加到 Firebase 授权域名列表。',
    diffCredential: '该邮箱已使用其他登录方式注册，请使用原方式登录。',
    invalidCredential: '邮箱或密码不正确。',
    emailInUse: '该邮箱已被注册，请直接登录或重置密码。',
    weakPwd: '密码过弱，请使用至少 6 位字母或数字。',
    invalidEmail: '邮箱格式无效。',
    tooManyReq: '尝试次数过多，请稍后再试。',
    networkFail: '网络连接失败，请检查网络后重试。',
    fallback: '无法完成登录。',
  },
  hi: {
    popupClosed: 'साइन-इन विंडो पूरी होने से पहले बंद हो गई। कृपया पुनः प्रयास करें।',
    popupBlocked: 'ब्राउज़र ने पॉप-अप ब्लॉक कर दिया। पॉप-अप की अनुमति देकर पुनः प्रयास करें।',
    opNotAllowed: 'यह साइन-इन प्रदाता Firebase Console में सक्षम नहीं है।',
    unauthDomain: 'यह डोमेन Firebase Auth में अधिकृत डोमेन में नहीं जोड़ा गया है।',
    diffCredential: 'यह ईमेल पहले से किसी अन्य साइन-इन विधि से पंजीकृत है।',
    invalidCredential: 'गलत ईमेल या पासवर्ड।',
    emailInUse: 'यह ईमेल पहले से पंजीकृत है। लॉग इन करें या पासवर्ड रीसेट करें।',
    weakPwd: 'पासवर्ड बहुत कमज़ोर है। कम से कम 6 अक्षर चुनें।',
    invalidEmail: 'अमान्य ईमेल प्रारूप।',
    tooManyReq: 'बहुत अधिक प्रयास। कृपया कुछ देर बाद प्रयास करें।',
    networkFail: 'नेटवर्क त्रुटि। अपना इंटरनेट कनेक्शन जांचें।',
    fallback: 'साइन-इन पूरा नहीं हो सका।',
  },
  es: {
    popupClosed: 'La ventana de inicio de sesión se cerró antes de completarse. Inténtalo de nuevo.',
    popupBlocked: 'El navegador bloqueó la ventana emergente. Permite ventanas emergentes e inténtalo de nuevo.',
    opNotAllowed: 'Este proveedor aún no está habilitado en Firebase Console.',
    unauthDomain: 'Este dominio no está autorizado en la configuración de Firebase Auth.',
    diffCredential: 'Este correo ya existe con otro método de acceso.',
    invalidCredential: 'Correo o contraseña incorrectos.',
    emailInUse: 'Este correo ya está registrado. Inicia sesión o restablece tu contraseña.',
    weakPwd: 'Contraseña muy débil. Usa al menos 6 caracteres.',
    invalidEmail: 'Formato de correo no válido.',
    tooManyReq: 'Demasiados intentos seguidos. Espera un momento.',
    networkFail: 'Error de red. Verifica tu conexión a internet.',
    fallback: 'No se pudo completar el inicio de sesión.',
  },
  fr: {
    popupClosed: 'La fenêtre de connexion a été fermée avant la fin. Réessayez.',
    popupBlocked: 'Le navigateur a bloqué la fenêtre contextuelle. Autorisez les pop-ups pour ce site.',
    opNotAllowed: 'Ce fournisseur de connexion n’est pas encore activé dans Firebase Console.',
    unauthDomain: 'Ce domaine n’est pas autorisé dans les paramètres Firebase Auth.',
    diffCredential: 'Un compte existe déjà avec cet e-mail via un autre mode de connexion.',
    invalidCredential: 'E-mail ou mot de passe incorrect.',
    emailInUse: 'Cet e-mail est déjà enregistré. Connectez-vous ou réinitialisez votre mot de passe.',
    weakPwd: 'Mot de passe trop faible. Utilisez au moins 6 caractères.',
    invalidEmail: 'Format d’adresse e-mail invalide.',
    tooManyReq: 'Trop de tentatives. Veuillez patienter un instant.',
    networkFail: 'Erreur réseau. Vérifiez votre connexion Internet.',
    fallback: 'Impossible de finaliser la connexion.',
  },
  bn: {
    popupClosed: 'লগইন সম্পন্ন হওয়ার আগেই উইন্ডো বন্ধ করা হয়েছে। আবার চেষ্টা করুন।',
    popupBlocked: 'ব্রাউজার পপ-আপ ব্লক করেছে। পপ-আপ অনুমতি দিয়ে আবার চেষ্টা করুন।',
    opNotAllowed: 'এই লগইন প্রোভাইডারটি এখনও Firebase Console-এ সক্রিয় নয়।',
    unauthDomain: 'এই ডোমেইনটি Firebase Auth-এ অনুমোদিত নয়।',
    diffCredential: 'এই ইমেইলটি আগে থেকেই অন্য একটি লগইন পদ্ধতির সাথে যুক্ত।',
    invalidCredential: 'ইমেইল বা পাসওয়ার্ড ভুল।',
    emailInUse: 'এই ইমেইলটি ইতিমধ্যেই নিবন্ধিত। লগইন করুন বা পাসওয়ার্ড রিসেট করুন।',
    weakPwd: 'পাসওয়ার্ড খুব দুর্বল। কমপক্ষে ৬ অক্ষর ব্যবহার করুন।',
    invalidEmail: 'সঠিক ইমেইল ফরম্যাট নয়।',
    tooManyReq: 'অতিরিক্ত চেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    networkFail: 'নেটওয়ার্ক ত্রুটি। ইন্টারনেট সংযোগ পরীক্ষা করুন।',
    fallback: 'সাইন-ইন সম্পন্ন করা যায়নি।',
  },
  pt: {
    popupClosed: 'A janela de login foi fechada antes de concluir. Tente novamente.',
    popupBlocked: 'O navegador bloqueou o pop-up. Permita pop-ups para este site.',
    opNotAllowed: 'Este provedor ainda não está ativado no Console do Firebase.',
    unauthDomain: 'Este domínio não está listado nos domínios autorizados do Firebase Auth.',
    diffCredential: 'Este e-mail já está cadastrado com outro método de login.',
    invalidCredential: 'E-mail ou senha incorretos.',
    emailInUse: 'Este e-mail já está registrado. Faça login ou redefina a senha.',
    weakPwd: 'Senha muito fraca. Use pelo menos 6 caracteres.',
    invalidEmail: 'Formato de e-mail inválido.',
    tooManyReq: 'Muitas tentativas seguidas. Aguarde um instante.',
    networkFail: 'Erro de rede. Verifique sua conexão.',
    fallback: 'Não foi possível concluir o login.',
  },
  ru: {
    popupClosed: 'Окно входа было закрыто до завершения. Попробуйте снова.',
    popupBlocked: 'Браузер заблокировал всплывающее окно. Разрешите pop-up и повторите.',
    opNotAllowed: 'Этот способ входа ещё не включён в консоли Firebase.',
    unauthDomain: 'Этот домен не добавлен в список разрешённых доменов Firebase Auth.',
    diffCredential: 'Этот email уже используется с другим способом входа.',
    invalidCredential: 'Неверный email или пароль.',
    emailInUse: 'Этот email уже зарегистрирован. Войдите или сбросьте пароль.',
    weakPwd: 'Слишком слабый пароль. Минимум 6 символов.',
    invalidEmail: 'Неверный формат email.',
    tooManyReq: 'Слишком много попыток. Подождите немного.',
    networkFail: 'Ошибка сети. Проверьте подключение к интернету.',
    fallback: 'Не удалось выполнить вход.',
  },
  ur: {
    popupClosed: 'سائن ان مکمل ہونے سے پہلے ونڈو بند ہو گئی۔ دوبارہ کوشش کریں۔',
    popupBlocked: 'براؤزر نے پاپ اپ بلاک کر دیا۔ اس سائٹ کے لیے پاپ اپ کی اجازت دیں۔',
    opNotAllowed: 'یہ لاگ ان طریقہ Firebase Console میں ابھی فعال نہیں ہے۔',
    unauthDomain: 'یہ ڈومین Firebase Auth میں مجاز ڈومینز میں شامل نہیں ہے۔',
    diffCredential: 'یہ ای میل پہلے سے کسی دوسرے لاگ ان طریقے کے ساتھ موجود ہے۔',
    invalidCredential: 'ای میل یا پاس ورڈ غلط ہے۔',
    emailInUse: 'یہ ای میل پہلے سے رجسٹرڈ ہے۔ لاگ ان کریں یا پاس ورڈ ری سیٹ کریں۔',
    weakPwd: 'پاس ورڈ بہت کمزور ہے۔ کم از کم 6 حروف منتخب کریں۔',
    invalidEmail: 'ای میل فارمیٹ درست نہیں ہے۔',
    tooManyReq: 'بہت زیادہ کوششیں ہو گئیں۔ تھوڑی دیر بعد کوشش کریں۔',
    networkFail: 'نیٹ ورک کی خرابی۔ اپنا انٹرنیٹ چیک کریں۔',
    fallback: 'سائن ان مکمل نہیں ہو سکا۔',
  },
};

export function mapAuthError(
  error: unknown,
  lang: SupportedLang = 'ar'
): {
  message: string;
  code: string;
  needsProviderSetup?: 'email' | 'google';
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const m = AUTH_ERROR_MSGS[lang] ?? AUTH_ERROR_MSGS.en;

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return { code, message: m.popupClosed };
    case 'auth/popup-blocked':
      return { code, message: m.popupBlocked };
    case 'auth/operation-not-allowed':
      return { code, message: m.opNotAllowed, needsProviderSetup: 'google' };
    case 'auth/unauthorized-domain':
      return { code, message: m.unauthDomain };
    case 'auth/account-exists-with-different-credential':
      return { code, message: m.diffCredential };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return { code, message: m.invalidCredential };
    case 'auth/email-already-in-use':
      return { code, message: m.emailInUse };
    case 'auth/weak-password':
      return { code, message: m.weakPwd };
    case 'auth/invalid-email':
      return { code, message: m.invalidEmail };
    case 'auth/too-many-requests':
      return { code, message: m.tooManyReq };
    case 'auth/network-request-failed':
      return { code, message: m.networkFail };
    default: {
      return { code, message: m.fallback };
    }
  }
}

export function mapAuthErrorToArabic(error: unknown) {
  return mapAuthError(error, 'ar');
}
