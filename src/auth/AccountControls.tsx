import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from './authContext';
import { safeReturnPath } from './authUtils';
import './Auth.css';

export default function AccountControls({ theme = 'dark', showProfile = true }: { theme?: 'dark' | 'light'; showProfile?: boolean }) {
  const { user, loading, signOut } = useAuth();
  const location = useLocation();
  const pathname = location.pathname.replace(/\/+$/, '');
  const authPage = ['/login', '/signup', '/forgot-password', '/auth/callback', '/auth/reset-password'].includes(pathname);
  const next = authPage ? safeReturnPath(new URLSearchParams(location.search).get('next'))
    : safeReturnPath(pathname + (['/energy-drinks', '/redbull'].includes(pathname) ? location.search : ''));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return <div className={`account-controls account-controls-${theme}`} role="group" aria-label="Account">
    {loading ? <span role="status">Restoring account…</span> : user ? <>
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setError(await signOut()); setBusy(false);
      }}>{busy ? 'Signing out…' : 'Log out'}</button>
      {showProfile && <Link to="/account" state={{ returnTo: location.pathname + location.search }} className="account-profile">Profile</Link>}
    </> : <>
      {pathname !== '/login' && <Link to={`/login?next=${encodeURIComponent(next)}`}>Log in</Link>}
      {pathname !== '/signup' && <Link to={`/signup?next=${encodeURIComponent(next)}`}>Sign up</Link>}
    </>}
    {error && <span role="alert">{error}</span>}
  </div>;
}
