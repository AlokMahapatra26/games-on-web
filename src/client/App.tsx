import { useEffect, useRef, useState } from 'react';
import { unzipSync } from 'fflate';
import { Gamepad2, MessageSquare, ThumbsDown, ThumbsUp } from 'lucide-react';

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

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => r.json() as Promise<{ user: User | null }>)
      .then((data) => setUser(data.user ?? null))
      .finally(() => setAuthLoaded(true));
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
            {authLoaded && user ? (
              <>
                <a
                  href="/profile"
                  className="btn btn-outline"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/profile');
                  }}
                >
                  @{user.username}
                </a>
                {path !== '/publish' && (
                  <a
                    href="/publish"
                    className="btn btn-red"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate('/publish');
                    }}
                  >
                    + Publish Game
                  </a>
                )}
                <button className="btn btn-outline" onClick={handleLogout}>
                  Log out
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
          <AuthPage mode="login" onAuth={(u) => { setUser(u); navigate('/'); }} />
        ) : path === '/signup' ? (
          <AuthPage mode="signup" onAuth={(u) => { setUser(u); navigate('/'); }} />
        ) : path === '/profile' ? (
          <ProfilePage user={user} authLoaded={authLoaded} />
        ) : path === '/publish' ? (
          <PublishPage user={user} authLoaded={authLoaded} />
        ) : playMatch ? (
          <PlayPage slug={decodeURIComponent(playMatch[1])} user={user} />
        ) : (
          <HomePage user={user} />
        )}
      </main>
    </div>
  );
}

function GameThumbnail({ game }: { game: Game }) {
  if (game.thumbnail_key) {
    return (
      <div className="card-thumb-wrap">
        <img
          className="card-thumb"
          src={`/api/thumbnails/${encodeURIComponent(game.slug)}?k=${encodeURIComponent(game.thumbnail_key)}`}
          alt={game.title}
          loading="lazy"
        />
      </div>
    );
  }
  return (
    <div className="card-thumb-wrap card-thumb-empty">
      <Gamepad2 size={28} />
    </div>
  );
}

function HomePage({ user }: { user: User | null }) {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/games')
      .then((r) => r.json() as Promise<{ games?: Game[] }>)
      .then((data) => setGames(data.games ?? []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">All Games</h1>
        <span className="muted">
          {loading ? 'Loading...' : `${games.length} game${games.length === 1 ? '' : 's'}`}
        </span>
      </div>

      {!loading && games.length === 0 ? (
        <div className="empty-box">
          <p style={{ margin: '0 0 12px', fontWeight: 600 }}>No games published yet.</p>
          <p className="muted" style={{ margin: '0 0 18px' }}>
            Be the first to upload an HTML game.
          </p>
          <button
            className="btn btn-red"
            onClick={() => navigate(user ? '/publish' : '/signup')}
          >
            {user ? '+ Publish Game' : 'Create Account to Publish'}
          </button>
        </div>
      ) : (
        <div className="grid">
          {games.map((g) => (
            <div key={g.id} className="card">
              <GameThumbnail game={g} />
              <div className="card-body">
                <div>
                  <div className="card-top-row">
                    <h2 className="card-title">{g.title}</h2>
                    <span className="badge">v{g.version}</span>
                  </div>
                  <div className="card-meta">by {g.creator}</div>
                  {g.description && <p className="card-desc">{g.description}</p>}
                  <div className="card-stats">
                    <span className="stat-item">
                      <ThumbsUp size={14} /> {g.likes_count}
                    </span>
                    <span className="stat-item">
                      <ThumbsDown size={14} /> {g.dislikes_count}
                    </span>
                    <span className="stat-item">
                      <MessageSquare size={14} /> {g.comments_count}
                    </span>
                  </div>
                </div>
                <a
                  href={`/play/${g.slug}`}
                  className="btn btn-red"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`/play/${g.slug}`);
                  }}
                >
                  Play
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AuthPage({
  mode,
  onAuth,
}: {
  mode: 'login' | 'signup';
  onAuth: (user: User) => void;
}) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const payload =
        mode === 'signup' ? { username, email, password } : { email, password };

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
}: {
  user: User | null;
  authLoaded: boolean;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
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
      if (description.trim()) formData.append('description', description.trim());
      if (notes.trim()) formData.append('notes', notes.trim());
      if (thumbnailFile) formData.append('thumbnail', thumbnailFile);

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

        <button
          type="submit"
          className="btn btn-red"
          style={{ width: '100%' }}
          disabled={submitting}
        >
          {submitting ? 'Publishing...' : 'Publish Game'}
        </button>
      </form>
    </div>
  );
}

function ProfilePage({
  user,
  authLoaded,
}: {
  user: User | null;
  authLoaded: boolean;
}) {
  const [games, setGames] = useState<Game[]>([]);
  const [loading, setLoading] = useState(true);
  const [deletingSlug, setDeletingSlug] = useState<string | null>(null);
  const [editingGame, setEditingGame] = useState<Game | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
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

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">@{user.username}</h1>
          <div className="muted">{user.email}</div>
        </div>
        <span className="muted">
          {loading ? 'Loading...' : `${games.length} published game${games.length === 1 ? '' : 's'}`}
        </span>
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
        <div className="grid">
          {games.map((g) => (
            <div key={g.id} className="card">
              <GameThumbnail game={g} />
              <div className="card-body">
                <div>
                  <div className="card-top-row">
                    <h2 className="card-title">{g.title}</h2>
                    <span className="badge">v{g.version}</span>
                  </div>
                  {g.description && <p className="card-desc">{g.description}</p>}
                  <div className="card-stats">
                    <span className="stat-item">
                      <ThumbsUp size={14} /> {g.likes_count}
                    </span>
                    <span className="stat-item">
                      <ThumbsDown size={14} /> {g.dislikes_count}
                    </span>
                    <span className="stat-item">
                      <MessageSquare size={14} /> {g.comments_count}
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <a
                    href={`/play/${g.slug}`}
                    className="btn btn-red"
                    style={{ flex: 1 }}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(`/play/${g.slug}`);
                    }}
                  >
                    Play
                  </a>
                  <button
                    className="btn btn-outline"
                    onClick={() => {
                      setUpdatingGame(null);
                      setEditingGame(g);
                      setEditTitle(g.title);
                      setEditDescription(g.description ?? '');
                      setEditThumbnail(null);
                      setEditError('');
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="btn btn-outline"
                    onClick={() => {
                      setEditingGame(null);
                      setUpdatingGame(g);
                      setUpdateFile(null);
                      setUpdateNotes('');
                      setUpdateError('');
                    }}
                  >
                    Update
                  </button>
                  <button
                    className="btn btn-outline"
                    disabled={deletingSlug === g.slug}
                    onClick={() => handleDelete(g)}
                  >
                    {deletingSlug === g.slug ? '...' : 'Delete'}
                  </button>
                </div>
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
          <span className="muted">by {game.creator}</span>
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

      <div className="vote-bar">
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
