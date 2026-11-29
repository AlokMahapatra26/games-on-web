import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { zipSync } from 'fflate';

type Bindings = {
  DB: D1Database;
  GAMES_BUCKET: R2Bucket;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
};

type UserPublic = {
  id: number;
  username: string;
  email: string;
};

type UserRow = UserPublic & {
  password_hash: string;
  created_at: string;
};

type GameRow = {
  id: number;
  slug: string;
  title: string;
  description: string;
  category: string;
  plays: number;
  creator: string;
  user_id: number | null;
  entry_file: string;
  thumbnail_key: string;
  version: number;
  created_at: string;
  likes_count: number;
  dislikes_count: number;
  comments_count: number;
};

const VALID_CATEGORIES = new Set([
  'Action',
  'Arcade',
  'Puzzle',
  'Strategy',
  'Racing',
  'Other',
]);

function normalizeCategory(raw: unknown): string {
  const val = String(raw ?? '').trim();
  return VALID_CATEGORIES.has(val) ? val : 'Arcade';
}

type CommentRow = {
  id: number;
  game_id: number;
  user_id: number;
  username: string;
  body: string;
  created_at: string;
};

type VersionRow = {
  id: number;
  game_id: number;
  version: number;
  notes: string;
  created_at: string;
};

const SESSION_COOKIE = 'session_id';
const ADMIN_COOKIE = 'admin_session';
const SESSION_TTL_DAYS = 30;
const MAX_GAMES_PER_USER = 20;
const MAX_VERSIONS_PER_GAME = 20;

const app = new Hono<{ Bindings: Bindings }>();

app.use('/api/*', async (c, next) => {
  const method = c.req.method;
  if (method === 'POST' || method === 'PATCH' || method === 'DELETE') {
    const origin = c.req.header('Origin');
    const expectedOrigin = new URL(c.req.url).origin;
    if (origin && origin !== expectedOrigin) {
      return c.json({ error: 'Forbidden' }, 403);
    }
  }
  await next();
});

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
};

function getMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot !== -1) {
    const ext = lower.slice(dot);
    if (MIME_TYPES[ext]) return MIME_TYPES[ext];
  }
  return 'application/octet-stream';
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const rand = crypto.randomUUID().slice(0, 6);
  return `${base || 'game'}-${rand}`;
}

function normalizePath(rawPath: string): string | null {
  const cleaned = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0')) {
    return null;
  }
  return cleaned;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function derivePbkdf2(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt.buffer as ArrayBuffer, iterations: 100_000, hash: 'SHA-256' },
    key,
    256
  );
  return new Uint8Array(bits);
}

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePbkdf2(password, salt);
  return `${toHex(salt)}:${toHex(hash)}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const candidate = await derivePbkdf2(password, fromHex(saltHex));
  const expected = fromHex(hashHex);
  if (candidate.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < candidate.length; i++) {
    diff |= candidate[i] ^ expected[i];
  }
  return diff === 0;
}

async function createSession(c: Context<{ Bindings: Bindings }>, userId: number) {
  const sessionId = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

  await c.env.DB.prepare(
    'INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)'
  )
    .bind(sessionId, userId, expiresAt)
    .run();

  if (Math.random() < 0.1) {
    await c.env.DB.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
  }

  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE, sessionId, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps,
    path: '/',
    maxAge: SESSION_TTL_DAYS * 86400,
  });
}

async function getSessionUser(c: Context<{ Bindings: Bindings }>): Promise<UserPublic | null> {
  const sessionId = getCookie(c, SESSION_COOKIE);
  if (!sessionId) return null;

  const user = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.email
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > datetime('now')`
  )
    .bind(sessionId)
    .first<UserPublic>();

  return user ?? null;
}

