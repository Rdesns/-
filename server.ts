import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';

dotenv.config();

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
      message: 'تعذّر الاتصال بخدمة المساعد الذكي — يرجى التحقق من مفتاح API في إعدادات المشروع (Settings > Secrets).',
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const DATA_DIR = path.resolve(__dirname, '.data');
const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
const MATERIALS_DIR = path.resolve(DATA_DIR, 'materials');
const ADMIN_AUTH_FILE = path.resolve(DATA_DIR, 'admin-auth.json');
const MAX_VIDEO_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_MATERIAL_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const SAFE_VIDEO_FILENAME_RE = /^[a-zA-Z0-9_-]+\.(mp4|webm)$/;
const SAFE_MATERIAL_FILENAME_RE = /^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|pdf)$/;

const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

interface StoredAdminAuth {
  salt: string;
  hash: string;
  claimedAt: string;
}

interface RateLimitEntry {
  failures: number;
  resetAt: number;
}

const attemptMap = new Map<string, RateLimitEntry>();

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function readClaimedAdmin(): StoredAdminAuth | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = fs.readFileSync(ADMIN_AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminAuth>;
    if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        claimedAt: typeof parsed.claimedAt === 'string' ? parsed.claimedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeClaimedAdmin(record: StoredAdminAuth): boolean {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(record, null, 2), { flag: 'wx', mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

function hashPasscode(passcode: string, saltHex: string): string {
  const derived = crypto.scryptSync(passcode, Buffer.from(saltHex, 'hex'), 64);
  return derived.toString('hex');
}

function safeEqualHex(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function safeEqualText(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function signSessionToken(): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(16).toString('hex');
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp: expiresAt, nonce })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifySessionToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { role?: string; exp?: number };
    return decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = attemptMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true };
  }
  if (entry.failures >= 10) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

function recordFailure(ip: string): void {
  const now = Date.now();
  const entry = attemptMap.get(ip);
  if (!entry || entry.resetAt <= now) {
    attemptMap.set(ip, { failures: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    entry.failures += 1;
  }
}

function clearFailures(ip: string): void {
  attemptMap.delete(ip);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/ai/tutor', async (req, res) => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'خدمة المساعد الذكي غير مفعّلة بعد — يرجى إضافة GEMINI_API_KEY في إعدادات المشروع (Settings > Secrets).',
      });
      return;
    }

    const ip = getClientIp(req);
    const rate = checkTutorRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `لقد أرسلت عدداً كبيراً من الرسائل بسرعة. حاول مرة أخرى بعد ${rate.retryAfterSec} ثانية.`,
      });
      return;
    }

    const rawMessages: unknown[] = Array.isArray(req.body?.messages) ? req.body.messages : [];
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
      res.status(400).json({ error: 'يرجى كتابة سؤالك أولاً.' });
      return;
    }

    const ctx = (typeof req.body?.context === 'object' && req.body.context !== null
      ? req.body.context
      : {}) as Record<string, unknown>;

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

    // Stateless multi-turn formatting using Interactions API input step sequence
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
      console.error('AI tutor error:', err instanceof Error ? err.message : err);
      writeEvent({ type: 'error', error: mapped.message });
      res.end();
    }
  });

  app.get('/api/admin/status', (req, res) => {
    const envPass = getEnvPasscode();
    const claimed = readClaimedAdmin();
    const isConfigured = envPass.length > 0 || claimed !== null;

    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const authenticated = token ? verifySessionToken(token) : false;

    res.json({
      isConfigured,
      source: envPass.length > 0 ? 'env' : claimed ? 'claimed' : 'unconfigured',
      authenticated,
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    const envPass = getEnvPasscode();
    if (envPass.length > 0 || readClaimedAdmin() !== null) {
      res.status(409).json({ error: 'كلمة سر الإدارة مُعدة بالفعل.' });
      return;
    }
    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (passcode.length < 6 || passcode.length > 64) {
      res.status(400).json({ error: 'يجب أن تتكون كلمة السر من 6 أحرف على الأقل.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasscode(passcode, salt);
    const created = writeClaimedAdmin({
      salt,
      hash,
      claimedAt: new Date().toISOString(),
    });
    if (!created) {
      res.status(409).json({ error: 'تم إعداد كلمة السر مسبقاً.' });
      return;
    }
    const session = signSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/verify', (req, res) => {
    const ip = getClientIp(req);
    const limitCheck = checkRateLimit(ip);
    if (!limitCheck.allowed) {
      res.status(429).json({
        error: `تم تجاوز عدد المحاولات المسموحة. حاول مرة أخرى بعد ${limitCheck.retryAfterSec} ثانية.`,
      });
      return;
    }

    const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!passcode) {
      res.status(400).json({ error: 'يرجى إدخال كلمة سر الإدارة.' });
      return;
    }

    const envPass = getEnvPasscode();
    let matched = false;

    if (envPass.length > 0) {
      matched = safeEqualText(passcode, envPass);
    } else {
      const claimed = readClaimedAdmin();
      if (!claimed) {
        res.status(412).json({ error: 'لم يتم إعداد كلمة سر الإدارة بعد.' });
        return;
      }
      const attemptHash = hashPasscode(passcode, claimed.salt);
      matched = safeEqualHex(attemptHash, claimed.hash);
    }

    if (!matched) {
      recordFailure(ip);
      res.status(401).json({ error: 'كلمة سر الإدارة غير صحيحة.' });
      return;
    }

    clearFailures(ip);
    const session = signSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/upload-video', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !verifySessionToken(token)) {
      res.status(401).json({ error: 'انتهت جلسة الإدارة. يرجى فتح لوحة الإدارة مجدداً.' });
      return;
    }

    const contentLengthHeader = req.headers['content-length'];
    if (contentLengthHeader) {
      const expectedBytes = Number(contentLengthHeader);
      if (!Number.isFinite(expectedBytes) || expectedBytes <= 0) {
        res.status(400).json({ error: 'حجم الملف غير صالح.' });
        return;
      }
      if (expectedBytes > MAX_VIDEO_UPLOAD_BYTES) {
        res.status(413).json({ error: 'الحد الأقصى لحجم الفيديو المرفوع 200 ميجابايت.' });
        return;
      }
    }

    const rawExt = String(req.headers['x-video-ext'] || '').toLowerCase().trim();
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let ext: 'mp4' | 'webm' | null = null;
    if (rawExt === 'mp4' || contentType.includes('video/mp4')) {
      ext = 'mp4';
    } else if (rawExt === 'webm' || contentType.includes('video/webm')) {
      ext = 'webm';
    }

    if (!ext) {
      res.status(400).json({ error: 'يُسمح فقط برفع ملفات الفيديو بصيغة MP4 أو WebM.' });
      return;
    }

    if (!fs.existsSync(UPLOAD_DIR)) {
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    }

    const filename = `vid_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
    if (!SAFE_VIDEO_FILENAME_RE.test(filename)) {
      res.status(400).json({ error: 'اسم الملف غير صالح.' });
      return;
    }

    const targetPath = path.resolve(UPLOAD_DIR, filename);
    if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(400).json({ error: 'مسار الحفظ غير مسموح.' });
      return;
    }

    const writeStream = fs.createWriteStream(targetPath, { mode: 0o644 });
    let receivedBytes = 0;
    let aborted = false;

    const cleanupFile = () => {
      try {
        writeStream.destroy();
        if (fs.existsSync(targetPath)) {
          fs.unlinkSync(targetPath);
        }
      } catch {
        // ignore cleanup error
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_VIDEO_UPLOAD_BYTES) {
        aborted = true;
        cleanupFile();
        if (!res.headersSent) {
          res.status(413).json({ error: 'الحد الأقصى لحجم الفيديو المرفوع 200 ميجابايت.' });
        }
        req.destroy();
        return;
      }
      if (!writeStream.write(chunk)) {
        req.pause();
      }
    });

    writeStream.on('drain', () => {
      if (!aborted) {
        req.resume();
      }
    });

    req.on('end', () => {
      if (aborted) return;
      if (receivedBytes === 0) {
        cleanupFile();
        if (!res.headersSent) {
          res.status(400).json({ error: 'الملف المرفوع فارغ.' });
        }
        return;
      }
      writeStream.end(() => {
        if (!res.headersSent) {
          res.json({
            ok: true,
            filename,
            urlPath: `/uploads/${filename}`,
            sizeBytes: receivedBytes,
          });
        }
      });
    });

    req.on('aborted', () => {
      aborted = true;
      cleanupFile();
    });

    req.on('error', () => {
      aborted = true;
      cleanupFile();
      if (!res.headersSent) {
        res.status(500).json({ error: 'حدث خطأ أثناء رفع ملف الفيديو.' });
      }
    });

    writeStream.on('error', () => {
      aborted = true;
      cleanupFile();
      if (!res.headersSent) {
        res.status(500).json({ error: 'تعذر حفظ ملف الفيديو على الخادم.' });
      }
    });
  });

  app.get('/uploads/:filename', (req, res) => {
    const filename = req.params.filename || '';
    if (!SAFE_VIDEO_FILENAME_RE.test(filename)) {
      res.status(404).end();
      return;
    }

    const filePath = path.resolve(UPLOAD_DIR, filename);
    if (!filePath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const mimeType = filename.endsWith('.webm') ? 'video/webm' : 'video/mp4';
    const range = req.headers.range;

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
      if (start >= fileSize || start > end) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Content-Length': end - start + 1,
        'Content-Type': mimeType,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': fileSize,
        'Content-Type': mimeType,
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });

  app.post('/api/admin/upload-material', (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token || !verifySessionToken(token)) {
      res.status(401).json({ error: 'انتهت جلسة الإدارة. يرجى فتح لوحة الإدارة مجدداً.' });
      return;
    }

    const contentLengthHeader = req.headers['content-length'];
    if (contentLengthHeader) {
      const expectedBytes = Number(contentLengthHeader);
      if (!Number.isFinite(expectedBytes) || expectedBytes <= 0) {
        res.status(400).json({ error: 'حجم الملف غير صالح.' });
        return;
      }
      if (expectedBytes > MAX_MATERIAL_UPLOAD_BYTES) {
        res.status(413).json({ error: 'الحد الأقصى لحجم الصورة أو ملف PDF هو 50 ميجابايت.' });
        return;
      }
    }

    const rawExt = String(req.headers['x-material-ext'] || '').toLowerCase().trim();
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    let ext: 'jpg' | 'jpeg' | 'png' | 'webp' | 'pdf' | null = null;
    if (rawExt === 'pdf' || contentType.includes('application/pdf')) {
      ext = 'pdf';
    } else if (rawExt === 'png' || contentType.includes('image/png')) {
      ext = 'png';
    } else if (rawExt === 'webp' || contentType.includes('image/webp')) {
      ext = 'webp';
    } else if (rawExt === 'jpg' || rawExt === 'jpeg' || contentType.includes('image/jpeg')) {
      ext = rawExt === 'jpeg' ? 'jpeg' : 'jpg';
    }

    if (!ext) {
      res.status(400).json({ error: 'يُسمح فقط برفع الصور (JPG / PNG / WebP) أو ملفات PDF.' });
      return;
    }

    if (!fs.existsSync(MATERIALS_DIR)) {
      fs.mkdirSync(MATERIALS_DIR, { recursive: true });
    }

    const filename = `mat_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${ext}`;
    if (!SAFE_MATERIAL_FILENAME_RE.test(filename)) {
      res.status(400).json({ error: 'اسم الملف غير صالح.' });
      return;
    }

    const targetPath = path.resolve(MATERIALS_DIR, filename);
    if (!targetPath.startsWith(MATERIALS_DIR + path.sep)) {
      res.status(400).json({ error: 'مسار الحفظ غير مسموح.' });
      return;
    }

    const writeStream = fs.createWriteStream(targetPath, { mode: 0o644 });
    let receivedBytes = 0;
    let aborted = false;

    const cleanupFile = () => {
      try {
        writeStream.destroy();
        if (fs.existsSync(targetPath)) {
          fs.unlinkSync(targetPath);
        }
      } catch {
        // ignore cleanup error
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      receivedBytes += chunk.length;
      if (receivedBytes > MAX_MATERIAL_UPLOAD_BYTES) {
        aborted = true;
        cleanupFile();
        if (!res.headersSent) {
          res.status(413).json({ error: 'الحد الأقصى لحجم الملف 50 ميجابايت.' });
        }
        req.destroy();
        return;
      }
      if (!writeStream.write(chunk)) {
        req.pause();
      }
    });

    writeStream.on('drain', () => {
      if (!aborted) {
        req.resume();
      }
    });

    req.on('end', () => {
      if (aborted) return;
      if (receivedBytes === 0) {
        cleanupFile();
        if (!res.headersSent) {
          res.status(400).json({ error: 'الملف المرفوع فارغ.' });
        }
        return;
      }
      writeStream.end(() => {
        if (!res.headersSent) {
          res.json({
            ok: true,
            filename,
            urlPath: `/materials/${filename}`,
            materialType: ext === 'pdf' ? 'pdf' : 'image',
            sizeBytes: receivedBytes,
          });
        }
      });
    });

    req.on('aborted', () => {
      aborted = true;
      cleanupFile();
    });

    req.on('error', () => {
      aborted = true;
      cleanupFile();
      if (!res.headersSent) {
        res.status(500).json({ error: 'حدث خطأ أثناء رفع الملف.' });
      }
    });

    writeStream.on('error', () => {
      aborted = true;
      cleanupFile();
      if (!res.headersSent) {
        res.status(500).json({ error: 'تعذر حفظ الملف على الخادم.' });
      }
    });
  });

  app.get('/materials/:filename', (req, res) => {
    const filename = req.params.filename || '';
    if (!SAFE_MATERIAL_FILENAME_RE.test(filename)) {
      res.status(404).end();
      return;
    }

    const filePath = path.resolve(MATERIALS_DIR, filename);
    if (!filePath.startsWith(MATERIALS_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }

    const lower = filename.toLowerCase();
    let mimeType = 'application/octet-stream';
    if (lower.endsWith('.pdf')) mimeType = 'application/pdf';
    else if (lower.endsWith('.png')) mimeType = 'image/png';
    else if (lower.endsWith('.webp')) mimeType = 'image/webp';
    else if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) mimeType = 'image/jpeg';

    const stat = fs.statSync(filePath);
    res.writeHead(200, {
      'Content-Length': stat.size,
      'Content-Type': mimeType,
      'Content-Disposition': 'inline',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(filePath).pipe(res);
  });

  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Awsim Academy server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
