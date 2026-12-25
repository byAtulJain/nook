import React, { useEffect, useState } from 'react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Plus } from 'lucide-react';
import {
  ApiError,
  submitFeedback,
  subscribeWaitlist,
  type FeedbackTopic,
} from '../lib/api';
import { NOOK_LINKS } from '../lib/links';

interface ShortcutEntry {
  id: string;
  keys: readonly string[];
  action: string;
}

const SHORTCUTS: readonly ShortcutEntry[] = [
  { id: 'toggle', keys: ['Ctrl', 'Alt'], action: 'Show or hide notch' },
  { id: 'paste', keys: ['Alt', '1–3'], action: 'Paste recent slots' },
  { id: 'clipboard', keys: ['Ctrl', 'Alt', '1'], action: 'Open Clipboard' },
  { id: 'workspace', keys: ['Ctrl', 'Alt', '2'], action: 'Open Workspace' },
  { id: 'focus', keys: ['Ctrl', 'Alt', '3'], action: 'Open Focus & Media' },
  { id: 'tasks', keys: ['Ctrl', 'Alt', '4'], action: 'Open Tasks' },
  { id: 'dock', keys: ['Ctrl', 'Alt', '←/↑/→'], action: 'Dock left, top, or right' },
  { id: 'cancel', keys: ['Esc'], action: 'Cancel capture' },
];

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const FAQ_ITEMS: readonly FaqItem[] = [
  {
    id: 'smart-app-control',
    question: 'Does it work with Windows 11 Smart App Control?',
    answer:
      'Yes. Nook Notch is packaged as an official Microsoft Store MSIX app signed by Microsoft, so it installs and updates cleanly on Windows 10 and 11.',
  },
  {
    id: 'local-privacy',
    question: 'Does my clipboard history leave my PC?',
    answer:
      'Never. Clipboard items, screenshots, tasks, and preferences stay strictly on your local drive. There are no accounts, cloud sync, or analytics.',
  },
  {
    id: 'browser-tabs',
    question: 'Will the notch block browser tabs at the top of my screen?',
    answer:
      'No. Nook uses a native Win32 region mask so clicks outside the visible pill pass directly to the window underneath.',
  },
  {
    id: 'free-open-source',
    question: 'Is Nook Notch free?',
    answer:
      'Yes. It is free forever and open source under the MIT license on GitHub.',
  },
];

const FEEDBACK_TOPICS: readonly { id: FeedbackTopic; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'bug', label: 'Bug' },
  { id: 'praise', label: 'Praise' },
  { id: 'enterprise', label: 'Team' },
];

