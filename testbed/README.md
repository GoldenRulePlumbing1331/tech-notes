# Page checks (no real HCP, no Google)

Runs the tech-notes pages under Playwright against a mock of the seven Apps Script web apps (`mock.js`).

    node flows.js ..        # 154 end-to-end checks: access code, every tool's main flow, offline drafts/outboxes, then fast open
    node offline.js .. out  # backend unreachable, fully offline through the service worker, and how it serves + updates saved pages; screenshots in out/
    node estimate-server.js .. # Estimate script: write-up rules, matching and costing materials from a made up Weinstein cost list, the pricing sums (and the page's copy of them), the HCP save switch, saving with and without prices, pricing later, finding an estimate by number, photos, the 6% tax and travel defaults, HCP + AI + email faked: 151 checks
    node line-edit-server.js .. # Job Clock script: change / delete a line already on a job, HCP faked: 12 checks
    node tech-codes.js ..    # access codes: a new tech gets the same code from every script's generateTechCodes(): 13 checks
    node voice-server.js .. # Job Clock script: AI tidy-up of talked notes and spoken line-item matching, AI reply canned: 12 checks
    node shots.js .. out    # one full-page screenshot per page (for before/after comparison)
    node views.js .. out    # Board's job sheet (Technician's notes, talked private notes, spoken line items, changing and deleting lines, screen kept awake), Unassigned list, Timeline and Map views, and Customer History's mic (stays on through pauses until tapped again): 93 checks; screenshots in out/

Needs Node with `playwright` and its Chromium. `..` is the repo folder.