function getClientIp(c: Context<{ Bindings: Bindings }>): string {
  return (
    c.req.header('CF-Connecting-IP') ||
    c.req.header('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local'
  );
}

async function checkRateLimit(
  c: Context<{ Bindings: Bindings }>,
  bucketKey: string,
  limit: number,
  windowSeconds: number
): Promise<Response | null> {
  const now = Math.floor(Date.now() / 1000);
  const nextReset = now + windowSeconds;
  const row = await c.env.DB.prepare(
    `INSERT INTO rate_limits (key, count, reset_at)
     VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= ? THEN ? ELSE rate_limits.reset_at END
     RETURNING count, reset_at`
  )
    .bind(bucketKey, nextReset, now, now, nextReset)
    .first<{ count: number; reset_at: number }>();

  if (row && row.count > limit) {
    const retryAfter = Math.max(1, row.reset_at - now);
    return c.json(
      { error: 'Too many requests. Please try again later.' },
      429,
      { 'Retry-After': String(retryAfter) }
    );
  }
  if (Math.random() < 0.05) {
    await c.env.DB.prepare('DELETE FROM rate_limits WHERE reset_at < ?').bind(now - 3600).run();
  }
  return null;
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

async function signAdminToken(secret: string, exp: number): Promise<string> {
  const payload = String(exp);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  return `${payload}.${toHex(new Uint8Array(sig))}`;
}

async function verifyAdminToken(token: string | undefined, secret: string): Promise<boolean> {
  if (!token || !secret) return false;
  const [expStr, sigHex] = token.split('.');
  const exp = Number(expStr);
  if (!expStr || !sigHex || !Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expected = await signAdminToken(secret, exp);
  return constantTimeEqual(token, expected);
}

async function isAdminAuthenticated(c: Context<{ Bindings: Bindings }>): Promise<boolean> {
  const secret = c.env.ADMIN_PASSWORD;
  if (!secret) return false;
  const token = getCookie(c, ADMIN_COOKIE);
  return verifyAdminToken(token, secret);
}

async function verifyTurnstile(
  c: Context<{ Bindings: Bindings }>,
  token: unknown
): Promise<boolean> {
  const secret = c.env.TURNSTILE_SECRET;
  if (!secret) return true;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) {
    return false;
  }

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: getClientIp(c),
      }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

function isAllowedGameFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return Boolean(MIME_TYPES[lower.slice(dot)]);
}

async function uploadGameBundle(
  formData: FormData,
  r2Prefix: string,
  bucket: R2Bucket
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rawFiles = formData.getAll('files');
  const rawPaths = formData.getAll('paths').map((p) => String(p));

  const files = rawFiles.filter((f): f is File => f instanceof File);
  if (files.length === 0) {
    return { ok: false, error: 'Please attach at least one HTML file or zip.' };
  }
  if (files.length > 100) {
    return { ok: false, error: 'Too many files (max 100).' };
  }

  let totalBytes = 0;
  const entries: { path: string; file: File }[] = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    totalBytes += file.size;
    if (totalBytes > 25 * 1024 * 1024) {
      return { ok: false, error: 'Total game size exceeds 25 MB limit.' };
    }
    const relPath = normalizePath(rawPaths[i] || file.name);
    if (!relPath) {
      return { ok: false, error: 'Invalid file path.' };
    }
    if (!isAllowedGameFile(relPath)) {
      return { ok: false, error: `Unsupported file type: ${relPath}` };
    }
    entries.push({ path: relPath, file });
  }

  if (entries.length === 1 && /\.(html?)$/i.test(entries[0].path)) {
    entries[0].path = 'index.html';
  }

  const hasIndex = entries.some((e) => e.path.toLowerCase() === 'index.html');
  if (!hasIndex) {
    return { ok: false, error: 'Your upload must include an index.html file.' };
  }

  const BATCH_SIZE = 10;
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async ({ path, file }) => {
        const buffer = await file.arrayBuffer();
        await bucket.put(`${r2Prefix}/${path}`, buffer, {
          httpMetadata: {
            contentType: getMimeType(path),
          },
        });
      })
    );
  }

  return { ok: true };
}

function detectImageMime(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return { mime: 'image/gif', ext: 'gif' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

async function uploadThumbnail(
  file: File,
  slug: string,
  bucket: R2Bucket
): Promise<{ ok: true; key: string } | { ok: false; error: string }> {
  if (file.size > 2 * 1024 * 1024) {
    return { ok: false, error: 'Thumbnail must be under 2 MB.' };
  }
  const buffer = await file.arrayBuffer();
  const detected = detectImageMime(new Uint8Array(buffer));
  if (!detected) {
    return { ok: false, error: 'Thumbnail must be a valid PNG, JPG, WebP, or GIF image.' };
  }
  const key = `thumbnails/${slug}-${crypto.randomUUID().slice(0, 6)}.${detected.ext}`;
  await bucket.put(key, buffer, {
    httpMetadata: { contentType: detected.mime },
  });
  return { ok: true, key };
}

const GAME_SELECT_SQL = `
  SELECT
    g.id, g.slug, g.title, g.description, g.category, g.plays, g.creator, g.user_id, g.entry_file, g.thumbnail_key, g.version, g.created_at,
    COALESCE((SELECT COUNT(*) FROM game_votes v WHERE v.game_id = g.id AND v.vote = 1), 0) AS likes_count,
    COALESCE((SELECT COUNT(*) FROM game_votes v WHERE v.game_id = g.id AND v.vote = -1), 0) AS dislikes_count,
    COALESCE((SELECT COUNT(*) FROM game_comments c WHERE c.game_id = g.id), 0) AS comments_count
  FROM games g
`;

app.get('/api/config', (c) => {
  return c.json({ turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || null });
});

app.get('/api/auth/me', async (c) => {
  const user = await getSessionUser(c);
  return c.json({ user });
});

app.delete('/api/auth/me', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const { results: userGames } = await c.env.DB.prepare(
    'SELECT id, slug, thumbnail_key FROM games WHERE user_id = ?'
  )
    .bind(user.id)
    .all<{ id: number; slug: string; thumbnail_key: string }>();

  for (const g of userGames ?? []) {
    await deleteGameAndAssets(c.env.DB, c.env.GAMES_BUCKET, g.id, g.slug, g.thumbnail_key);
  }

  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id).run();
  deleteCookie(c, SESSION_COOKIE, { path: '/' });

  return c.json({ ok: true });
});

