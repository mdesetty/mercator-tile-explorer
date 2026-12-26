import { CloudRain, Globe, Loader2, Palette, Plane } from 'lucide-react';
import { getStandaloneSignInUrl } from '../lib/firebase';
import { LandingGlobeBackdrop } from './LandingGlobeBackdrop';

interface LandingPageProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  authError: string | null;
  needsExternalBrowser: boolean;
}

function GoogleGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

const FEATURE_PILLS = [
  { icon: Plane, label: 'Live Flights' },
  { icon: Palette, label: 'Altitude Colors' },
  { icon: CloudRain, label: 'Storms & Radar' },
  { icon: Globe, label: '3D Globe' },
];

export function LandingPage({
  onSignIn,
  isSigningIn,
  authError,
  needsExternalBrowser,
}: LandingPageProps) {
  const standaloneUrl = getStandaloneSignInUrl();

  return (
    <div className="landing-page">
      <LandingGlobeBackdrop />

      <header className="landing-floating-brand">
        <span className="landing-brand-dot" aria-hidden="true" />
        <span>AeroDispatch</span>
      </header>

      <main className="landing-glass-stage">
        <section className="landing-glass-card" aria-label="Sign in to AeroDispatch">
          <div className="landing-eyebrow">
            <span className="landing-eyebrow-dot" aria-hidden="true" />
            <span>Live Flights · Global Weather</span>
          </div>

          <h1 className="landing-title">
            Every flight,
            <br />
            clear at a glance.
          </h1>

          <p className="landing-subtitle">
            Follow planes moving around the world, check live storms and airport weather,
            and glide smoothly from a spinning globe to any city.
          </p>

          <div className="landing-cta-group">
            <button
              id="google-signin-btn"
              type="button"
              className="landing-google-btn"
              onClick={onSignIn}
              disabled={isSigningIn}
            >
              {isSigningIn ? (
                <Loader2 size={18} className="landing-spinner" />
              ) : (
                <GoogleGlyph />
              )}
              <span>{isSigningIn ? 'Signing in…' : 'Continue with Google'}</span>
            </button>

            <span className="landing-cta-hint">
              Any Google account · Free access
            </span>
          </div>

          {authError && (
            <div className="landing-auth-alert" role="alert">
              <span>{authError}</span>
              {needsExternalBrowser && (
                <a
                  href={standaloneUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="landing-external-link"
                >
                  Open in Browser to Sign In
                </a>
              )}
            </div>
          )}

          {!authError && needsExternalBrowser && (
            <a
              href={standaloneUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="landing-external-link"
            >
              Open in Browser to Sign In
            </a>
          )}

          <div className="landing-pills" aria-label="Highlights">
            {FEATURE_PILLS.map(({ icon: Icon, label }) => (
              <span key={label} className="landing-pill">
                <Icon size={12} aria-hidden="true" />
                <span>{label}</span>
              </span>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
