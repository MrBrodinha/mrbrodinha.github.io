import { useState } from 'react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from './authContext';
import AccountControls from './AccountControls';
import { randomAvatar, randomAvatarAnimation } from './avatars';
import './Auth.css';

export default function AccountPage() {
  const { user, username, loading, error } = useAuth();
  const [avatar] = useState(randomAvatar);
  const [animation] = useState(randomAvatarAnimation);
  const [speed] = useState(() => 1 + Math.random() * 2);
  if (loading) return <main className="auth-page" role="status">Restoring your account…</main>;
  if (!user) return <main className="auth-page"><section className="auth-card"><h1>Your profile</h1><p className="auth-intro">Only logged-in users can view their profile.</p></section></main>;
  return <main className="auth-page profile-page">
    <section className="auth-card profile-card" aria-label="Your profile">
      <div className="profile-avatar" data-animation={animation} style={{ '--avatar-speed': speed } as CSSProperties}><img src={avatar.src} alt="Profile avatar" width={100} height={100} /></div>
      <h1>{username ?? 'Your account'}</h1>
      <hr className="profile-divider" />
      <div className="profile-actions">
        <Link className="profile-password" to="/forgot-password">Change password</Link>
        <AccountControls showProfile={false} />
      </div>
      {error && <p className="auth-error" role="alert">{error}</p>}
    </section>
  </main>;
}
