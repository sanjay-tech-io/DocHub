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
    <div className="mx-auto mt-8 w-full max-w-md animate-fade-up rounded-md border border-line bg-card p-6 sm:mt-16 sm:p-8">
      <h1 className="text-2xl font-semibold">Seller sign in</h1>
      <p className="mt-2 text-ink-soft">Only the seller needs to sign in. Buyers never do.</p>

      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        <div>
          <label htmlFor="password" className="block text-sm font-semibold">
            Password
          </label>
          <div className="mt-2 flex h-12 items-center rounded-sm border border-line bg-card transition-colors focus-within:border-brand">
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
              className="h-full min-w-0 flex-1 bg-transparent px-4 text-base outline-none focus-visible:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setVisible((value) => !value);
              }}
              aria-pressed={visible}
              aria-label={visible ? 'Hide password' : 'Show password'}
              className="mr-2 rounded-sm p-2 text-ink-soft transition-colors hover:text-brand-dark"
            >
              {visible ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
        </div>

        {login.isError && (
          <p id="login-error" role="alert" className="alert alert-danger">
            <WarningIcon className="shrink-0" width={16} height={16} />
            {loginMessage(login.error)}
          </p>
        )}

        <button
          type="submit"
          disabled={login.isPending || password === ''}
          className="btn btn-primary btn-lg w-full"
        >
          {login.isPending && <Spinner />}
          {login.isPending ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}
