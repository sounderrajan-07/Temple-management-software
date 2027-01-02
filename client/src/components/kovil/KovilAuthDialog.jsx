import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useI18n } from '../../context/I18nContext';
import { createKovilTranslator } from '../../data/kovilTranslations';
import { isValidEmail } from '../../lib/kovilBooking';
import Icon from './Icon';

/**
 * Reusable native <dialog> for devotee Sign In and Create Account.
 * Preserves caller state across auth and passes temple_slug/temple_id on register.
 * Always creates role='devotee' on the server.
 */
export default function KovilAuthDialog({
  open,
  templeId,
  templeSlug,
  templeName,
  initialMode = 'signin',
  contextNote,
  onClose,
  onAuthenticated,
}) {
  const { login } = useAuth();
  const { lang } = useI18n();
  const tk = useMemo(() => createKovilTranslator(lang), [lang]);
  const dialogRef = useRef(null);
  const firstInputRef = useRef(null);
  const lastFocusedRef = useRef(null);
  const titleId = useId();

  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    totp_code: '',
  });
  const [needs2Fa, setNeeds2Fa] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open) {
      lastFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMode(initialMode);
      setNeeds2Fa(false);
      setError('');
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        firstInputRef.current?.focus();
      });
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close();
      lastFocusedRef.current?.focus?.();
      lastFocusedRef.current = null;
    }

    return () => {
      if (dialog.open && typeof dialog.close === 'function') {
        dialog.close();
      }
    };
  }, [open, initialMode]);

  function handleCancel(e) {
    e.preventDefault();
    if (!submitting) onClose?.();
  }

  function handleBackdropClick(e) {
    if (e.target === dialogRef.current && !submitting) {
      onClose?.();
    }
  }

  function switchMode(next) {
    if (submitting) return;
    setMode(next);
    setError('');
    setNeeds2Fa(false);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    const email = form.email.trim();
    const password = form.password;
    const fullName = form.full_name.trim();

    if (mode === 'register' && !fullName) {
      setError(tk('auth.err_name_required'));
      return;
    }
    if (!email || !isValidEmail(email)) {
      setError(tk('auth.err_email_invalid'));
      return;
    }
    if (!password || (mode === 'register' && password.length < 6)) {
      setError(mode === 'register' ? tk('auth.err_password_short') : tk('auth.err_password_required'));
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        const regPayload = {
          full_name: fullName,
          email,
          password,
          preferred_language: lang === 'ta' ? 'ta' : 'en',
        };
        if (form.phone.trim()) regPayload.phone = form.phone.trim();
        if (templeSlug) regPayload.temple_slug = templeSlug;
        else if (templeId) regPayload.temple_id = Number(templeId);

        await api.post('/auth/register', regPayload);
        // Immediately login to obtain both access + refresh tokens and populate AuthContext.
        const authedUser = await login(email, password);
        onAuthenticated?.(authedUser);
        onClose?.();
        return;
      }

      const res = await login(email, password, needs2Fa ? form.totp_code.trim() : undefined);
      if (res?.requires2FA) {
        setNeeds2Fa(true);
        return;
      }
      onAuthenticated?.(res);
      onClose?.();
    } catch (err) {
      setError(err?.message || tk('auth.err_generic'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onClick={handleBackdropClick}
    >
      <div className="modal-body">
        <div className="home-enquiry-header">
          <div>
            <h2 id={titleId} className="font-display" style={{ fontSize: '1.35rem', margin: 0, color: 'var(--ink)' }}>
              {mode === 'register' ? tk('auth.register_title') : tk('auth.signin_title')}
            </h2>
            {(contextNote || templeName) && (
              <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: '0.88rem' }}>
                {contextNote || `${tk('auth.temple_scope_note')} ${templeName}`}
              </p>
            )}
          </div>
          <button
            type="button"
            className="btn btn-ghost home-enquiry-close"
            aria-label={tk('a11y.close_dialog')}
            onClick={() => !submitting && onClose?.()}
          >
            <Icon name="x" size={20} />
          </button>
        </div>

        <div className="auth-mode-tabs" role="tablist" aria-label={tk('auth.tabs_label')}>
          <button
            type="button"
            role="tab"
            className="auth-mode-tab"
            aria-selected={mode === 'signin'}
            onClick={() => switchMode('signin')}
          >
            {tk('common.sign_in')}
          </button>
          <button
            type="button"
            role="tab"
            className="auth-mode-tab"
            aria-selected={mode === 'register'}
            onClick={() => switchMode('register')}
          >
            {tk('auth.create_account')}
          </button>
        </div>

        <form className="home-enquiry-form" noValidate onSubmit={handleSubmit}>
          {mode === 'register' && (
            <div>
              <label htmlFor="kovil-auth-name" className="field-label">
                <span>{tk('auth.full_name')}</span>
                <span className="field-required" aria-hidden="true">*</span>
              </label>
              <input
                ref={mode === 'register' ? firstInputRef : undefined}
                id="kovil-auth-name"
                type="text"
                autoComplete="name"
                className="field-input"
                value={form.full_name}
                onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                required
              />
            </div>
          )}

          <div>
            <label htmlFor="kovil-auth-email" className="field-label">
              <span>{tk('auth.email')}</span>
              <span className="field-required" aria-hidden="true">*</span>
            </label>
            <input
              ref={mode === 'signin' ? firstInputRef : undefined}
              id="kovil-auth-email"
              type="email"
              autoComplete="email"
              spellCheck={false}
              className="field-input"
              value={form.email}
              onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              required
            />
          </div>

          {mode === 'register' && (
            <div>
              <label htmlFor="kovil-auth-phone" className="field-label">
                <span>{tk('auth.phone_optional')}</span>
              </label>
              <input
                id="kovil-auth-phone"
                type="tel"
                autoComplete="tel"
                className="field-input"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              />
            </div>
          )}

          <div>
            <label htmlFor="kovil-auth-password" className="field-label">
              <span>{tk('auth.password')}</span>
              <span className="field-required" aria-hidden="true">*</span>
            </label>
            <input
              id="kovil-auth-password"
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              className="field-input"
              value={form.password}
              onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
              required
            />
          </div>

          {mode === 'signin' && needs2Fa && (
            <div>
              <label htmlFor="kovil-auth-totp" className="field-label">
                <span>{tk('auth.totp')}</span>
              </label>
              <input
                id="kovil-auth-totp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                className="field-input tabular-nums"
                value={form.totp_code}
                onChange={(e) => setForm((f) => ({ ...f, totp_code: e.target.value }))}
                required
              />
            </div>
          )}

          {mode === 'register' && (
            <p className="inline-notice" style={{ margin: 0, fontSize: '0.84rem' }}>
              <Icon name="info" size={16} />
              <span>
                {tk('auth.devotee_role_note')}
                {templeName ? ` (${templeName})` : ''}
              </span>
            </p>
          )}

          {error && (
            <div className="inline-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button type="button" className="btn btn-secondary" disabled={submitting} onClick={onClose}>
              {tk('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? tk('common.loading')
                : mode === 'register'
                ? tk('auth.create_account')
                : tk('common.sign_in')}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
