# Page checks (no real HCP, no Google)

Runs the tech-notes pages under Playwright against a mock of the seven Apps Script web apps (`mock.js`).

    node flows.js ..        # 87 end-to-end checks: access code, every tool's main flow, offline drafts/outboxes, then fast open
    node offline.js .. out  # backend unreachable, fully offline through the service worker, and how it serves + updates saved pages; screenshots in out/
    node voice-server.js .. # Job Clock script: AI tidy-up of talked notes and spoken line-item matching, AI reply canned: 12 checks
    node shots.js .. out    # one full-page screenshot per page (for before/after comparison)
    node views.js .. out    # Board's job sheet (Technician's notes, talked private notes, spoken line items, screen kept awake), Unassigned list, Timeline and Map views: 77 checks; screenshots in out/

Needs Node with `playwright` and its Chromium. `..` is the repo folder.
