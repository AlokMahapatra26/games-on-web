import { useEffect, useRef, useState } from 'react';
import { unzipSync } from 'fflate';
import { Download, Gamepad2, LogOut, MessageSquare, Moon, Pencil, Play, Plus, RefreshCw, Search, Shield, Sun, ThumbsDown, ThumbsUp, Trash2, Upload, User as UserIcon } from 'lucide-react';

type User = {
  id: number;
  username: string;
  email: string;
};

type Game = {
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

const CATEGORIES = ['Action', 'Arcade', 'Puzzle', 'Strategy', 'Racing', 'Other'] as const;

type Comment = {
  id: number;
  game_id: number;
  user_id: number;
  username: string;
  body: string;
  created_at: string;
};

type Version = {
  id: number;
  game_id: number;
  version: number;
  notes: string;
  created_at: string;
};

function navigate(path: string) {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return path;
}

async function extractUploadFiles(file: File): Promise<{ path: string; blob: Blob }[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return [{ path: 'index.html', blob: file }];
  }

  if (lower.endsWith('.zip')) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const unzipped = unzipSync(buf);
    const rawEntries = Object.entries(unzipped).filter(
      ([name]) => !name.endsWith('/') && !name.startsWith('__MACOSX/')
    );

    if (rawEntries.length === 0) {
      throw new Error('The zip file is empty.');
    }

    const firstSegments = rawEntries.map(([name]) => name.split('/')[0]);
    const allShareTopDir =
      rawEntries.every(([name]) => name.includes('/')) &&
      firstSegments.every((seg) => seg === firstSegments[0]);

    const prefixLen = allShareTopDir ? firstSegments[0].length + 1 : 0;

    return rawEntries.map(([name, data]) => ({
      path: name.slice(prefixLen),
      blob: new Blob([new Uint8Array(data)]),
    }));
  }

  throw new Error('Please upload an .html file or a .zip archive.');
}

export default function App() {
  const path = usePath();
  const [user, setUser] = useState<User | null>(null);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [dark, setDark] = useState(() =>
    document.documentElement.getAttribute('data-theme') === 'dark'
  );

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    if (next) {
      document.documentElement.setAttribute('data-theme', 'dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('theme', 'light');
    }
  }

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json() as Promise<{ user: User | null }>)
      .then((data) => setUser(data.user ?? null))
      .finally(() => setAuthLoaded(true));
    fetch('/api/config')
      .then((r) => r.json() as Promise<{ turnstileSiteKey?: string | null }>)
      .then((data) => setTurnstileSiteKey(data.turnstileSiteKey ?? null))
      .catch(() => {});
  }, []);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    if (path === '/publish' || path === '/profile') navigate('/');
  }

  const playMatch = path.match(/^\/play\/([^/]+)$/);

  return (
    <div>
      <header className="topbar">
        <div className="topbar-inner">
          <a
            href="/"
            className="brand"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            <span>Games On Web</span>
          </a>

          <div className="nav-actions">
            <button
              type="button"
              className="btn btn-outline btn-icon"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={dark ? 'Light mode' : 'Dark mode'}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            {authLoaded && user ? (
              <>
                <a
                  href="/profile"
                  className="btn btn-outline btn-icon"
                  title={`Profile (@${user.username})`}
                  aria-label={`Profile (@${user.username})`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/profile');
                  }}
                >
                  <UserIcon size={16} />
                </a>
                {path !== '/publish' && (
                  <a
                    href="/publish"
                    className="btn btn-red btn-icon"
                    title="Publish Game"
                    aria-label="Publish Game"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/publish');
                    }}
                  >
                    <Plus size={16} />
                  </a>
                )}
                <button
                  className="btn btn-outline btn-icon"
                  onClick={handleLogout}
                  title="Log out"
                  aria-label="Log out"
                >
                  <LogOut size={16} />
                </button>
              </>
            ) : authLoaded ? (
              <>
                <a
                  href="/login"
                  className="btn btn-outline"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/login');
                  }}
                >
                  Log in
                </a>
                <a
                  href="/signup"
                  className="btn btn-red"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/signup');
                  }}
                >
                  Sign up
                </a>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main className="container">
        {path === '/login' ? (
          <AuthPage mode="login" turnstileSiteKey={turnstileSiteKey} onAuth={(u) => { setUser(u); navigate('/'); }} />
        ) : path === '/signup' ? (
          <AuthPage mode="signup" turnstileSiteKey={turnstileSiteKey} onAuth={(u) => { setUser(u); navigate('/'); }} />
        ) : path === '/admin' ? (
          <AdminPage />
        ) : path === '/profile' ? (
          <ProfilePage
            user={user}
            authLoaded={authLoaded}
            onAccountDeleted={() => {
              setUser(null);
              navigate('/');
            }}
          />
        ) : path === '/publish' ? (
          <PublishPage user={user} authLoaded={authLoaded} turnstileSiteKey={turnstileSiteKey} />
        ) : playMatch ? (
          <PlayPage slug={decodeURIComponent(playMatch[1])} user={user} />
        ) : (
          <HomePage user={user} />
        )}
      </main>
    </div>
  );
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        opts: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      remove: (id: string) => void;
    };
  }
}

function TurnstileWidget({
  siteKey,
  onToken,
}: {
  siteKey: string | null;
  onToken: (token: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!siteKey || !containerRef.current) return;
    let widgetId: string | null = null;
    let cancelled = false;

    const mount = () => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      widgetId = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        callback: (t) => onToken(t),
        'expired-callback': () => onToken(''),
        'error-callback': () => onToken(''),
      });
    };

    if (window.turnstile) {
      mount();
    } else {
      const existing = document.querySelector('script[data-turnstile="1"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.dataset.turnstile = '1';
        script.addEventListener('load', mount);
        document.head.appendChild(script);
      } else {
        existing.addEventListener('load', mount);
      }
    }

    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [siteKey, onToken]);

  if (!siteKey) return null;
  return <div ref={containerRef} style={{ marginBottom: 14 }} />;
}

