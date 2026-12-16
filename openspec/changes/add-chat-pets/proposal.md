## Why

Tempo’s Scout icon reacts to work across the app. A companion beside the prompt can tell you when this particular chat needs attention and give you something playful to do while you wait.

## What Changes

- Add an optional pet perched above the active chat input on web, Electron and React Native. Start with Scout and Rascal, two original pixel companions. Keep the pet off until the user chooses one.
- React to typing, running, waiting, requests for input, success, failure and 20 seconds of inactivity. Preserve the existing status and approval controls.
- Let users pet, drag, flick, toss, hide and recall their companion. Add keyboard equivalents, touch controls, reduced motion and a static option.
- Offer color, size, placement reset and a small collection of local achievements with accessories. Keep these choices independent of the Scout app icon.
- Make the feature discoverable in Appearance and settings search, with web and desktop commands for quick access.

The interaction reference is [VS Code’s chat pet](https://code.visualstudio.com/docs/agents/reference/chat-pet). Tempo supplies its own artwork, personalities and rewards.

## Capabilities

### New Capabilities

- `chat-pets` covers the companion’s lifecycle, thread reactions, interactions, personalization, rewards and accessible behavior.

### Modified Capabilities

None.

## Impact

Shared client state, client preference schemas, the web and mobile composers, Appearance, command registration, localized copy, bundled artwork and user guidance. Electron uses the web implementation. No new provider integrations, remote services, server migrations or desktop permissions. Existing installations retain their current layout and Scout behavior.
