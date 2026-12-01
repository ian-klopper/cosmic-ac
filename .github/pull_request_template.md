## Summary

<!-- What this does and why. Link the issue: Closes #N -->

## What the user sees

<!-- The change as an end user would notice it: screens, buttons, states, copy.
     Back-end only? Say how a user can still observe it. -->

## Try it in the UI

<!-- Click-by-click steps on the Vercel preview, from sign-in to the result.
     Include anything to set up first (env vars, migrations, deploys). -->

1.
2.
3.

## Screenshots

<!-- Desktop and phone width. Cover the empty, loading and error states that changed. -->

| Desktop | Phone |
| ------- | ----- |
|         |       |

## Verified

<!-- What was checked in a real browser, and with what data (mock or live).
     Be explicit about what was NOT checked. -->

- [ ] Desktop
- [ ] Phone width (no horizontal scroll)
- [ ] Light and dark
- [ ] Failure paths: each new way this can fail shows a visible error with debug info (error id, message), and is logged. No silent catches. How I triggered them:
- [ ] `npm run format:check && npm run lint && npm run typecheck && npm run build`

## Notes for the reviewer

<!-- New migrations (they run automatically on merge to `dev`/`main`; say if one isn't backward compatible), new env vars to set per environment (Vercel, Trigger.dev, GitHub Environments). -->
