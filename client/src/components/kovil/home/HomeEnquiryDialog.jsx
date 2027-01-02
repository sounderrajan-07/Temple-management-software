import React, { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../../api';
import Icon from '../Icon';

export default function HomeEnquiryDialog({ open, templeId, tk, onClose }) {
  const dialogRef = useRef(null);
  const nameRef = useRef(null);
  const lastFocusedRef = useRef(null);
  const titleId = useId();

  const [form, setForm] = useState({
    devotee_name: '',
    devotee_phone: '',
    subject: '',
    message: '',
  });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open) {
      lastFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setError('');
      setSuccess('');
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal();
      }
      requestAnimationFrame(() => {
        nameRef.current?.focus();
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
  }, [open]);

  function handleNativeCancel(e) {
    e.preventDefault();
    if (!submitting) onClose?.();
  }

  function handleBackdropClick(e) {
    if (e.target === dialogRef.current && !submitting) {
      onClose?.();
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const name = form.devotee_name.trim();
    const subject = form.subject.trim();
    const message = form.message.trim();
    if (!name || !subject || !message) {
      setError(tk('home.enquiry.err_required'));
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/communications/messages', {
        temple_id: templeId || 1,
        devotee_name: name,
        devotee_phone: form.devotee_phone.trim() || undefined,
        category: 'Seva Enquiry',
        subject,
        message,
      });
      setForm({ devotee_name: '', devotee_phone: '', subject: '', message: '' });
      setSuccess(tk('home.enquiry.success'));
    } catch (err) {
      setError(err?.message || tk('home.enquiry.err_submit'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby={titleId}
      onCancel={handleNativeCancel}
      onClick={handleBackdropClick}
    >
      <div className="modal-body">
        <div className="home-enquiry-header">
          <div>
            <h2 id={titleId} className="font-display" style={{ fontSize: '1.35rem', margin: 0, color: 'var(--ink)' }}>
              {tk('home.enquiry.title')}
            </h2>
            <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: '0.9rem' }}>
              {tk('home.enquiry.subtitle')}
            </p>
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

        <form className="home-enquiry-form" noValidate onSubmit={handleSubmit}>
          <div>
            <label htmlFor="enquiry-name" className="field-label">
              <span>{tk('home.enquiry.name')}</span>
              <span className="field-required" aria-hidden="true">*</span>
            </label>
            <input
              ref={nameRef}
              id="enquiry-name"
              type="text"
              className="field-input"
              value={form.devotee_name}
              onChange={(e) => setForm((f) => ({ ...f, devotee_name: e.target.value }))}
              required
            />
          </div>

          <div>
            <label htmlFor="enquiry-phone" className="field-label">
              <span>{tk('home.enquiry.phone')}</span>
            </label>
            <input
              id="enquiry-phone"
              type="tel"
              className="field-input"
              value={form.devotee_phone}
              onChange={(e) => setForm((f) => ({ ...f, devotee_phone: e.target.value }))}
            />
          </div>

          <div>
            <label htmlFor="enquiry-subject" className="field-label">
              <span>{tk('home.enquiry.subject')}</span>
              <span className="field-required" aria-hidden="true">*</span>
            </label>
            <input
              id="enquiry-subject"
              type="text"
              className="field-input"
              value={form.subject}
              onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
              required
            />
          </div>

          <div>
            <label htmlFor="enquiry-message" className="field-label">
              <span>{tk('home.enquiry.message')}</span>
              <span className="field-required" aria-hidden="true">*</span>
            </label>
            <textarea
              id="enquiry-message"
              className="field-input home-enquiry-textarea"
              value={form.message}
              onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
              required
            />
          </div>

          {error && (
            <div className="inline-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="inline-notice" role="status">
              <Icon name="check" size={18} />
              <span>{success}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              {tk('common.close')}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {submitting ? tk('home.enquiry.sending') : tk('home.enquiry.send')}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