export const ShortcutsFaqFooter: React.FC = () => {
  const [openFaqs, setOpenFaqs] = useState<Record<string, boolean>>({});

  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const [waitlistNotice, setWaitlistNotice] = useState<{
    kind: 'error' | 'success';
    text: string;
  } | null>(null);

  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackTopic, setFeedbackTopic] = useState<FeedbackTopic>('general');
  const [feedbackName, setFeedbackName] = useState('');
  const [feedbackEmail, setFeedbackEmail] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackNotice, setFeedbackNotice] = useState<{
    kind: 'error' | 'success';
    text: string;
  } | null>(null);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      ScrollTrigger.refresh();
    });
    const timerId = window.setTimeout(() => {
      ScrollTrigger.refresh();
    }, 300);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [openFaqs, feedbackOpen]);

  const toggleFaq = (id: string) => {
    setOpenFaqs((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleWaitlistSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setWaitlistNotice(null);

    const email = waitlistEmail.trim();
    if (!email) {
      setWaitlistNotice({ kind: 'error', text: 'Enter an email address to join.' });
      return;
    }

    setWaitlistBusy(true);
    try {
      const res = await subscribeWaitlist(email);
      setWaitlistEmail('');
      setWaitlistNotice({ kind: 'success', text: res.message });
    } catch (err) {
      setWaitlistNotice({
        kind: 'error',
        text:
          err instanceof ApiError
            ? err.message
            : 'Could not save your email right now.',
      });
    } finally {
      setWaitlistBusy(false);
    }
  };

  const handleFeedbackSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedbackNotice(null);

    const message = feedbackMessage.trim();
    if (message.length < 6) {
      setFeedbackNotice({
        kind: 'error',
        text: 'Please share at least a few words of feedback.',
      });
      return;
    }

    setFeedbackBusy(true);
    try {
      const res = await submitFeedback({
        topic: feedbackTopic,
        name: feedbackName.trim() || undefined,
        email: feedbackEmail.trim() || undefined,
        message,
      });
      setFeedbackName('');
      setFeedbackEmail('');
      setFeedbackMessage('');
      setFeedbackNotice({ kind: 'success', text: res.message });
      window.setTimeout(() => {
        setFeedbackOpen(false);
        setFeedbackNotice(null);
      }, 1200);
    } catch (err) {
      setFeedbackNotice({
        kind: 'error',
        text:
          err instanceof ApiError
            ? err.message
            : 'Unable to send feedback right now.',
      });
    } finally {
      setFeedbackBusy(false);
    }
  };

  return (
    <>
      <section id="shortcuts" className="shortcuts-section" aria-label="Keyboard shortcuts">
        <div className="shortcuts-container">
          <div className="shortcuts-block reveal-up">
            <h2 className="section-heading">Shortcuts</h2>

            <ul className="shortcuts-grid">
              {SHORTCUTS.map((item) => (
                <li key={item.id} className="shortcut-row">
                  <span className="shortcut-action">{item.action}</span>
                  <span className="shortcut-keys" aria-label={item.keys.join(' plus ')}>
                    {item.keys.map((key) => (
                      <kbd key={key} className="shortcut-kbd">
                        {key}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>

            <p className="shortcuts-note">
              Remap any shortcut anytime in the Dashboard.
            </p>
          </div>

          <div
            id="faq"
            className="faq-block reveal-up"
            aria-label="Frequently asked questions"
          >
            <h2 className="section-heading">Questions</h2>

            <div className="faq-list">
              {FAQ_ITEMS.map((item) => {
                const isOpen = Boolean(openFaqs[item.id]);
                const triggerId = `faq-trigger-${item.id}`;
                const panelId = `faq-panel-${item.id}`;

                return (
                  <div
                    key={item.id}
                    className={`faq-item${isOpen ? ' is-open' : ''}`}
                  >
                    <h3 className="faq-question-heading">
                      <button
                        id={triggerId}
                        type="button"
                        className="faq-trigger"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => toggleFaq(item.id)}
                      >
                        <span className="faq-question-text">{item.question}</span>
                        <span className="faq-icon" aria-hidden="true">
                          <Plus size={18} strokeWidth={1.75} />
                        </span>
                      </button>
                    </h3>

                    <div
                      id={panelId}
                      role="region"
                      aria-labelledby={triggerId}
                      aria-hidden={!isOpen}
                      className="faq-panel"
                    >
                      <div className="faq-panel-inner">
                        <p className="faq-answer">{item.answer}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="updates-bar">
            <form className="waitlist-form" onSubmit={handleWaitlistSubmit}>
              <label htmlFor="waitlist-email" className="sr-only">
                Email address for release notes
              </label>
              <input
                id="waitlist-email"
                type="email"
                className="waitlist-input"
                placeholder="Email for release notes"
                value={waitlistEmail}
                onChange={(e) => setWaitlistEmail(e.target.value)}
                required
              />
              <button type="submit" className="waitlist-btn" disabled={waitlistBusy}>
                {waitlistBusy ? 'Saving...' : 'Notify me'}
              </button>
            </form>

            <button
              type="button"
              className="feedback-toggle-btn"
              aria-expanded={feedbackOpen}
              onClick={() => {
                setFeedbackOpen((prev) => !prev);
                setFeedbackNotice(null);
              }}
            >
              {feedbackOpen ? 'Close' : 'Feedback'}
            </button>

            {waitlistNotice && (
              <p
                className={`waitlist-status is-${waitlistNotice.kind}`}
                aria-live="polite"
              >
                {waitlistNotice.text}
              </p>
            )}
          </div>

          {feedbackOpen && (
            <form className="inline-drawer" onSubmit={handleFeedbackSubmit}>
              <h3 className="drawer-title">Send direct feedback</h3>

              <div className="form-field">
                <span id="fb-topic-label" className="form-label">
                  Topic
                </span>
                <div
                  className="feedback-topics"
                  role="radiogroup"
                  aria-labelledby="fb-topic-label"
                >
                  {FEEDBACK_TOPICS.map((t) => {
                    const isActive = feedbackTopic === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={isActive}
                        className={`feedback-topic-pill${isActive ? ' is-active' : ''}`}
                        onClick={() => setFeedbackTopic(t.id)}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label htmlFor="fb-name" className="form-label">
                    Name (optional)
                  </label>
                  <input
                    id="fb-name"
                    type="text"
                    className="form-input"
                    placeholder="Your name"
                    maxLength={60}
                    value={feedbackName}
                    onChange={(e) => setFeedbackName(e.target.value)}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="fb-email" className="form-label">
                    Email (optional)
                  </label>
                  <input
                    id="fb-email"
                    type="email"
                    className="form-input"
                    placeholder="you@domain.com"
                    value={feedbackEmail}
                    onChange={(e) => setFeedbackEmail(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="fb-message" className="form-label">
                  Message
                </label>
                <textarea
                  id="fb-message"
                  className="form-textarea"
                  placeholder="Share a note, bug report, or idea"
                  maxLength={1200}
                  value={feedbackMessage}
                  onChange={(e) => setFeedbackMessage(e.target.value)}
                  required
                />
              </div>

              <div className="drawer-footer">
                <span
                  className={`form-feedback-msg${
                    feedbackNotice ? ` is-${feedbackNotice.kind}` : ''
                  }`}
                  aria-live="polite"
                >
                  {feedbackNotice?.text ?? 'Read directly by the creator.'}
                </span>
                <button type="submit" className="btn-submit" disabled={feedbackBusy}>
                  {feedbackBusy ? 'Sending...' : 'Send feedback'}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      <footer className="finale-footer">
        <div className="finale-cta reveal-up">
          <img
            src="/media/nook-mascot.png"
            alt="Nook Notch"
            width={36}
            height={36}
            className="finale-mascot"
          />
          <h2 className="finale-headline">Free for Windows 10 &amp; 11.</h2>
          <div className="finale-actions">
            <a
              href={NOOK_LINKS.microsoftStore}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary"
            >
              Get on Microsoft Store
            </a>
            <a
              href={NOOK_LINKS.releases}
              target="_blank"
              rel="noopener noreferrer"
              className="finale-secondary-link"
            >
              GitHub Releases
            </a>
          </div>
        </div>

        <div className="footer-bar">
          <span>Nook Notch</span>
          <nav className="footer-links" aria-label="Footer links">
            <a
              href={NOOK_LINKS.microsoftStore}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
            >
              Store
            </a>
            <a
              href={NOOK_LINKS.github}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
            >
              GitHub
            </a>
            <a
              href={NOOK_LINKS.privacy}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
            >
              Privacy
            </a>
            <a
              href={NOOK_LINKS.security}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
            >
              Security
            </a>
            <a
              href={NOOK_LINKS.author}
              target="_blank"
              rel="noopener noreferrer"
              className="footer-link"
            >
              Atul Jain
            </a>
          </nav>
        </div>
      </footer>
    </>
  );
};
