import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';

describe('Phase 1 Authentication & Protected Routes', () => {
  it('redirects unauthenticated users from protected /dashboard route to /login', async () => {
    window.history.pushState({}, '', '/dashboard');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Sign in to PaisaFlow/i })).toBeInTheDocument();
  });

  it('renders /signup route directly', async () => {
    window.history.pushState({}, '', '/signup');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Create your PaisaFlow account/i })).toBeInTheDocument();
  });

  it('renders /reset-password route directly', async () => {
    window.history.pushState({}, '', '/reset-password');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Reset password/i })).toBeInTheDocument();
  });
});
