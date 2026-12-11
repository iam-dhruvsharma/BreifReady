import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Logo from '../components/Logo';
import { Button, Card, Input } from '../components/ui';
import { supabase } from '../projectApi';

export default function ProjectWorkspace() {
  const [session, setSession] = useState(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function signIn(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: fields.get('email').trim(),
        password: fields.get('password'),
      });
      if (signInError) throw signInError;
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError('');
    try {
      const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
      if (signOutError) throw signOutError;
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b-2 border-black bg-yellow">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
          <Logo to="/projects" />
          {session && <Button variant="secondary" loading={busy} onClick={signOut}>Sign out</Button>}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8">
        {error && <p role="alert" className="mb-4 text-sm font-bold text-red-700">{error}</p>}
        {!supabase ? (
          <Card><p>Set the Supabase URL and publishable key in the frontend environment to open the workspace.</p></Card>
        ) : session === undefined ? (
          <p role="status">Checking your session…</p>
        ) : session ? (
          <Outlet key={session.user.id} />
        ) : (
          <Card className="mx-auto max-w-md">
            <h1 className="mb-5 text-3xl">Sign in to BriefReady</h1>
            <form className="space-y-4" onSubmit={signIn}>
              <Input label="Email" name="email" type="email" autoComplete="username" required />
              <Input label="Password" name="password" type="password" autoComplete="current-password" required />
              <Button type="submit" loading={busy}>Sign in</Button>
            </form>
          </Card>
        )}
      </main>
    </div>
  );
}