function GameThumbnail({ game, showHoverPlay }: { game: Game; showHoverPlay?: boolean }) {
  return (
    <div className={`card-thumb-wrap${game.thumbnail_key ? '' : ' card-thumb-empty'}`}>
      {game.thumbnail_key ? (
        <img
          className="card-thumb"
          src={`/api/thumbnails/${encodeURIComponent(game.slug)}?k=${encodeURIComponent(game.thumbnail_key)}`}
          alt={game.title}
          loading="lazy"
        />
      ) : (
        <Gamepad2 size={28} />
      )}
      <span className="thumb-version">v{game.version}</span>
      {showHoverPlay && (
        <div className="thumb-play-overlay" aria-hidden="true">
          <span className="thumb-play-pill">
            <Play size={14} fill="currentColor" /> Play
          </span>
        </div>
      )}
    </div>
  );
}

function HomePage({ user }: { user: User | null }) {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [sort, setSort] = useState<'newest' | 'plays' | 'top'>('newest');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (debouncedQuery) params.set('q', debouncedQuery);
    if (category !== 'All') params.set('category', category);
    if (sort !== 'newest') params.set('sort', sort);
    const qs = params.toString();

    fetch(`/api/games${qs ? `?${qs}` : ''}`)
      .then((r) => r.json() as Promise<{ games?: Game[] }>)
      .then((data) => setGames(data.games ?? []))
      .finally(() => setLoading(false));
  }, [debouncedQuery, category, sort]);

  return (
    <div>
      <div className="page-header" style={{ marginBottom: 16 }}>
        <h1 className="page-title">All Games</h1>
        <span className="muted">
          {loading ? 'Loading...' : `${games.length} game${games.length === 1 ? '' : 's'}`}
        </span>
      </div>

      <div className="discover-bar">
        <div className="search-wrap">
          <Search size={15} className="search-icon" />
          <input
            className="input search-input"
            type="search"
            placeholder="Search games or creators..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          className="input sort-select"
          value={sort}
          onChange={(e) => setSort(e.target.value as 'newest' | 'plays' | 'top')}
          aria-label="Sort games"
        >
          <option value="newest">Newest</option>
          <option value="plays">Most Played</option>
          <option value="top">Top Rated</option>
        </select>
      </div>

      <div className="category-pills">
        {['All', ...CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            className={`pill-btn ${category === cat ? 'pill-btn-active' : ''}`}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {!loading && games.length === 0 ? (
        <div className="empty-box">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>
            {debouncedQuery || category !== 'All'
              ? 'No games match your filter.'
              : 'No games published yet.'}
          </p>
          {!debouncedQuery && category === 'All' && (
            <>
              <p className="muted" style={{ margin: '0 0 18px' }}>
                Be the first to upload an HTML game.
              </p>
              <button
                className="btn btn-red"
                onClick={() => navigate(user ? '/publish' : '/signup')}
              >
                {user ? '+ Publish Game' : 'Create Account to Publish'}
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="grid">
          {games.map((g) => (
            <a
              key={g.id}
              href={`/play/${g.slug}`}
              className="card card-interactive"
              onClick={(e) => {
                e.preventDefault();
                navigate(`/play/${g.slug}`);
              }}
            >
              <GameThumbnail game={g} showHoverPlay />
              <div className="card-body">
                <div>
                  <div className="card-top-row">
                    <h2 className="card-title">{g.title}</h2>
                    <span className="muted" style={{ fontSize: 11 }}>{g.category}</span>
                  </div>
                  {g.description && <p className="card-desc">{g.description}</p>}
                </div>
                <div className="card-footer">
                  <span className="card-author">
                    <span className="author-dot">
                      {g.creator.slice(0, 1).toUpperCase()}
                    </span>
                    {g.creator}
                  </span>
                  <div className="card-stats" style={{ marginTop: 0, gap: 10 }}>
                    <span className="stat-item" title="Plays">
                      <Play size={12} /> {g.plays}
                    </span>
                    <span className="stat-item" title="Likes">
                      <ThumbsUp size={12} /> {g.likes_count}
                    </span>
                    <span className="stat-item" title="Comments">
                      <MessageSquare size={12} /> {g.comments_count}
                    </span>
                  </div>
                </div>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function AuthPage({
  mode,
  turnstileSiteKey,
  onAuth,
}: {
  mode: 'login' | 'signup';
  turnstileSiteKey: string | null;
  onAuth: (user: User) => void;
}) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        mode === 'signup'
          ? { username, email, password, turnstileToken }
          : { email, password, turnstileToken };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as { user?: User; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Authentication failed.');
      }

      onAuth(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="form-card">
      <div className="page-header" style={{ marginBottom: 20 }}>
        <h1 className="page-title">
          {mode === 'signup' ? 'Create Account' : 'Log In'}
        </h1>
        <button className="btn btn-outline" onClick={() => navigate('/')}>
          Cancel
        </button>
      </div>

      {error && <div className="error-box">{error}</div>}

      <form onSubmit={handleSubmit}>
        {mode === 'signup' && (
          <div className="field">
            <label className="label" htmlFor="username">
              Username
            </label>
            <input
              id="username"
              className="input"
              type="text"
              placeholder="e.g. pixel_dev"
              maxLength={24}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
        )}

        <div className="field">
          <label className="label" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className="input"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            className="input"
            type="password"
            placeholder="At least 6 characters"
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />

        <button
          type="submit"
          className="btn btn-red"
          style={{ width: '100%', marginBottom: 14 }}
          disabled={submitting}
        >
          {submitting
            ? 'Please wait...'
            : mode === 'signup'
            ? 'Create Account'
            : 'Log In'}
        </button>

        <div className="muted" style={{ textAlign: 'center' }}>
          {mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <a
                href="/login"
                style={{ color: 'var(--red)', fontWeight: 600 }}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/login');
                }}
              >
                Log in
              </a>
            </>
          ) : (
            <>
              Need an account?{' '}
              <a
                href="/signup"
                style={{ color: 'var(--red)', fontWeight: 600 }}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/signup');
                }}
              >
                Sign up
              </a>
            </>
          )}
        </div>
      </form>
    </div>
  );
}

function PublishPage({
  user,
  authLoaded,
  turnstileSiteKey,
}: {
  user: User | null;
  authLoaded: boolean;
  turnstileSiteKey: string | null;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Arcade');
  const [notes, setNotes] = useState('');
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!authLoaded) {
    return <p className="muted">Loading...</p>;
  }

  if (!user) {
    return (
      <div className="form-card" style={{ textAlign: 'center' }}>
        <h1 className="page-title" style={{ marginBottom: 8 }}>
          Log in to Publish
        </h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          Create a free account or log in to publish your HTML games.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button className="btn btn-outline" onClick={() => navigate('/login')}>
            Log in
          </button>
          <button className="btn btn-red" onClick={() => navigate('/signup')}>
            Sign up
          </button>
        </div>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!title.trim()) {
      setError('Please enter a game title.');
      return;
    }
    if (!selectedFile) {
      setError('Please select an .html or .zip file.');
      return;
    }

    setSubmitting(true);
    try {
      const extracted = await extractUploadFiles(selectedFile);
      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('category', category);
      if (description.trim()) formData.append('description', description.trim());
      if (notes.trim()) formData.append('notes', notes.trim());
      if (thumbnailFile) formData.append('thumbnail', thumbnailFile);
      if (turnstileToken) formData.append('turnstileToken', turnstileToken);

      for (const item of extracted) {
        formData.append('files', item.blob, item.path);
        formData.append('paths', item.path);
      }

      const res = await fetch('/api/games', {
        method: 'POST',
        body: formData,
      });

      const data = (await res.json()) as { game?: Game; error?: string };
      if (!res.ok || !data.game) {
        throw new Error(data.error || 'Failed to publish game.');
      }

      navigate(`/play/${data.game.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="form-card">
      <div className="page-header" style={{ marginBottom: 16 }}>
        <h1 className="page-title">Publish a Game</h1>
        <button className="btn btn-outline" onClick={() => navigate('/')}>
          Cancel
        </button>
      </div>

      <p className="muted" style={{ marginTop: 0, marginBottom: 18 }}>
        Publishing as <strong>@{user.username}</strong>
      </p>

      {error && <div className="error-box">{error}</div>}

      <form onSubmit={handleSubmit}>
        <div className="field">
          <label className="label" htmlFor="title">
            Game Title
          </label>
          <input
            id="title"
            className="input"
            type="text"
            placeholder="e.g. Space Dodge"
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="category">
            Category
          </label>
          <select
            id="category"
            className="input"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="label" htmlFor="description">
            Description <span className="muted">(optional)</span>
          </label>
          <textarea
            id="description"
            className="input"
            rows={2}
            placeholder="Short description or controls..."
            maxLength={300}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="notes">
            Version Notes <span className="muted">(optional)</span>
          </label>
          <input
            id="notes"
            className="input"
            type="text"
            placeholder="Initial release"
            maxLength={200}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="thumb-file">
            Thumbnail Image <span className="muted">(optional, PNG/JPG/WebP/GIF)</span>
          </label>
          <label className="dropzone" style={{ display: 'block', padding: '14px 16px' }}>
            <input
              id="thumb-file"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              style={{ display: 'none' }}
              onChange={(e) => setThumbnailFile(e.target.files?.[0] ?? null)}
            />
            {thumbnailFile ? (
              <span>
                <strong>{thumbnailFile.name}</strong>{' '}
                <span className="muted">
                  ({(thumbnailFile.size / 1024).toFixed(1)} KB)
                </span>
              </span>
            ) : (
              <span className="muted">Click to choose a cover image</span>
            )}
          </label>
        </div>

        <div className="field">
          <label className="label" htmlFor="game-file">
            Game File (.html or .zip with index.html)
          </label>
          <label className="dropzone" style={{ display: 'block' }}>
            <input
              id="game-file"
              type="file"
              accept=".html,.htm,.zip"
              style={{ display: 'none' }}
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            />
            {selectedFile ? (
              <span>
                <strong>{selectedFile.name}</strong>{' '}
                <span className="muted">
                  ({(selectedFile.size / 1024).toFixed(1)} KB)
                </span>
              </span>
            ) : (
              <span className="muted">Click to choose an .html or .zip file</span>
            )}
          </label>
        </div>

        <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />

        <button
          type="submit"
          className="btn btn-red"
          style={{ width: '100%' }}
          disabled={submitting}
        >
          {submitting ? 'Publishing...' : 'Publish Game'}
        </button>

        <div
          className="muted"
          style={{
            marginTop: 18,
            paddingTop: 14,
            borderTop: '1px solid var(--hairline-soft)',
            fontSize: 12,
          }}
        >
          <strong>Optional Cloud Saves:</strong> Include{' '}
          <code style={{ fontFamily: 'var(--font-mono)' }}>&lt;script src="/sdk.js"&gt;&lt;/script&gt;</code>{' '}
          and call <code style={{ fontFamily: 'var(--font-mono)' }}>GamesOnWeb.save(state)</code> /{' '}
          <code style={{ fontFamily: 'var(--font-mono)' }}>await GamesOnWeb.load()</code>.
        </div>
      </form>
    </div>
  );
}

function ProfilePage({
  user,
  authLoaded,
  onAccountDeleted,
}: {
  user: User | null;
  authLoaded: boolean;
  onAccountDeleted: () => void;
}) {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null);
  const [editingGame, setEditingGame] = useState<Game | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editCategory, setEditCategory] = useState('Arcade');
  const [editThumbnail, setEditThumbnail] = useState<File | null>(null);
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [updatingGame, setUpdatingGame] = useState<Game | null>(null);
  const [updateFile, setUpdateFile] = useState<File | null>(null);
  const [updateNotes, setUpdateNotes] = useState('');
  const [updateError, setUpdateError] = useState('');
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetch('/api/my/games')
      .then((r) => r.json() as Promise<{ games?: Game[] }>)
      .then((data) => setGames(data.games ?? []))
      .finally(() => setLoading(false));
  }, [user]);

  async function handleDelete(game: Game) {
    if (!window.confirm(`Delete "${game.title}"? This cannot be undone.`)) {
      return;
    }
    setDeletingSlug(game.slug);
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(game.slug)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setGames((prev) => prev.filter((g) => g.slug !== game.slug));
      }
    } finally {
      setDeletingSlug(null);
    }
  }

  async function handleUpdateVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!updatingGame || !updateFile) {
      setUpdateError('Please select a new .html or .zip file.');
      return;
    }
    setUpdateError('');
    setUpdating(true);
    try {
      const extracted = await extractUploadFiles(updateFile);
      const formData = new FormData();
      formData.append('notes', updateNotes.trim() || `Update to v${updatingGame.version + 1}`);
      for (const item of extracted) {
        formData.append('files', item.blob, item.path);
        formData.append('paths', item.path);
      }

      const res = await fetch(`/api/games/${encodeURIComponent(updatingGame.slug)}/versions`, {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as { game?: Game; error?: string };
      if (!res.ok || !data.game) {
        throw new Error(data.error || 'Failed to publish update.');
      }

      setGames((prev) => prev.map((g) => (g.slug === data.game!.slug ? data.game! : g)));
      setUpdatingGame(null);
      setUpdateFile(null);
      setUpdateNotes('');
    } catch (err) {
      setUpdateError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setUpdating(false);
    }
  }

  async function handleDeleteAccount() {
    if (
      !window.confirm(
        'Delete your account and all your published games? This cannot be undone.'
      )
    ) {
      return;
    }
    setDeletingAccount(true);
    try {
      const res = await fetch('/api/auth/me', { method: 'DELETE' });
      if (res.ok) {
        onAccountDeleted();
      }
    } finally {
      setDeletingAccount(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingGame) return;
    if (!editTitle.trim()) {
      setEditError('Game title is required.');
      return;
    }
    setEditError('');
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(editingGame.slug)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle.trim(),
          description: editDescription.trim(),
          category: editCategory,
        }),
      });
      const data = (await res.json()) as { game?: Game; error?: string };
      if (!res.ok || !data.game) {
        throw new Error(data.error || 'Failed to update game.');
      }
      let latestGame = data.game;

      if (editThumbnail) {
        const thumbForm = new FormData();
        thumbForm.append('thumbnail', editThumbnail);
        const thumbRes = await fetch(
          `/api/games/${encodeURIComponent(editingGame.slug)}/thumbnail`,
          { method: 'POST', body: thumbForm }
        );
        const thumbData = (await thumbRes.json()) as { game?: Game; error?: string };
        if (!thumbRes.ok || !thumbData.game) {
          throw new Error(thumbData.error || 'Failed to upload thumbnail.');
        }
        latestGame = thumbData.game;
      }

      setGames((prev) => prev.map((g) => (g.slug === latestGame.slug ? latestGame : g)));
      setEditingGame(null);
      setEditThumbnail(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSavingEdit(false);
    }
  }

  if (!authLoaded) {
    return <p className="muted">Loading...</p>;
  }

  if (!user) {
    return (
      <div className="form-card" style={{ textAlign: 'center' }}>
        <h1 className="page-title" style={{ marginBottom: 8 }}>
          Your Profile
        </h1>
        <p className="muted" style={{ marginBottom: 20 }}>
          Log in to view and manage your published games.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button className="btn btn-outline" onClick={() => navigate('/login')}>
            Log in
          </button>
          <button className="btn btn-red" onClick={() => navigate('/signup')}>
            Sign up
          </button>
        </div>
      </div>
    );
  }

  const totalLikes = games.reduce((sum, g) => sum + g.likes_count, 0);
  const totalComments = games.reduce((sum, g) => sum + g.comments_count, 0);

  return (
    <div>
      <div className="profile-banner">
        <div className="profile-identity">
          <div className="profile-avatar">
            {user.username.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <h1 className="page-title" style={{ fontSize: 22 }}>@{user.username}</h1>
            <div className="muted">{user.email}</div>
          </div>
        </div>

        <div className="profile-stats">
          <div className="profile-stat">
            <div className="profile-stat-val">{loading ? '—' : games.length}</div>
            <div className="profile-stat-label">Games</div>
          </div>
          <div className="profile-stat">
            <div className="profile-stat-val">{loading ? '—' : totalLikes}</div>
            <div className="profile-stat-label">Likes</div>
          </div>
          <div className="profile-stat">
            <div className="profile-stat-val">{loading ? '—' : totalComments}</div>
            <div className="profile-stat-label">Comments</div>
          </div>
        </div>
      </div>

      <div className="page-header" style={{ marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: '-0.02em' }}>
          Your Published Games
        </h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-outline"
            style={{ color: 'var(--error)', borderColor: 'var(--error-border)' }}
            disabled={deletingAccount}
            onClick={handleDeleteAccount}
          >
            <Trash2 size={14} /> {deletingAccount ? 'Deleting...' : 'Delete Profile'}
          </button>
          <button className="btn btn-red" onClick={() => navigate('/publish')}>
            <Plus size={15} /> Publish New
          </button>
        </div>
      </div>

      {editingGame && (
        <div className="form-card" style={{ maxWidth: '100%', marginBottom: 24 }}>
          <div className="page-header" style={{ marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Edit {editingGame.title}</h2>
            <button
              className="btn btn-outline"
              onClick={() => {
                setEditingGame(null);
                setEditError('');
              }}
            >
              Cancel
            </button>
          </div>

          {editError && <div className="error-box">{editError}</div>}

          <form onSubmit={handleSaveEdit}>
            <div className="field">
              <label className="label" htmlFor="edit-title">
                Game Title
              </label>
              <input
                id="edit-title"
                className="input"
                type="text"
                maxLength={80}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="edit-category">
                Category
              </label>
              <select
                id="edit-category"
                className="input"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            <div className="field">
              <label className="label" htmlFor="edit-description">
                Description
              </label>
              <textarea
                id="edit-description"
                className="input"
                rows={2}
                placeholder="Short description or controls..."
                maxLength={300}
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="label" htmlFor="edit-thumb">
                New Thumbnail <span className="muted">(optional)</span>
              </label>
              <label className="dropzone" style={{ display: 'block', padding: '14px 16px' }}>
                <input
                  id="edit-thumb"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: 'none' }}
                  onChange={(e) => setEditThumbnail(e.target.files?.[0] ?? null)}
                />
                {editThumbnail ? (
                  <span>
                    <strong>{editThumbnail.name}</strong>{' '}
                    <span className="muted">
                      ({(editThumbnail.size / 1024).toFixed(1)} KB)
                    </span>
                  </span>
                ) : (
                  <span className="muted">Click to replace cover image</span>
                )}
              </label>
            </div>

            <button type="submit" className="btn btn-red" disabled={savingEdit}>
              {savingEdit ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      )}

      {updatingGame && (
        <div className="form-card" style={{ maxWidth: '100%', marginBottom: 24 }}>
          <div className="page-header" style={{ marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>
              Push Update for {updatingGame.title} (v{updatingGame.version} → v{updatingGame.version + 1})
            </h2>
            <button
              className="btn btn-outline"
              onClick={() => {
                setUpdatingGame(null);
                setUpdateError('');
              }}
            >
              Cancel
            </button>
          </div>

          {updateError && <div className="error-box">{updateError}</div>}

          <form onSubmit={handleUpdateVersion}>
            <div className="field">
              <label className="label" htmlFor="update-notes">
                What changed?
              </label>
              <input
                id="update-notes"
                className="input"
                type="text"
                placeholder="e.g. Fixed collision bug, added level 2"
                maxLength={200}
                value={updateNotes}
                onChange={(e) => setUpdateNotes(e.target.value)}
              />
            </div>

            <div className="field">
              <label className="dropzone" style={{ display: 'block' }}>
                <input
                  type="file"
                  accept=".html,.htm,.zip"
                  style={{ display: 'none' }}
                  onChange={(e) => setUpdateFile(e.target.files?.[0] ?? null)}
                />
                {updateFile ? (
                  <span>
                    <strong>{updateFile.name}</strong>{' '}
                    <span className="muted">({(updateFile.size / 1024).toFixed(1)} KB)</span>
                  </span>
                ) : (
                  <span className="muted">Click to choose new .html or .zip file</span>
                )}
              </label>
            </div>

            <button type="submit" className="btn btn-red" disabled={updating}>
              {updating ? 'Uploading...' : `Publish v${updatingGame.version + 1}`}
            </button>
          </form>
        </div>
      )}

      {!loading && games.length === 0 ? (
        <div className="empty-box">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>
            You haven't published any games yet.
          </p>
          <button className="btn btn-red" onClick={() => navigate('/publish')}>
            + Publish Your First Game
          </button>
        </div>
      ) : (
        <div className="profile-list">
          {games.map((g) => (
            <div key={g.id} className="profile-row">
              <div className="profile-row-thumb">
                {g.thumbnail_key ? (
                  <img
                    className="card-thumb"
                    src={`/api/thumbnails/${encodeURIComponent(g.slug)}?k=${encodeURIComponent(g.thumbnail_key)}`}
                    alt={g.title}
                    loading="lazy"
                  />
                ) : (
                  <div className="card-thumb-wrap card-thumb-empty" style={{ borderBottom: 0, height: '100%' }}>
                    <Gamepad2 size={20} />
                  </div>
                )}
              </div>

              <div className="profile-row-info">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span className="card-title" style={{ margin: 0 }}>{g.title}</span>
                  <span className="badge">v{g.version}</span>
                </div>
                {g.description && (
                  <div className="profile-row-desc">{g.description}</div>
                )}
                <div className="card-stats" style={{ marginTop: 6 }}>
                  <span className="stat-item">
                    <ThumbsUp size={13} /> {g.likes_count}
                  </span>
                  <span className="stat-item">
                    <ThumbsDown size={13} /> {g.dislikes_count}
                  </span>
                  <span className="stat-item">
                    <MessageSquare size={13} /> {g.comments_count}
                  </span>
                  <span className="muted" style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>
                    /{g.slug}
                  </span>
                </div>
              </div>

              <div className="profile-row-actions">
                <a
                  href={`/play/${g.slug}`}
                  className="btn btn-red"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/play/${g.slug}`);
                  }}
                >
                  <Play size={14} /> Play
                </a>
                <a
                  href={`/api/games/${encodeURIComponent(g.slug)}/download`}
                  className="btn btn-outline btn-icon"
                  title="Download game files"
                  aria-label="Download game files"
                >
                  <Download size={15} />
                </a>
                <button
                  className="btn btn-outline btn-icon"
                  title="Edit details & thumbnail"
                  aria-label="Edit details & thumbnail"
                  onClick={() => {
                    setUpdatingGame(null);
                    setEditingGame(g);
                    setEditTitle(g.title);
                    setEditDescription(g.description ?? '');
                    setEditCategory(g.category || 'Arcade');
                    setEditThumbnail(null);
                    setEditError('');
                  }}
                >
                  <Pencil size={15} />
                </button>
                <button
                  className="btn btn-outline btn-icon"
                  title="Push new version"
                  aria-label="Push new version"
                  onClick={() => {
                    setEditingGame(null);
                    setUpdatingGame(g);
                    setUpdateFile(null);
                    setUpdateNotes('');
                    setUpdateError('');
                  }}
                >
                  <Upload size={15} />
                </button>
                <button
                  className="btn btn-outline btn-icon"
                  title="Delete game"
                  aria-label="Delete game"
                  disabled={deletingSlug === g.slug}
                  onClick={() => handleDelete(g)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PlayPage({ slug, user }: { slug: string; user: User | null }) {
  const [game, setGame] = useState<Game | null>(null);
  const [userVote, setUserVote] = useState(0);
  const [comments, setComments] = useState<Comment[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [commentError, setCommentError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    fetch(`/api/games/${encodeURIComponent(slug)}`)
      .then((r) => {
        if (!r.ok) {
          setNotFound(true);
          return null;
        }
        return r.json() as Promise<{
          game: Game;
          userVote: number;
          comments: Comment[];
          versions: Version[];
        }>;
      })
      .then((data) => {
        if (data?.game) {
          setGame(data.game);
          setUserVote(data.userVote ?? 0);
          setComments(data.comments ?? []);
          setVersions(data.versions ?? []);
          fetch(`/api/games/${encodeURIComponent(slug)}/play`, { method: 'POST' })
            .then((r) => (r.ok ? (r.json() as Promise<{ plays?: number }>) : null))
            .then((p) => {
              if (typeof p?.plays === 'number') {
                setGame((prev) => (prev ? { ...prev, plays: p.plays! } : prev));
              }
            })
            .catch(() => {});
        }
      });
  }, [slug]);

  function handleFullscreen() {
    frameRef.current?.requestFullscreen?.();
  }

  async function handleVote(vote: 1 | -1) {
    if (!user) {
      navigate('/login');
      return;
    }
    if (!game) return;

    const res = await fetch(`/api/games/${encodeURIComponent(game.slug)}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vote }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        likes_count: number;
        dislikes_count: number;
        userVote: number;
      };
      setGame((prev) =>
        prev
          ? {
              ...prev,
              likes_count: data.likes_count,
              dislikes_count: data.dislikes_count,
            }
          : prev
      );
      setUserVote(data.userVote);
    }
  }

  async function handlePostComment(e: React.FormEvent) {
    e.preventDefault();
    if (!game || !commentBody.trim()) return;
    setCommentError('');
    setPostingComment(true);

    try {
      const res = await fetch(`/api/games/${encodeURIComponent(game.slug)}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: commentBody.trim() }),
      });
      const data = (await res.json()) as { comment?: Comment; error?: string };
      if (!res.ok || !data.comment) {
        throw new Error(data.error || 'Could not post comment.');
      }
      setComments((prev) => [data.comment!, ...prev]);
      setCommentBody('');
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'Failed to post comment.');
    } finally {
      setPostingComment(false);
    }
  }

  async function handleDeleteComment(id: number) {
    const res = await fetch(`/api/comments/${id}`, { method: 'DELETE' });
    if (res.ok) {
      setComments((prev) => prev.filter((c) => c.id !== id));
    }
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) {
        return;
      }
      const msg = event.data as { type?: string; requestId?: string; data?: unknown } | null;
      if (!msg || typeof msg !== 'object' || !msg.type) return;

      const reply = (payload: Record<string, unknown>) => {
        frameRef.current?.contentWindow?.postMessage(
          { ...payload, requestId: msg.requestId },
          '*'
        );
      };

      const localKey = `gow_save:${slug}`;

      if (msg.type === 'GOW_LOAD') {
        if (!user) {
          let localData: unknown = null;
          try {
            const raw = localStorage.getItem(localKey);
            localData = raw ? JSON.parse(raw) : null;
          } catch {
            localData = null;
          }
          reply({ type: 'GOW_LOADED', ok: true, data: localData });
          return;
        }
        fetch(`/api/games/${encodeURIComponent(slug)}/save`)
          .then((r) => (r.ok ? (r.json() as Promise<{ data?: unknown }>) : { data: null }))
          .then((res) => reply({ type: 'GOW_LOADED', ok: true, data: res.data ?? null }))
          .catch(() => reply({ type: 'GOW_LOADED', ok: false, data: null }));
      } else if (msg.type === 'GOW_SAVE') {
        const serialized = JSON.stringify(msg.data ?? null);
        if (serialized.length > 65536) {
          reply({ type: 'GOW_SAVED', ok: false });
          return;
        }
        if (!user) {
          try {
            localStorage.setItem(localKey, serialized);
            reply({ type: 'GOW_SAVED', ok: true });
          } catch {
            reply({ type: 'GOW_SAVED', ok: false });
          }
          return;
        }
        fetch(`/api/games/${encodeURIComponent(slug)}/save`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: msg.data ?? null }),
        })
          .then((r) => reply({ type: 'GOW_SAVED', ok: r.ok }))
          .catch(() => reply({ type: 'GOW_SAVED', ok: false }));
      } else if (msg.type === 'GOW_CLEAR') {
        if (!user) {
          localStorage.removeItem(localKey);
          reply({ type: 'GOW_CLEARED', ok: true });
          return;
        }
        fetch(`/api/games/${encodeURIComponent(slug)}/save`, { method: 'DELETE' })
          .then((r) => reply({ type: 'GOW_CLEARED', ok: r.ok }))
          .catch(() => reply({ type: 'GOW_CLEARED', ok: false }));
      }
    }

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [slug, user]);

  async function handleResetSave() {
    if (!window.confirm('Reset your saved progress for this game?')) return;
    localStorage.removeItem(`gow_save:${slug}`);
    if (user) {
      await fetch(`/api/games/${encodeURIComponent(slug)}/save`, { method: 'DELETE' });
    }
    if (frameRef.current && game) {
      frameRef.current.src = `/sandbox/${game.slug}/${game.entry_file}?v=${game.version}&t=${Date.now()}`;
    }
  }

  if (notFound) {
    return (
      <div className="empty-box">
        <p style={{ margin: '0 0 12px', fontWeight: 600 }}>Game not found.</p>
        <button className="btn btn-outline" onClick={() => navigate('/')}>
          ← Back to All Games
        </button>
      </div>
    );
  }

  if (!game) {
    return <p className="muted">Loading game...</p>;
  }

  return (
    <div>
      <div className="play-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-outline" onClick={() => navigate('/')}>
            ← Back
          </button>
          <span style={{ fontWeight: 700, fontSize: 18 }}>{game.title}</span>
          <span className="badge">v{game.version}</span>
          <span className="badge">{game.category}</span>
          <span className="muted">by {game.creator} · {game.plays} play{game.plays === 1 ? '' : 's'}</span>
        </div>

        <button className="btn btn-red" onClick={handleFullscreen}>
          Fullscreen
        </button>
      </div>

      {game.description && (
        <p style={{ margin: '0 0 14px', fontSize: 14, color: 'var(--body)' }}>
          {game.description}
        </p>
      )}

      <div className="play-frame-wrap">
        <iframe
          ref={frameRef}
          className="play-frame"
          title={game.title}
          src={`/sandbox/${game.slug}/${game.entry_file}?v=${game.version}`}
          sandbox="allow-scripts allow-pointer-lock allow-modals"
        />
      </div>

      <div className="vote-bar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className={`btn ${userVote === 1 ? 'btn-red' : 'btn-outline'}`}
            onClick={() => handleVote(1)}
          >
            <ThumbsUp size={15} /> Like ({game.likes_count})
          </button>
          <button
            className={`btn ${userVote === -1 ? 'btn-red' : 'btn-outline'}`}
            onClick={() => handleVote(-1)}
          >
            <ThumbsDown size={15} /> Dislike ({game.dislikes_count})
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="muted" style={{ fontSize: 12 }}>
            {user ? 'Cloud saves enabled' : 'Local saves (log in to sync)'}
          </span>
          <button className="btn btn-outline" onClick={handleResetSave}>
            Reset Progress
          </button>
        </div>
      </div>

      <div className="play-sections">
        <section className="panel">
          <h2 className="panel-title">Comments ({comments.length})</h2>

          {user ? (
            <form onSubmit={handlePostComment} style={{ marginBottom: 18 }}>
              {commentError && <div className="error-box">{commentError}</div>}
              <textarea
                className="input"
                rows={2}
                maxLength={500}
                placeholder="Write a comment..."
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                required
              />
              <div style={{ marginTop: 8, textAlign: 'right' }}>
                <button
                  type="submit"
                  className="btn btn-red"
                  disabled={postingComment}
                >
                  {postingComment ? 'Posting...' : 'Post Comment'}
                </button>
              </div>
            </form>
          ) : (
            <p className="muted" style={{ marginTop: 0 }}>
              <a
                href="/login"
                style={{ color: 'var(--red)', fontWeight: 600 }}
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/login');
                }}
              >
                Log in
              </a>{' '}
              to like or leave a comment.
            </p>
          )}

          {comments.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No comments yet.
            </p>
          ) : (
            <div className="stack">
              {comments.map((c) => (
                <div key={c.id} className="comment-item">
                  <div className="comment-head">
                    <strong>@{c.username}</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {c.created_at}
                      </span>
                      {user?.id === c.user_id && (
                        <button
                          className="link-btn"
                          onClick={() => handleDeleteComment(c.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 14 }}>{c.body}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <h2 className="panel-title">Version History</h2>
          {versions.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              v{game.version}
            </p>
          ) : (
            <div className="stack">
              {versions.map((v) => (
                <div key={v.id} className="version-item">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="badge">v{v.version}</span>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {v.created_at}
                    </span>
                  </div>
                  <div style={{ fontSize: 14, marginTop: 4 }}>{v.notes}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

type AdminOverview = {
  stats: {
    total_users: number;
    total_games: number;
    active_sessions: number;
    total_votes: number;
    total_comments: number;
    total_versions: number;
  };
  users: {
    id: number;
    username: string;
    email: string;
    created_at: string;
    games_count: number;
    comments_count: number;
  }[];
  games: Game[];
  comments: (Comment & { game_slug: string; game_title: string })[];
  versions: (Version & { game_slug: string; game_title: string })[];
  rateLimits: { key: string; count: number; reset_at: number }[];
};

function AdminPage() {
  const [checked, setChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [tab, setTab] = useState<'games' | 'users' | 'comments' | 'versions' | 'ratelimits'>('games');

  async function loadOverview() {
    setLoadingOverview(true);
    try {
      const res = await fetch('/api/admin/overview');
      if (res.ok) {
        setOverview((await res.json()) as AdminOverview);
      }
    } finally {
      setLoadingOverview(false);
    }
  }

  useEffect(() => {
    fetch('/api/admin/me')
      .then((r) => r.json() as Promise<{ isAdmin: boolean; email: string | null }>)
      .then((data) => {
        setIsAdmin(data.isAdmin);
        setAdminEmail(data.email);
        if (data.isAdmin) loadOverview();
      })
      .finally(() => setChecked(true));
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginError('');
    setLoggingIn(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { isAdmin?: boolean; email?: string; error?: string };
      if (!res.ok || !data.isAdmin) {
        throw new Error(data.error || 'Invalid credentials.');
      }
      setIsAdmin(true);
      setAdminEmail(data.email ?? email);
      setPassword('');
      loadOverview();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/admin/logout', { method: 'POST' });
    setIsAdmin(false);
    setOverview(null);
  }

  async function deleteGame(slug: string, title: string) {
    if (!window.confirm(`Delete game "${title}"?`)) return;
    const res = await fetch(`/api/admin/games/${encodeURIComponent(slug)}`, { method: 'DELETE' });
    if (res.ok) loadOverview();
  }

  async function deleteComment(id: number) {
    if (!window.confirm('Delete this comment?')) return;
    const res = await fetch(`/api/admin/comments/${id}`, { method: 'DELETE' });
    if (res.ok) loadOverview();
  }

  async function deleteUser(id: number, username: string) {
    if (!window.confirm(`Delete user @${username} and all their games?`)) return;
    const res = await fetch(`/api/admin/users/${id}`, { method: 'DELETE' });
    if (res.ok) loadOverview();
  }

  if (!checked) {
    return <p className="muted">Loading...</p>;
  }

  if (!isAdmin) {
    return (
      <div className="form-card">
        <div className="page-header" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={20} />
            <h1 className="page-title" style={{ fontSize: 22 }}>Admin Login</h1>
          </div>
        </div>

        {loginError && <div className="error-box">{loginError}</div>}

        <form onSubmit={handleLogin}>
          <div className="field">
            <label className="label" htmlFor="admin-email">Admin Email</label>
            <input
              id="admin-email"
              className="input"
              type="email"
              placeholder="admin@gamesonweb.local"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label className="label" htmlFor="admin-password">Admin Password</label>
            <input
              id="admin-password"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="btn btn-red" style={{ width: '100%' }} disabled={loggingIn}>
            {loggingIn ? 'Signing in...' : 'Sign In to Admin'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={20} />
            <h1 className="page-title" style={{ fontSize: 24 }}>Admin Monitor</h1>
          </div>
          {adminEmail && <div className="muted">{adminEmail}</div>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn btn-outline btn-icon"
            onClick={loadOverview}
            title="Refresh"
            aria-label="Refresh"
            disabled={loadingOverview}
          >
            <RefreshCw size={15} />
          </button>
          <button className="btn btn-outline" onClick={handleLogout}>
            Log out
          </button>
        </div>
      </div>

      {overview && (
        <>
          <div className="admin-stats-grid">
            <div className="admin-stat-card">
              <div className="admin-stat-val">{overview.stats.total_users}</div>
              <div className="admin-stat-label">Users</div>
            </div>
            <div className="admin-stat-card">
              <div className="admin-stat-val">{overview.stats.total_games}</div>
              <div className="admin-stat-label">Games</div>
            </div>
            <div className="admin-stat-card">
              <div className="admin-stat-val">{overview.stats.active_sessions}</div>
              <div className="admin-stat-label">Active Sessions</div>
            </div>
            <div className="admin-stat-card">
              <div className="admin-stat-val">{overview.stats.total_votes}</div>
              <div className="admin-stat-label">Votes</div>
            </div>
            <div className="admin-stat-card">
              <div className="admin-stat-val">{overview.stats.total_comments}</div>
              <div className="admin-stat-label">Comments</div>
            </div>
            <div className="admin-stat-card">
              <div className="admin-stat-val">{overview.stats.total_versions}</div>
              <div className="admin-stat-label">Versions</div>
            </div>
          </div>

          <div className="admin-tabs">
            {(
              [
                ['games', `Games (${overview.games.length})`],
                ['users', `Users (${overview.users.length})`],
                ['comments', `Comments (${overview.comments.length})`],
                ['versions', `Versions (${overview.versions.length})`],
                ['ratelimits', `Rate Limits (${overview.rateLimits.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`btn ${tab === key ? 'btn-red' : 'btn-outline'}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'games' && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Game</th>
                    <th>Creator</th>
                    <th>Version</th>
                    <th>Engagement</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.games.map((g) => (
                    <tr key={g.id}>
                      <td>
                        <strong>{g.title}</strong>
                        <div className="muted" style={{ fontSize: 12, fontFamily: 'var(--font-mono)' }}>
                          /{g.slug}
                        </div>
                      </td>
                      <td>@{g.creator}</td>
                      <td><span className="badge">v{g.version}</span></td>
                      <td>
                        <div className="card-stats" style={{ marginTop: 0 }}>
                          <span className="stat-item"><ThumbsUp size={13} /> {g.likes_count}</span>
                          <span className="stat-item"><ThumbsDown size={13} /> {g.dislikes_count}</span>
                          <span className="stat-item"><MessageSquare size={13} /> {g.comments_count}</span>
                        </div>
                      </td>
                      <td className="muted">{g.created_at}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <a
                            href={`/play/${g.slug}`}
                            className="btn btn-outline btn-icon"
                            title="Play"
                            onClick={(e) => {
                              e.preventDefault();
                              navigate(`/play/${g.slug}`);
                            }}
                          >
                            <Play size={14} />
                          </a>
                          <button
                            className="btn btn-outline btn-icon"
                            title="Delete game"
                            onClick={() => deleteGame(g.slug, g.title)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'users' && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Username</th>
                    <th>Email</th>
                    <th>Games</th>
                    <th>Comments</th>
                    <th>Joined</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.id}</td>
                      <td><strong>@{u.username}</strong></td>
                      <td>{u.email}</td>
                      <td>{u.games_count}</td>
                      <td>{u.comments_count}</td>
                      <td className="muted">{u.created_at}</td>
                      <td>
                        <button
                          className="btn btn-outline btn-icon"
                          title="Delete user"
                          onClick={() => deleteUser(u.id, u.username)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'comments' && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Game</th>
                    <th>Comment</th>
                    <th>Time</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.comments.map((c) => (
                    <tr key={c.id}>
                      <td><strong>@{c.username}</strong></td>
                      <td>{c.game_title}</td>
                      <td>{c.body}</td>
                      <td className="muted">{c.created_at}</td>
                      <td>
                        <button
                          className="btn btn-outline btn-icon"
                          title="Delete comment"
                          onClick={() => deleteComment(c.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'versions' && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Game</th>
                    <th>Version</th>
                    <th>Notes</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.versions.map((v) => (
                    <tr key={v.id}>
                      <td><strong>{v.game_title}</strong></td>
                      <td><span className="badge">v{v.version}</span></td>
                      <td>{v.notes}</td>
                      <td className="muted">{v.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'ratelimits' && (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Requests</th>
                    <th>Resets At</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.rateLimits.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="muted">No active rate-limit windows.</td>
                    </tr>
                  ) : (
                    overview.rateLimits.map((rl) => (
                      <tr key={rl.key}>
                        <td style={{ fontFamily: 'var(--font-mono)' }}>{rl.key}</td>
                        <td>{rl.count}</td>
                        <td className="muted">
                          {new Date(rl.reset_at * 1000).toLocaleTimeString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
