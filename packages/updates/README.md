# Updates

Shows that a new version of the app is available, and what happens while it is downloaded and installed.

The work itself is done by the main process, in `src/main-process/updates`. It sends its state to all windows, and asks one of them to show it.
