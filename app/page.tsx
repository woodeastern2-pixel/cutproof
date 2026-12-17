'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Brand } from '@/components/Brand'
import {
  IconAlert,
  IconArrowRight,
  IconChain,
  IconCheck,
  IconCopy,
  IconFilm,
  IconLock,
  IconShield,
  IconSparkles,
  IconWallet,
} from '@/components/Icons'
import { studioApi, isDemoMode } from '@/lib/studio-api'
import { userFacingError } from '@/lib/format'

type AuthMode = 'signin' | 'signup'

export default function LandingPage() {
  const router = useRouter()
  const [checking, setChecking] = useState(true)
  const [mode, setMode] = useState<AuthMode>('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    studioApi
      .getSession()
      .then((session) => {
        if (!alive) return
        if (session) router.replace('/studio')
        else setChecking(false)
      })
      .catch(() => {
        if (alive) setChecking(false)
      })
    return () => {
      alive = false
    }
  }, [router])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      if (mode === 'signup') {
        if (!name.trim()) throw new Error('Tell us what to call your studio.')
        await studioApi.signUp(email, password, name)
      } else {
        await studioApi.signIn(email, password)
      }
      router.replace('/studio')
    } catch (err) {
      setError(userFacingError(err))
    } finally {
      setBusy(false)
    }
  }

  async function openDemo() {
    setError(null)
    setBusy(true)
    try {
      await studioApi.signIn('demo@cutproof.studio', 'demo-studio-2027')
      router.replace('/studio')
    } catch (err) {
      setError(userFacingError(err))
      setBusy(false)
    }
  }

  if (checking) {
    return (
      <main className="landing-loading">
        <Brand />
        <p>Checking your studio…</p>
      </main>
    )
  }

  return (
    <main className="landing">
      <nav className="landing-nav">
        <Brand />
        <div className="landing-nav-right">
          <span className="tag tag-glow">
            <IconSparkles width={14} height={14} /> AWS Amplify Gen 3
          </span>
          <span className="tag">#commercial-potential</span>
        </div>
      </nav>

      <section className="landing-hero">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" /> AI PRODUCTION LEDGER
          </p>
          <h1>
            Every AI cut,
            <br />
            <span className="serif-accent">accounted for.</span>
          </h1>
          <p className="hero-lede">
            CutProof turns scattered prompts, seeds, credit spend, and approvals into one calm
            production board — then publishes a tamper-evident proof page for contests and clients.
          </p>

          <div className="hero-cta">
            <Link href="/demo" className="btn btn-primary btn-hero-demo">
              <IconSparkles width={18} height={18} />
              Launch Interactive Demo (No Sign-in)
              <IconArrowRight width={17} height={17} />
            </Link>
            <p className="micro-copy hero-cta-note">
              A four-cut episode, preloaded. Hash a real frame, trigger the duplicate guard, watch the
              hard-cap preflight, and export the provenance certificate — in about a minute.
            </p>
          </div>

          <div className="hero-points">
            <div className="hero-point">
              <span className="point-icon">
                <IconFilm />
              </span>
              <div>
                <strong>One board for every cut</strong>
                <span>Model, resolution, prompt hash, seed/ref, status, and approval in one ledger.</span>
              </div>
            </div>
            <div className="hero-point">
              <span className="point-icon point-icon-warm">
                <IconShield />
              </span>
              <div>
                <strong>A credit guard that remembers</strong>
                <span>
                  Fingerprints every prompt + seed + model. An accidental repeat click cannot
                  double-charge.
                </span>
              </div>
            </div>
            <div className="hero-point">
              <span className="point-icon point-icon-blue">
                <IconChain />
              </span>
              <div>
                <strong>Proof, not a spreadsheet</strong>
                <span>PostgreSQL RLS splits private work from a public read-only proof page.</span>
              </div>
            </div>
            <div className="hero-point">
              <span className="point-icon point-icon-warm">
                <IconCopy />
              </span>
              <div>
                <strong>Verify the file, not the story</strong>
                <span>
                  Every delivered frame or clip carries its real SHA-256 — anyone can drop the file
                  and check it against the record.
                </span>
              </div>
            </div>
          </div>

          <div className="hero-meta">
            <span>
              <IconLock width={14} height={14} /> Full prompts stay private
            </span>
            <span>
              <IconCheck width={14} height={14} /> SHA-256 chain per cut
            </span>
          </div>
        </div>

        <div className="auth-column">
          <div className="auth-card">
            <div className="auth-card-head">
              <div>
                <p className="kicker">{isDemoMode ? 'LOCAL DEMO WORKSPACE' : 'STUDIO SIGN IN'}</p>
                <h2>{mode === 'signin' ? 'Back to the board' : 'Open your studio'}</h2>
              </div>
              <span className={`mode-pill ${isDemoMode ? 'mode-demo' : 'mode-live'}`}>
                <span className="mode-dot" />
                {isDemoMode ? 'Demo mode' : 'Amplify live'}
              </span>
            </div>

            {isDemoMode && (
              <div className="demo-banner">
                <IconAlert width={16} height={16} />
                <p>
                  No Amplify backend is configured in this build, so data is stored in this browser.
                  The deployed build uses Better Auth + Postgres RLS.
                </p>
              </div>
            )}

            <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={mode === 'signin' ? 'active' : ''}
                onClick={() => {
                  setMode('signin')
                  setError(null)
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={mode === 'signup' ? 'active' : ''}
                onClick={() => {
                  setMode('signup')
                  setError(null)
                }}
              >
                Create account
              </button>
            </div>

            <form className="auth-form" onSubmit={handleSubmit}>
              {mode === 'signup' && (
                <label className="field">
                  <span>Studio or your name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Eastern Wood Studio"
                    autoComplete="name"
                    required
                  />
                </label>
              )}
              <label className="field">
                <span>Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@studio.com"
                  autoComplete="email"
                  required
                />
              </label>
              <label className="field">
                <span>Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="At least 8 characters"
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  minLength={8}
                  required
                />
              </label>

              {error && (
                <div className="form-error" role="alert">
                  <IconAlert width={15} height={15} />
                  {error}
                </div>
              )}

              <button type="submit" className="btn btn-primary btn-wide" disabled={busy}>
                {busy ? 'One moment…' : mode === 'signin' ? 'Enter the studio' : 'Create my studio'}
                {!busy && <IconArrowRight width={17} height={17} />}
              </button>
            </form>

            {isDemoMode && (
              <div className="demo-actions">
                <div className="divider">
                  <span>or explore instantly</span>
                </div>
                <button type="button" className="btn btn-ghost btn-wide" onClick={openDemo} disabled={busy}>
                  <IconSparkles width={16} height={16} />
                  Open the sample studio
                </button>
                <p className="micro-copy">
                  Preloaded with the <em>EP08 · Rooftop Reunion</em> board, a near-limit budget, and a
                  duplicate draft for testing the guard.
                </p>
              </div>
            )}

            {!isDemoMode && (
              <p className="micro-copy auth-footnote">
                New here? Choose <strong>Create account</strong>, then load the sample studio in one click.
              </p>
            )}
          </div>

          <div className="hero-proof-card" aria-hidden="true">
            <div className="hero-proof-top">
              <span className="mini-seal">
                <IconCheck width={12} height={12} />
              </span>
              <span>PROOF CHAIN · VERIFIED</span>
              <span className="mono muted">19 events</span>
            </div>
            <div className="hero-proof-body">
              <div>
                <p className="kicker">EP08 · ROOFTOP REUNION</p>
                <p className="hero-proof-title">Production proof</p>
              </div>
              <div className="hero-budget">
                <span className="mono">96 / 120 cr</span>
                <div className="mini-bar">
                  <i style={{ width: '80%' }} />
                </div>
                <span className="micro-copy">Next cut fits. A repeat does not.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-strip" aria-label="How CutProof works">
        <article className="strip-card">
          <span className="strip-number">01</span>
          <IconWallet width={20} height={20} />
          <h3>Plan the real cost</h3>
          <p>
            Each cut shows its model rate, resolution multiplier, duration, credits, and dollar
            equivalent before a single credit is spent.
          </p>
        </article>
        <article className="strip-card">
          <span className="strip-number">02</span>
          <IconShield width={20} height={20} />
          <h3>Stop duplicate spend</h3>
          <p>
            A SHA-256 generation fingerprint plus a conditional status transition means one cut can
            only enter generation once. The guard rejects repeat clicks.
          </p>
        </article>
        <article className="strip-card">
          <span className="strip-number">03</span>
          <IconCopy width={20} height={20} />
          <h3>Publish the proof</h3>
          <p>
            One link opens a read-only production record. Anonymous queries reach only public rows;
            prompts and budgets never cross the RLS boundary.
          </p>
        </article>
      </section>

      <footer className="landing-footer">
        <span>CutProof · built for AWS Amplify Your Ideas Hackathon</span>
        <span className="footer-mono">Next.js 16 · Amplify Gen 3 · PostgreSQL RLS · SHA-256</span>
      </footer>
    </main>
  )
}
