# Design and Implementation Notes

## Product Positioning

This app focuses on fast meal logging after eating and answering one practical question: what do I still need today? It is not a food database platform or a cloud health service. It is a private, local-first tracker.

## Key Tradeoffs

- Desktop app before account system: friends can use it without signup.
- SQLite before cloud database: meal and weight data is sensitive and should stay local by default.
- Preset plus custom food library: new users get useful defaults, while experienced users can maintain their own foods.
- User-controlled gap conversion: foods are not hard-coded into gap conversion; users decide which foods should appear there.
- Weekly target-change limit: prevents frequent target changes from making the plan inconsistent.

## Current Limits

- Preset nutrition values are common references, not brand-specific package labels.
- The current macOS output is a `.app`; broad public distribution should add signing and notarization.
- There is no cloud sync, so multiple devices do not merge data automatically.

## Distribution Notes

1. Share the zipped `.app` through GitHub Releases or a file-sharing service.
2. Explain that user data stays on the local computer.
3. Tell macOS users they may need to allow the app in Privacy & Security on first launch.
4. Add signing, notarization, and release notes before wider distribution.