app.post('/api/auth/signup', async (c) => {
  const limited = await checkRateLimit(c, `signup:${getClientIp(c)}`, 10, 900);
  if (limited) return limited;

  const body = (await c.req.json().catch(() => ({}))) as {
    username?: string;
    email?: string;
    password?: string;
    turnstileToken?: string;
  };

  if (!(await verifyTurnstile(c, body.turnstileToken))) {
    return c.json({ error: 'Bot verification failed. Please try again.' }, 403);
  }

  const username = String(body.username ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!/^[a-zA-Z0-9_-]{3,24}$/.test(username)) {
    return c.json(
      { error: 'Username must be 3–24 characters (letters, numbers, _ or -).' },
      400
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: 'Please enter a valid email address.' }, 400);
  }
  if (password.length < 6) {
    return c.json({ error: 'Password must be at least 6 characters.' }, 400);
  }

  const existing = await c.env.DB.prepare(
    'SELECT id FROM users WHERE LOWER(username) = LOWER(?) OR email = ?'
  )
    .bind(username, email)
    .first<{ id: number }>();

  if (existing) {
    return c.json({ error: 'Username or email is already taken.' }, 409);
  }

  const passwordHash = await hashPassword(password);
  const res = await c.env.DB.prepare(
    'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)'
  )
    .bind(username, email, passwordHash)
    .run();

  const userId = Number(res.meta.last_row_id);
  await createSession(c, userId);

  return c.json({ user: { id: userId, username, email } }, 201);
});

app.post('/api/auth/login', async (c) => {
  const limited = await checkRateLimit(c, `login:${getClientIp(c)}`, 10, 900);
  if (limited) return limited;

  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
    turnstileToken?: string;
  };

  if (!(await verifyTurnstile(c, body.turnstileToken))) {
    return c.json({ error: 'Bot verification failed. Please try again.' }, 403);
  }

  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!email || !password) {
    return c.json({ error: 'Email and password are required.' }, 400);
  }

  const user = await c.env.DB.prepare(
    'SELECT id, username, email, password_hash, created_at FROM users WHERE email = ?'
  )
    .bind(email)
    .first<UserRow>();

  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return c.json({ error: 'Invalid email or password.' }, 401);
  }

  await createSession(c, user.id);
  return c.json({
    user: { id: user.id, username: user.username, email: user.email },
  });
});

app.post('/api/auth/logout', async (c) => {
  const sessionId = getCookie(c, SESSION_COOKIE);
  if (sessionId) {
    await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
  }
  return c.json({ ok: true });
});

app.get('/api/my/games', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const { results } = await c.env.DB.prepare(
    `${GAME_SELECT_SQL} WHERE g.user_id = ? ORDER BY g.id DESC LIMIT 100`
  )
    .bind(user.id)
    .all<GameRow>();

  return c.json({ games: results ?? [] });
});

async function withEdgeCache(
  c: Context<{ Bindings: Bindings }>,
  producer: () => Promise<Response>
): Promise<Response> {
  const cache = (caches as unknown as { default?: Cache }).default;
  if (!cache) {
    return producer();
  }
  const cacheKey = new Request(c.req.url, { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) {
    return hit;
  }
  const res = await producer();
  if (res.ok) {
    const toCache = res.clone();
    try {
      c.executionCtx.waitUntil(cache.put(cacheKey, toCache));
    } catch {
      await cache.put(cacheKey, toCache);
    }
  }
  return res;
}

async function purgeGamesFeedCache(c: Context<{ Bindings: Bindings }>) {
  const cache = (caches as unknown as { default?: Cache }).default;
  if (!cache) return;
  const feedUrl = new URL('/api/games', c.req.url).toString();
  try {
    c.executionCtx.waitUntil(cache.delete(new Request(feedUrl, { method: 'GET' })));
  } catch {
    await cache.delete(new Request(feedUrl, { method: 'GET' }));
  }
}

app.get('/api/games', async (c) => {
  return withEdgeCache(c, async () => {
    const q = String(c.req.query('q') ?? '').trim().slice(0, 80);
    const category = String(c.req.query('category') ?? '').trim();
    const sort = String(c.req.query('sort') ?? 'newest');

    const where: string[] = [];
    const params: (string | number)[] = [];

    if (q) {
      where.push('(g.title LIKE ? OR g.description LIKE ? OR g.creator LIKE ?)');
      const pattern = `%${q}%`;
      params.push(pattern, pattern, pattern);
    }
    if (category && VALID_CATEGORIES.has(category)) {
      where.push('g.category = ?');
      params.push(category);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const orderBy =
      sort === 'plays'
        ? 'ORDER BY g.plays DESC, g.id DESC'
        : sort === 'top'
        ? 'ORDER BY (likes_count - dislikes_count) DESC, g.plays DESC, g.id DESC'
        : 'ORDER BY g.id DESC';

    const stmt = c.env.DB.prepare(
      `${GAME_SELECT_SQL} ${whereClause} ${orderBy} LIMIT 100`
    );
    const { results } =
      params.length > 0
        ? await stmt.bind(...params).all<GameRow>()
        : await stmt.all<GameRow>();

    return new Response(JSON.stringify({ games: results ?? [] }), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=15',
      },
    });
  });
});

