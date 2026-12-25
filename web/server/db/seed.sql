-- Nook Notch Web — Curated Roadmap Seed Data (idempotent)

INSERT INTO wishlist_items (slug, title, description, category, status, author_name, created_at)
VALUES
  (
    'active-monitor-follow',
    'Active-monitor Notch follow mode',
    'Automatically glide the top-edge pill to whichever display currently holds your cursor or focused window, with a one-click lock-to-primary option.',
    'notch-ui',
    'in-progress',
    'Atul Jain',
    '2026-03-01T10:00:00Z'
  ),
  (
    'clipboard-winrt-ocr',
    'On-device OCR for copied screenshots',
    'Use native Windows WinRT OCR locally to extract selectable text directly out of image items stored in Mode 1 Clipboard Vault—zero cloud calls.',
    'clipboard',
    'planned',
    'Maya R.',
    '2026-03-04T14:20:00Z'
  ),
  (
    'capture-scroll-annotate',
    'Scrolling capture & matte callout arrows',
    'Stitch long scrollable windows into a single clean capture and drop subtle terracotta highlight frames or arrows before saving to Pictures/Nook Captures.',
    'capture',
    'exploring',
    'Devon K.',
    '2026-03-07T09:15:00Z'
  ),
  (
    'focus-custom-cadence',
    'Custom Pomodoro cadences & gentle chime',
    'Support 50/10 deep-work intervals, optional low-key acoustic bell cues, and automatic media pause/resume transitions when a focus block finishes.',
    'focus-media',
    'planned',
    'Soren V.',
    '2026-03-10T18:45:00Z'
  ),
  (
    'tasks-local-markdown-sync',
    'Local Markdown & Obsidian daily note sync',
    'Mirror Mode 4 quick checklist items bidirectionally with any local .md file on disk—keeping your tasks 100% offline and owned by you.',
    'tasks',
    'exploring',
    'Priya N.',
    '2026-03-12T11:30:00Z'
  ),
  (
    'notch-fullscreen-auto-hide',
    'Smart auto-hide for fullscreen games & decks',
    'Detect exclusive fullscreen games, video players, and presentation windows automatically so the Notch tucks cleanly out of sight until you exit.',
    'notch-ui',
    'planned',
    'Lucas M.',
    '2026-03-15T16:10:00Z'
  )
ON CONFLICT (slug) DO NOTHING;

INSERT INTO wishlist_votes (item_id, voter_hash)
SELECT wi.id, 'seed:' || wi.slug || ':' || LPAD(gs::text, 3, '0')
FROM wishlist_items wi
JOIN (
  VALUES
    ('active-monitor-follow', 47),
    ('clipboard-winrt-ocr', 39),
    ('capture-scroll-annotate', 31),
    ('focus-custom-cadence', 28),
    ('tasks-local-markdown-sync', 24),
    ('notch-fullscreen-auto-hide', 19)
) AS seed_counts(slug, vote_count)
  ON seed_counts.slug = wi.slug
CROSS JOIN LATERAL generate_series(1, seed_counts.vote_count) AS gs
ON CONFLICT (item_id, voter_hash) DO NOTHING;
