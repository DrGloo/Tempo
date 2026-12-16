## 1. Preferences and artwork

- [x] 1.1 Add defaulted pet preferences and patch validation in the client settings contract. Verify missing, partial and invalid settings preserve unrelated values.
- [x] 1.2 Support the same fields in mobile preferences and verify round trips, device-local scope and independence from Scout icon settings.
- [x] 1.3 Create original Scout and Rascal vector poses, palette layers and three accessories. Review legibility at 60%, 100% and 140% in light and dark themes.

## 2. Shared behavior

- [x] 2.1 Verify which scoped shell and request selectors expose work, waiting, attention and terminal transitions. Share classification with Scout where appropriate and regression-check global icon behavior.
- [ ] 2.2 Implement the client-runtime transition logic for draft edits, sleep, wake, prioritized poses and observed results. Verify deadlines with controlled time, including cancellation, suspension, reconnects and same thread IDs across environments.
- [x] 2.3 Define shared play intents, nonrepeating reactions, bounded movement, placement recovery and reduced-motion outcomes. Verify cancellation and interruption by a request.
- [x] 2.4 Implement idempotent local accessory unlocks, safe reward cues, equip and unequip, preference reset and separately confirmed reward clearing.

## 3. Web and Electron

- [x] 3.1 Add searchable Appearance controls, previews, reset, collection and local palette commands with optional bindings. Verify persistent disable and temporary hide and recall.
- [ ] 3.2 Mount one pet at the foreground chat composer and pass edit signals without draft content. Verify draft handoff, split panes, read-only views, banners, suggestion menus and approval controls.
- [ ] 3.3 Add accessible focus, pet menu, gaze, activation, drag, flick, keyboard movement and safe recovery. Verify editor selection, paste, file drop, IME and scroll anchoring.
- [ ] 3.4 Bound transitions and clean up effects on blur where appropriate, visibility loss, minimization, unmount and disable. Confirm web and Electron leave app icons untouched.

## 4. Mobile

- [ ] 4.1 Add React Native Appearance search, customization, preview, collection and recall. Verify the Nitro client’s available surfaces before rollout and record any remaining gap.
- [ ] 4.2 Mount the pet outside the native editor. Verify tap, drag, flick, long press, screen reader actions, keyboard insets and narrow layouts on iOS and Android.
- [ ] 4.3 Respect mobile motion settings and background suspension. Verify returning to the app does not replay old results or change the launcher.

## 5. Verification and release

- [x] 5.1 Translate web and mobile copy, run i18n checks and document enabling, hiding, keyboard controls, rewards and the distinction from icon preferences.
- [ ] 5.2 Exercise Replay across typing, work, waiting, input, success, failure and cancellation. Compare concurrent threads and remote connections, including a disconnect during a run.
- [ ] 5.3 Profile disabled, resting, sleeping, working and hidden states. Confirm no continuous repaints, added network traffic or persisted input data. Verify system and manual reduced motion.
- [ ] 5.4 Run focused tests, affected package typechecks and changed-file checks. Capture before and after views and a short interaction clip using isolated data.
