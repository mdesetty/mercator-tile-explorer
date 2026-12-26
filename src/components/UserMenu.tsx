import { useEffect, useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import { useAuth } from './AuthGate';

export function UserMenu() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const displayName = user.displayName || user.email?.split('@')[0] || 'Account';
  const initials = displayName
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div ref={wrapRef} className="user-menu-wrap">
      <button
        id="user-menu-btn"
        type="button"
        className="user-menu-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={`Account menu for ${displayName}`}
        title={user.email || displayName}
      >
        {user.photoURL && !avatarFailed ? (
          <img
            src={user.photoURL}
            alt=""
            className="user-avatar-img"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
          />
        ) : (
          <span className="user-avatar-fallback" aria-hidden="true">
            {initials}
          </span>
        )}
      </button>

      {open && (
        <div id="user-menu-popover" className="user-menu-popover" role="menu">
          <div className="user-menu-identity">
            <div className="user-menu-name">{displayName}</div>
            {user.email && <div className="user-menu-email">{user.email}</div>}
          </div>
          <button
            id="sign-out-btn"
            type="button"
            className="user-menu-signout"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
          >
            <LogOut size={13} />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}
