import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI } from '@google/genai';

const TUTOR_MODEL = 'gemini-3.5-flash-lite';

let cachedAiKey = '';
let cachedAiClient: GoogleGenAI | null = null;

function getAiClient(apiKey: string): GoogleGenAI {
  if (!cachedAiClient || cachedAiKey !== apiKey) {
    cachedAiKey = apiKey;
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAiClient;
}

interface TutorRateEntry {
  count: number;
  resetAt: number;
}
const tutorRateMap = new Map<string, TutorRateEntry>();

function checkTutorRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = tutorRateMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    tutorRateMap.set(ip, { count: 1, resetAt: now + 60 * 1000 });
    return { allowed: true };
  }
  if (entry.count >= 25) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  entry.count += 1;
  return { allowed: true };
}

function clampText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function mapGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  const statusProp =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;

  if (
    statusProp === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid')
  ) {
    return {
      status: 403,
      message: 'تعذّر الاتصال بخدمة المساعد الذكي — يرجى التحقق من مفتاح API في إعدادات المشروع.',
    };
  }
  if (statusProp === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'تم الوصول للحد المؤقت لاستخدام المساعد الذكي. انتظر قليلاً ثم حاول مرة أخرى.',
    };
  }
  if (statusProp === 404 || lower.includes('not_found')) {
    return {
      status: 404,
      message: 'نموذج المساعد الذكي غير متاح حالياً. يرجى المحاولة لاحقاً.',
    };
  }
  return {
    status: 500,
    message: 'حدث خطأ أثناء توليد رد المساعد الذكي. يرجى المحاولة مرة أخرى.',
  };
}

type VercelLikeRequest = IncomingMessage & { body?: unknown };