app.get('/api/games/:slug', async (c) => {
  const slug = c.req.param('slug');
  const user = await getSessionUser(c);

  const game = await c.env.DB.prepare(`${GAME_SELECT_SQL} WHERE g.slug = ?`)
    .bind(slug)
    .first<GameRow>();

  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }

  let userVote = 0;
  if (user) {
    const v = await c.env.DB.prepare(
      'SELECT vote FROM game_votes WHERE game_id = ? AND user_id = ?'
    )
      .bind(game.id, user.id)
      .first<{ vote: number }>();
    userVote = v?.vote ?? 0;
  }

  const [{ results: comments }, { results: versions }] = await Promise.all([
    c.env.DB.prepare(
      'SELECT id, game_id, user_id, username, body, created_at FROM game_comments WHERE game_id = ? ORDER BY id DESC LIMIT 100'
    )
      .bind(game.id)
      .all<CommentRow>(),
    c.env.DB.prepare(
      'SELECT id, game_id, version, notes, created_at FROM game_versions WHERE game_id = ? ORDER BY version DESC'
    )
      .bind(game.id)
      .all<VersionRow>(),
  ]);

  return c.json({
    game,
    userVote,
    comments: comments ?? [],
    versions: versions ?? [],
  });
});

app.post('/api/games', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Please log in to publish a game.' }, 401);
  }

  const limited = await checkRateLimit(c, `publish:${user.id}:${getClientIp(c)}`, 10, 3600);
  if (limited) return limited;

  const countRow = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt FROM games WHERE user_id = ?'
  )
    .bind(user.id)
    .first<{ cnt: number }>();
  if ((countRow?.cnt ?? 0) >= MAX_GAMES_PER_USER) {
    return c.json({ error: `Game limit reached (max ${MAX_GAMES_PER_USER} games per account).` }, 403);
  }

  const formData = await c.req.formData();
  if (!(await verifyTurnstile(c, formData.get('turnstileToken')))) {
    return c.json({ error: 'Bot verification failed. Please try again.' }, 403);
  }
  const title = String(formData.get('title') ?? '').trim().slice(0, 80);
  const description = String(formData.get('description') ?? '').trim().slice(0, 300);
  const category = normalizeCategory(formData.get('category'));
  const notes = String(formData.get('notes') ?? '').trim().slice(0, 200) || 'Initial release';

  if (!title) {
    return c.json({ error: 'Game title is required.' }, 400);
  }

  const slug = slugify(title);
  const uploadRes = await uploadGameBundle(formData, `games/${slug}/v1`, c.env.GAMES_BUCKET);
  if (!uploadRes.ok) {
    return c.json({ error: uploadRes.error }, 400);
  }

  let thumbnailKey = '';
  const thumbFile = formData.get('thumbnail');
  if (thumbFile instanceof File && thumbFile.size > 0) {
    const thumbRes = await uploadThumbnail(thumbFile, slug, c.env.GAMES_BUCKET);
    if (!thumbRes.ok) {
      return c.json({ error: thumbRes.error }, 400);
    }
    thumbnailKey = thumbRes.key;
  }

  const insertRes = await c.env.DB.prepare(
    'INSERT INTO games (slug, title, description, category, creator, user_id, entry_file, thumbnail_key, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)'
  )
    .bind(slug, title, description, category, user.username, user.id, 'index.html', thumbnailKey)
    .run();

  const gameId = Number(insertRes.meta.last_row_id);
  await c.env.DB.prepare(
    'INSERT INTO game_versions (game_id, version, notes) VALUES (?, 1, ?)'
  )
    .bind(gameId, notes)
    .run();

  const created = await c.env.DB.prepare(`${GAME_SELECT_SQL} WHERE g.id = ?`)
    .bind(gameId)
    .first<GameRow>();

  await purgeGamesFeedCache(c);
  return c.json({ game: created }, 201);
});

app.post('/api/games/:slug/versions', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Please log in to update a game.' }, 401);
  }

  const limited = await checkRateLimit(c, `version:${user.id}`, 20, 3600);
  if (limited) return limited;

  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare(
    'SELECT id, user_id, version FROM games WHERE slug = ?'
  )
    .bind(slug)
    .first<{ id: number; user_id: number | null; version: number }>();

  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }
  if (game.user_id !== user.id) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const formData = await c.req.formData();
  const notes = String(formData.get('notes') ?? '').trim().slice(0, 200) || 'Update';
  const nextVersion = (game.version || 1) + 1;
  if (nextVersion > MAX_VERSIONS_PER_GAME) {
    return c.json({ error: `Version limit reached (max ${MAX_VERSIONS_PER_GAME} versions per game).` }, 403);
  }

  const uploadRes = await uploadGameBundle(
    formData,
    `games/${slug}/v${nextVersion}`,
    c.env.GAMES_BUCKET
  );
  if (!uploadRes.ok) {
    return c.json({ error: uploadRes.error }, 400);
  }

  await c.env.DB.prepare('UPDATE games SET version = ? WHERE id = ?')
    .bind(nextVersion, game.id)
    .run();

  await c.env.DB.prepare(
    'INSERT INTO game_versions (game_id, version, notes) VALUES (?, ?, ?)'
  )
    .bind(game.id, nextVersion, notes)
    .run();

  const [updatedGame, { results: versions }] = await Promise.all([
    c.env.DB.prepare(`${GAME_SELECT_SQL} WHERE g.id = ?`).bind(game.id).first<GameRow>(),
    c.env.DB.prepare(
      'SELECT id, game_id, version, notes, created_at FROM game_versions WHERE game_id = ? ORDER BY version DESC'
    )
      .bind(game.id)
      .all<VersionRow>(),
  ]);

  return c.json({ game: updatedGame, versions: versions ?? [] }, 201);
});

