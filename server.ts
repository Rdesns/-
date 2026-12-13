import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';

dotenv.config();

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