async function readJsonBody(req: VercelLikeRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const maxBytes = 64 * 1024;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: Record<string, unknown>): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export default async function handler(req: VercelLikeRequest, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method Not Allowed' });
    return;
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    sendJson(res, 503, {
      error: 'خدمة المساعد الذكي غير مفعّلة بعد — يرجى إضافة GEMINI_API_KEY في متغيرات البيئة على Vercel.',
    });
    return;
  }

  const fwd = req.headers['x-forwarded-for'];
  const ip =
    typeof fwd === 'string' && fwd.length > 0
      ? fwd.split(',')[0].trim()
      : req.socket?.remoteAddress || 'unknown';

  const rate = checkTutorRateLimit(ip);
  if (!rate.allowed) {
    sendJson(res, 429, {
      error: `لقد أرسلت عدداً كبيراً من الرسائل بسرعة. حاول مرة أخرى بعد ${rate.retryAfterSec} ثانية.`,
    });
    return;
  }

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 413, { error: 'حجم الرسالة كبير جداً.' });
    return;
  }

  const rawMessages: unknown[] = Array.isArray(body.messages) ? body.messages : [];
  const messages: Array<{ role: 'user' | 'assistant'; text: string }> = rawMessages
    .map((m: unknown): { role: 'user' | 'assistant'; text: string } | null => {
      if (typeof m !== 'object' || m === null) return null;
      const role: 'user' | 'assistant' =
        (m as { role?: unknown }).role === 'assistant' ? 'assistant' : 'user';
      const text = clampText((m as { text?: unknown }).text, 3000);
      if (!text) return null;
      return { role, text };
    })
    .filter((m): m is { role: 'user' | 'assistant'; text: string } => m !== null)
    .slice(-12);

  if (messages.length === 0 || messages[messages.length - 1].role !== 'user') {
    sendJson(res, 400, { error: 'يرجى كتابة سؤالك أولاً.' });
    return;
  }

  const ctx =
    typeof body.context === 'object' && body.context !== null
      ? (body.context as Record<string, unknown>)
      : {};

  const yearLabel = clampText(ctx.yearLabel, 80) || 'إحدى الفرق الدراسية';
  const semesterLabel = clampText(ctx.semesterLabel, 60) || 'الفصل الدراسي';
  const departmentLabel = clampText(ctx.departmentLabel, 100) || 'نظم معلومات الأعمال أو علوم اداريه';
  const subjectName = clampText(ctx.subjectName, 120);
  const subjectDescription = clampText(ctx.subjectDescription, 600);
  const syllabusText = clampText(ctx.syllabusText, 4000);
  const studentFirstName = clampText(ctx.studentFirstName, 40);

  const systemParts = [
    'أنت «المساعد الذكي» الرسمي لمنصة المعهد العالي للعلوم الاداريه باوسيم.',
    'مهمتك مساعدة طلاب المعهد في فهم وشرح وتلخيص المنهج بأسلوب مصري مبسط وواضح ومشجع ومرتب جداً، مع الحفاظ على الدقة الأكاديمية الكاملة.',
    `الطالب يدرس في: ${yearLabel} — ${semesterLabel} — ${departmentLabel}.`,
  ];

  if (studentFirstName) {
    systemParts.push(`اسم الطالب الأول: ${studentFirstName}.`);
  }

  if (subjectName) {
    systemParts.push(`المادة الحالية التي يسأل فيها الطالب: «${subjectName}».`);
    if (subjectDescription) {
      systemParts.push(`وصف المادة: ${subjectDescription}`);
    }
    if (syllabusText) {
      systemParts.push(`ملخص محتوى المنهج المرجعي للمادة:\n${syllabusText}`);
    }
  } else if (syllabusText) {
    systemParts.push(`المواد المتاحة للطالب في هذا الترم:\n${syllabusText}`);
  }

  systemParts.push(
    'قواعد الإجابة:\n' +
      '1. اجعل الشرح منظماً في نقاط واضحة وعناوين قصيرة، واستخدم أمثلة عملية بسيطة من الواقع المصري عند الحاجة.\n' +
      '2. عند طلب التلخيص، اعرض أهم الأفكار والتعريفات والمقارنات في شكل مركز يسهل حفظه قبل الامتحان.\n' +
      '3. عند طلب أسئلة تدريبية، اكتب الأسئلة مع الإجابة الصحيحة وسبب الاختيار.\n' +
      '4. إذا سأل الطالب سؤالاً خارج المنهج أو غير تعليمي، وجّهه بلطف للتركيز على مواده الدراسية.\n' +
      '5. لا تذكر أي تفاصيل تقنية عن نفسك أو عن نماذج أو مفاتيح برمجية؛ تحدث كمعلم مساعد خبير بالمعهد.'
  );

  const systemInstruction = systemParts.join('\n\n');

  const input =
    messages.length === 1
      ? messages[0].text
      : messages.map((m) =>
          m.role === 'user'
            ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.text }] }
            : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.text }] }
        );

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const writeEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  try {
    const stream = await getAiClient(apiKey).interactions.create({
      model: TUTOR_MODEL,
      input,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: 'minimal' },
      stream: true,
      store: false,
    });

    let emittedText = false;
    for await (const event of stream) {
      if (abortController.signal.aborted || res.writableEnded) {
        break;
      }
      if (event.event_type === 'step.delta' && event.delta.type === 'text' && event.delta.text) {
        emittedText = true;
        writeEvent({ type: 'delta', text: event.delta.text });
      }
    }

    if (!emittedText && !res.writableEnded) {
      writeEvent({
        type: 'error',
        error: 'لم يتمكن المساعد الذكي من تكوين إجابة واضحة. حاول إعادة صياغة سؤالك.',
      });
    } else {
      writeEvent({ type: 'done' });
    }
    if (!res.writableEnded) {
      res.end();
    }
  } catch (err) {
    if (abortController.signal.aborted || res.writableEnded) {
      return;
    }
    const mapped = mapGeminiError(err);
    console.error('Vercel AI tutor error:', err instanceof Error ? err.message : err);
    writeEvent({ type: 'error', error: mapped.message });
    res.end();
  }
}