app.patch('/api/games/:slug', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Please log in to edit a game.' }, 401);
  }

  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare(
    'SELECT id, user_id FROM games WHERE slug = ?'
  )
    .bind(slug)
    .first<{ id: number; user_id: number | null }>();

  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }
  if (game.user_id !== user.id) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    title?: string;
    description?: string;
    category?: string;
  };
  const title = String(body.title ?? '').trim().slice(0, 80);
  const description = String(body.description ?? '').trim().slice(0, 300);
  const category = normalizeCategory(body.category);

  if (!title) {
    return c.json({ error: 'Game title is required.' }, 400);
  }

  await c.env.DB.prepare('UPDATE games SET title = ?, description = ?, category = ? WHERE id = ?')
    .bind(title, description, category, game.id)
    .run();

  const updated = await c.env.DB.prepare(`${GAME_SELECT_SQL} WHERE g.id = ?`)
    .bind(game.id)
    .first<GameRow>();

  await purgeGamesFeedCache(c);
  return c.json({ game: updated });
});

app.post('/api/games/:slug/thumbnail', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Please log in to update thumbnail.' }, 401);
  }

  const limited = await checkRateLimit(c, `thumb:${user.id}`, 20, 3600);
  if (limited) return limited;

  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare(
    'SELECT id, user_id, thumbnail_key FROM games WHERE slug = ?'
  )
    .bind(slug)
    .first<{ id: number; user_id: number | null; thumbnail_key: string }>();

  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }
  if (game.user_id !== user.id) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const formData = await c.req.formData();
  const thumbFile = formData.get('thumbnail');
  if (!(thumbFile instanceof File) || thumbFile.size === 0) {
    return c.json({ error: 'Please select an image file.' }, 400);
  }

  const thumbRes = await uploadThumbnail(thumbFile, slug, c.env.GAMES_BUCKET);
  if (!thumbRes.ok) {
    return c.json({ error: thumbRes.error }, 400);
  }

  if (game.thumbnail_key) {
    await c.env.GAMES_BUCKET.delete(game.thumbnail_key);
  }

  await c.env.DB.prepare('UPDATE games SET thumbnail_key = ? WHERE id = ?')
    .bind(thumbRes.key, game.id)
    .run();

  const updated = await c.env.DB.prepare(`${GAME_SELECT_SQL} WHERE g.id = ?`)
    .bind(game.id)
    .first<GameRow>();

  await purgeGamesFeedCache(c);
  return c.json({ game: updated });
});

app.get('/api/thumbnails/:slug', async (c) => {
  return withEdgeCache(c, async () => {
    const slug = c.req.param('slug');
    const game = await c.env.DB.prepare(
      'SELECT thumbnail_key FROM games WHERE slug = ?'
    )
      .bind(slug)
      .first<{ thumbnail_key: string }>();

    if (!game?.thumbnail_key) {
      return c.text('Not found', 404);
    }

    const object = await c.env.GAMES_BUCKET.get(game.thumbnail_key);
    if (!object) {
      return c.text('Not found', 404);
    }

    const headers = new Headers();
    headers.set('Content-Type', object.httpMetadata?.contentType || 'image/png');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Security-Policy', "default-src 'none'");
    headers.set('Cache-Control', 'public, max-age=86400');
    return new Response(object.body, { headers });
  });
});

app.get('/api/games/:slug/download', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const limited = await checkRateLimit(c, `download:${user.id}`, 30, 3600);
  if (limited) return limited;

  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare(
    'SELECT id, user_id, version FROM games WHERE slug = ?'
  )
    .bind(slug)
    .first<{ id: number; user_id: number | null; version: number }>();

  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }
  if (game.user_id !== user.id) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const ver = game.version || 1;
  let prefix = `games/${slug}/v${ver}/`;
  let listed = await c.env.GAMES_BUCKET.list({ prefix });

  if (listed.objects.length === 0 && ver === 1) {
    prefix = `games/${slug}/`;
    listed = await c.env.GAMES_BUCKET.list({ prefix });
  }

  const files = listed.objects.filter((o) => {
    const rel = o.key.slice(prefix.length);
    return rel.length > 0 && !/^v\d+\//.test(rel);
  });

  if (files.length === 0) {
    return c.json({ error: 'No files found for this game.' }, 404);
  }

  if (files.length === 1 && files[0].key.slice(prefix.length).toLowerCase() === 'index.html') {
    const obj = await c.env.GAMES_BUCKET.get(files[0].key);
    if (!obj) return c.json({ error: 'File not found.' }, 404);
    const headers = new Headers();
    headers.set('Content-Type', 'text/html; charset=utf-8');
    headers.set(
      'Content-Disposition',
      `attachment; filename="${slug}-v${ver}.html"`
    );
    return new Response(obj.body, { headers });
  }

  const zipEntries: Record<string, Uint8Array> = {};
  await Promise.all(
    files.map(async (item) => {
      const obj = await c.env.GAMES_BUCKET.get(item.key);
      if (obj) {
        zipEntries[item.key.slice(prefix.length)] = new Uint8Array(
          await obj.arrayBuffer()
        );
      }
    })
  );

  const zipped = zipSync(zipEntries);
  const headers = new Headers();
  headers.set('Content-Type', 'application/zip');
  headers.set(
    'Content-Disposition',
    `attachment; filename="${slug}-v${ver}.zip"`
  );
  return new Response(new Uint8Array(zipped), { headers });
});

