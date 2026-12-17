import { useState, type SyntheticEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { adminLogin, ApiError } from '../api.js';
import { EyeIcon, EyeOffIcon, Spinner, WarningIcon } from '../icons.js';

export function loginMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_CREDENTIALS') return 'That password is not correct. Try again.';
    if (error.code === 'TOO_MANY_ATTEMPTS') {
      return 'Too many wrong attempts from this connection. Wait a few minutes, then try again.';
    }
    if (error.code === 'RATE_LIMITED') return 'Too many requests. Wait a moment and try again.';
    if (error.status === 403) return 'The sign-in was refused. Reload the page and try again.';
    return 'Sign-in failed. Please try again.';
  }
  return 'Could not reach the server. Check your connection and try again.';
}

export default function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const login = useMutation({ mutationFn: () => adminLogin(password), onSuccess: onDone });

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!login.isPending) login.mutate();
  };

  return (
    <div className="mx-auto mt-8 w-full max-w-md animate-fade-up rounded-2xl border border-line bg-card p-6 shadow-md sm:mt-16 sm:p-8">
      <h1 className="text-2xl font-extrabold">Seller sign in</h1>
      <p className="mt-1 text-ink-soft">Only the seller needs to sign in. Buyers never do.</p>

      <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
        <div>
          <label htmlFor="password" className="block text-sm font-semibold">
            Password
          </label>
          <div className="mt-1 flex items-center rounded-xl border border-line bg-paper transition focus-within:border-brand focus-within:shadow-sm">
            <input
              id="password"
              type={visible ? 'text' : 'password'}
              autoComplete="current-password"
              autoFocus
              required
              value={password}
              aria-invalid={login.isError}
              aria-describedby={login.isError ? 'login-error' : undefined}
              onChange={(event) => {
                setPassword(event.target.value);
              }}
              className="min-w-0 flex-1 bg-transparent px-3 py-3 text-base outline-none focus-visible:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setVisible((value) => !value);
              }}
              aria-pressed={visible}
              aria-label={visible ? 'Hide password' : 'Show password'}
              className="mr-1 rounded-lg p-2 text-ink-soft transition hover:bg-brand-soft hover:text-brand-dark"
            >
              {visible ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
        </div>

        {login.isError && (
          <p
            id="login-error"
            role="alert"
            className="flex items-start gap-2 rounded-xl bg-danger-soft p-3 text-sm font-medium text-danger"
          >
            <WarningIcon className="mt-0.5 shrink-0" width={18} height={18} />
            {loginMessage(login.error)}
          </p>
        )}

        <button
          type="submit"
          disabled={login.isPending || password === ''}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-brand px-5 py-3 font-semibold text-white transition hover:bg-brand-dark active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {login.isPending && <Spinner />}
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