app.post('/api/games/:slug/play', async (c) => {
  const slug = c.req.param('slug');
  const limited = await checkRateLimit(c, `play:${getClientIp(c)}:${slug}`, 10, 3600);
  if (limited) return limited;

  const game = await c.env.DB.prepare(
    'UPDATE games SET plays = plays + 1 WHERE slug = ? RETURNING plays'
  )
    .bind(slug)
    .first<{ plays: number }>();

  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }
  return c.json({ plays: game.plays });
});

app.post('/api/games/:slug/vote', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Please log in to vote.' }, 401);
  }

  const limited = await checkRateLimit(c, `vote:${user.id}`, 60, 300);
  if (limited) return limited;

  const slug = c.req.param('slug');
  const body = (await c.req.json().catch(() => ({}))) as { vote?: number };
  const vote = body.vote === 1 ? 1 : body.vote === -1 ? -1 : 0;
  if (vote === 0) {
    return c.json({ error: 'Vote must be 1 or -1.' }, 400);
  }

  const game = await c.env.DB.prepare('SELECT id FROM games WHERE slug = ?')
    .bind(slug)
    .first<{ id: number }>();
  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }

  const existing = await c.env.DB.prepare(
    'SELECT vote FROM game_votes WHERE game_id = ? AND user_id = ?'
  )
    .bind(game.id, user.id)
    .first<{ vote: number }>();

  let nextUserVote = vote;
  if (existing && existing.vote === vote) {
    await c.env.DB.prepare(
      'DELETE FROM game_votes WHERE game_id = ? AND user_id = ?'
    )
      .bind(game.id, user.id)
      .run();
    nextUserVote = 0;
  } else {
    await c.env.DB.prepare(
      `INSERT INTO game_votes (game_id, user_id, vote)
       VALUES (?, ?, ?)
       ON CONFLICT(game_id, user_id) DO UPDATE SET vote = excluded.vote`
    )
      .bind(game.id, user.id, vote)
      .run();
  }

  const counts = await c.env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN vote = 1 THEN 1 ELSE 0 END), 0) AS likes_count,
       COALESCE(SUM(CASE WHEN vote = -1 THEN 1 ELSE 0 END), 0) AS dislikes_count
     FROM game_votes WHERE game_id = ?`
  )
    .bind(game.id)
    .first<{ likes_count: number; dislikes_count: number }>();

  return c.json({
    likes_count: counts?.likes_count ?? 0,
    dislikes_count: counts?.dislikes_count ?? 0,
    userVote: nextUserVote,
  });
});

app.post('/api/games/:slug/comments', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Please log in to comment.' }, 401);
  }

  const limited = await checkRateLimit(c, `comment:${user.id}`, 20, 600);
  if (limited) return limited;

  const slug = c.req.param('slug');
  const bodyObj = (await c.req.json().catch(() => ({}))) as { body?: string };
  const text = String(bodyObj.body ?? '').trim().slice(0, 500);
  if (!text) {
    return c.json({ error: 'Comment cannot be empty.' }, 400);
  }

  const game = await c.env.DB.prepare('SELECT id FROM games WHERE slug = ?')
    .bind(slug)
    .first<{ id: number }>();
  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }

  const res = await c.env.DB.prepare(
    'INSERT INTO game_comments (game_id, user_id, username, body) VALUES (?, ?, ?, ?)'
  )
    .bind(game.id, user.id, user.username, text)
    .run();

  const comment = await c.env.DB.prepare(
    'SELECT id, game_id, user_id, username, body, created_at FROM game_comments WHERE id = ?'
  )
    .bind(Number(res.meta.last_row_id))
    .first<CommentRow>();

  return c.json({ comment }, 201);
});

app.delete('/api/comments/:id', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const id = Number(c.req.param('id'));
  const comment = await c.env.DB.prepare(
    'SELECT id, user_id FROM game_comments WHERE id = ?'
  )
    .bind(id)
    .first<{ id: number; user_id: number }>();

  if (!comment) {
    return c.json({ error: 'Comment not found' }, 404);
  }
  if (comment.user_id !== user.id) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM game_comments WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

app.delete('/api/games/:slug', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare(
    'SELECT id, user_id, thumbnail_key FROM games WHERE slug = ?'
  )
    .bind(slug)
    .first<{ id: number; user_id: number | null; thumbnail_key: string }>();

  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }
  if (game.user_id !== user.id) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  await c.env.DB.prepare('DELETE FROM games WHERE id = ?').bind(game.id).run();

  if (game.thumbnail_key) {
    await c.env.GAMES_BUCKET.delete(game.thumbnail_key);
  }

  const listed = await c.env.GAMES_BUCKET.list({ prefix: `games/${slug}/` });
  if (listed.objects.length > 0) {
    await c.env.GAMES_BUCKET.delete(listed.objects.map((o) => o.key));
  }

  return c.json({ ok: true });
});

async function deleteGameAndAssets(
  db: D1Database,
  bucket: R2Bucket,
  gameId: number,
  slug: string,
  thumbnailKey: string
) {
  await db.prepare('DELETE FROM games WHERE id = ?').bind(gameId).run();
  if (thumbnailKey) {
    await bucket.delete(thumbnailKey);
  }
  const listed = await bucket.list({ prefix: `games/${slug}/` });
  if (listed.objects.length > 0) {
    await bucket.delete(listed.objects.map((o) => o.key));
  }
}

app.get('/api/admin/me', async (c) => {
  const isAdmin = await isAdminAuthenticated(c);
  return c.json({ isAdmin, email: isAdmin ? c.env.ADMIN_EMAIL ?? null : null });
});

app.post('/api/admin/login', async (c) => {
  const limited = await checkRateLimit(c, `admin_login:${getClientIp(c)}`, 5, 900);
  if (limited) return limited;

  const adminEmail = c.env.ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = c.env.ADMIN_PASSWORD;
  if (!adminEmail || !adminPassword) {
    return c.json({ error: 'Admin credentials are not configured on the server.' }, 503);
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    password?: string;
  };
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!constantTimeEqual(email, adminEmail) || !constantTimeEqual(password, adminPassword)) {
    return c.json({ error: 'Invalid admin email or password.' }, 401);
  }

  const exp = Math.floor(Date.now() / 1000) + 86400;
  const token = await signAdminToken(adminPassword, exp);
  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps,
    path: '/',
    maxAge: 86400,
  });

  return c.json({ isAdmin: true, email: adminEmail });
});

app.post('/api/admin/logout', (c) => {
  deleteCookie(c, ADMIN_COOKIE, { path: '/' });
  return c.json({ ok: true });
});

app.get('/api/admin/overview', async (c) => {
  if (!(await isAdminAuthenticated(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const now = Math.floor(Date.now() / 1000);
  const [
    countsRow,
    { results: users },
    { results: games },
    { results: comments },
    { results: versions },
    { results: rateLimits },
  ] = await Promise.all([
    c.env.DB.prepare(
      `SELECT
        (SELECT COUNT(*) FROM users) AS total_users,
        (SELECT COUNT(*) FROM games) AS total_games,
        (SELECT COUNT(*) FROM sessions WHERE expires_at > datetime('now')) AS active_sessions,
        (SELECT COUNT(*) FROM game_votes) AS total_votes,
        (SELECT COUNT(*) FROM game_comments) AS total_comments,
        (SELECT COUNT(*) FROM game_versions) AS total_versions`
    ).first<{
      total_users: number;
      total_games: number;
      active_sessions: number;
      total_votes: number;
      total_comments: number;
      total_versions: number;
    }>(),
    c.env.DB.prepare(
      `SELECT
         u.id, u.username, u.email, u.created_at,
         COALESCE((SELECT COUNT(*) FROM games g WHERE g.user_id = u.id), 0) AS games_count,
         COALESCE((SELECT COUNT(*) FROM game_comments c WHERE c.user_id = u.id), 0) AS comments_count
       FROM users u
       ORDER BY u.id DESC LIMIT 100`
    ).all(),
    c.env.DB.prepare(`${GAME_SELECT_SQL} ORDER BY g.id DESC LIMIT 100`).all<GameRow>(),
    c.env.DB.prepare(
      `SELECT
         c.id, c.game_id, c.user_id, c.username, c.body, c.created_at,
         g.slug AS game_slug, g.title AS game_title
       FROM game_comments c
       JOIN games g ON g.id = c.game_id
       ORDER BY c.id DESC LIMIT 100`
    ).all(),
    c.env.DB.prepare(
      `SELECT
         v.id, v.game_id, v.version, v.notes, v.created_at,
         g.slug AS game_slug, g.title AS game_title
       FROM game_versions v
       JOIN games g ON g.id = v.game_id
       ORDER BY v.id DESC LIMIT 50`
    ).all(),
    c.env.DB.prepare(
      `SELECT key, count, reset_at
       FROM rate_limits
       WHERE reset_at > ?
       ORDER BY reset_at DESC LIMIT 50`
    )
      .bind(now)
      .all(),
  ]);

  return c.json({
    stats: countsRow ?? {
      total_users: 0,
      total_games: 0,
      active_sessions: 0,
      total_votes: 0,
      total_comments: 0,
      total_versions: 0,
    },
    users: users ?? [],
    games: games ?? [],
    comments: comments ?? [],
    versions: versions ?? [],
    rateLimits: rateLimits ?? [],
  });
});

app.delete('/api/admin/games/:slug', async (c) => {
  if (!(await isAdminAuthenticated(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare(
    'SELECT id, thumbnail_key FROM games WHERE slug = ?'
  )
    .bind(slug)
    .first<{ id: number; thumbnail_key: string }>();
  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }
  await deleteGameAndAssets(c.env.DB, c.env.GAMES_BUCKET, game.id, slug, game.thumbnail_key);
  await purgeGamesFeedCache(c);
  return c.json({ ok: true });
});

app.delete('/api/admin/comments/:id', async (c) => {
  if (!(await isAdminAuthenticated(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const id = Number(c.req.param('id'));
  await c.env.DB.prepare('DELETE FROM game_comments WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

app.delete('/api/admin/users/:id', async (c) => {
  if (!(await isAdminAuthenticated(c))) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const id = Number(c.req.param('id'));
  const { results: userGames } = await c.env.DB.prepare(
    'SELECT id, slug, thumbnail_key FROM games WHERE user_id = ?'
  )
    .bind(id)
    .all<{ id: number; slug: string; thumbnail_key: string }>();

  for (const g of userGames ?? []) {
    await deleteGameAndAssets(c.env.DB, c.env.GAMES_BUCKET, g.id, g.slug, g.thumbnail_key);
  }
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

app.get('/api/games/:slug/save', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare('SELECT id FROM games WHERE slug = ?')
    .bind(slug)
    .first<{ id: number }>();
  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }

  const save = await c.env.DB.prepare(
    'SELECT data, updated_at FROM game_saves WHERE game_id = ? AND user_id = ?'
  )
    .bind(game.id, user.id)
    .first<{ data: string; updated_at: string }>();

  let parsed: unknown = null;
  if (save?.data) {
    try {
      parsed = JSON.parse(save.data);
    } catch {
      parsed = null;
    }
  }

  return c.json({ data: parsed, updated_at: save?.updated_at ?? null });
});

app.put('/api/games/:slug/save', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Please log in to save progress.' }, 401);
  }

  const slug = c.req.param('slug');
  const limited = await checkRateLimit(c, `save:${user.id}:${slug}`, 30, 60);
  if (limited) return limited;

  const game = await c.env.DB.prepare('SELECT id FROM games WHERE slug = ?')
    .bind(slug)
    .first<{ id: number }>();
  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }

  const body = (await c.req.json().catch(() => ({}))) as { data?: unknown };
  const serialized = JSON.stringify(body.data ?? null);
  if (serialized.length > 65536) {
    return c.json({ error: 'Save data exceeds 64 KB limit.' }, 413);
  }

  await c.env.DB.prepare(
    `INSERT INTO game_saves (game_id, user_id, data, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(game_id, user_id) DO UPDATE SET
       data = excluded.data,
       updated_at = datetime('now')`
  )
    .bind(game.id, user.id, serialized)
    .run();

  return c.json({ ok: true });
});

app.delete('/api/games/:slug/save', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const slug = c.req.param('slug');
  const game = await c.env.DB.prepare('SELECT id FROM games WHERE slug = ?')
    .bind(slug)
    .first<{ id: number }>();
  if (!game) {
    return c.json({ error: 'Game not found' }, 404);
  }

  await c.env.DB.prepare(
    'DELETE FROM game_saves WHERE game_id = ? AND user_id = ?'
  )
    .bind(game.id, user.id)
    .run();

  return c.json({ ok: true });
});

app.get('/sdk.js', () => {
  const js = `(function () {
  var pending = {};
  var seq = 0;

  window.addEventListener('message', function (e) {
    var msg = e.data;
    if (!msg || typeof msg !== 'object' || !msg.requestId) return;
    var cb = pending[msg.requestId];
    if (!cb) return;
    delete pending[msg.requestId];
    clearTimeout(cb.timer);
    cb.resolve(msg);
  });

  function send(type, payload) {
    return new Promise(function (resolve) {
      var id = 'gow_' + (++seq) + '_' + Date.now();
      var timer = setTimeout(function () {
        delete pending[id];
        resolve({ ok: false, data: null });
      }, 5000);
      pending[id] = { resolve: resolve, timer: timer };
      window.parent.postMessage({ type: type, requestId: id, data: payload }, '*');
    });
  }

  window.GamesOnWeb = {
    load: function () {
      return send('GOW_LOAD').then(function (r) { return r.data !== undefined ? r.data : null; });
    },
    save: function (data) {
      return send('GOW_SAVE', data).then(function (r) { return Boolean(r.ok); });
    },
    clear: function () {
      return send('GOW_CLEAR').then(function (r) { return Boolean(r.ok); });
    }
  };
})();
`;
  return new Response(js, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
    },
  });
});

app.get('/sandbox/:slug/*', async (c) => {
  return withEdgeCache(c, async () => {
    const slug = c.req.param('slug');
    const prefix = `/sandbox/${slug}/`;
    const reqPath = new URL(c.req.url).pathname;
    const rawSubPath = reqPath.startsWith(prefix) ? reqPath.slice(prefix.length) : '';
    const subPath = normalizePath(rawSubPath || 'index.html');

    if (!subPath) {
      return c.text('Invalid path', 400);
    }

    const game = await c.env.DB.prepare('SELECT version FROM games WHERE slug = ?')
      .bind(slug)
      .first<{ version: number }>();

    const ver = game?.version ?? 1;
    let object = await c.env.GAMES_BUCKET.get(`games/${slug}/v${ver}/${subPath}`);
    if (!object && ver === 1) {
      object = await c.env.GAMES_BUCKET.get(`games/${slug}/${subPath}`);
    }

    if (!object) {
      return c.text('Not found', 404);
    }

    const headers = new Headers();
    headers.set(
      'Content-Type',
      object.httpMetadata?.contentType || getMimeType(subPath)
    );
    headers.set(
      'Content-Security-Policy',
      "sandbox allow-scripts allow-pointer-lock allow-modals; frame-ancestors 'self'"
    );
    headers.set('Access-Control-Allow-Origin', '*');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cache-Control', 'public, max-age=3600');

    return new Response(object.body, { headers });
  });
});

export default app;
