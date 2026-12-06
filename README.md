# SonicWave - Music Player

A responsive music player built with HTML, CSS and JavaScript. No frameworks, no build step.

## Features
- Play/pause, previous/next, seek and volume/mute (volume is remembered)
- Shuffle and repeat modes (off, repeat-all, repeat-one)
- Live audio visualizer (real frequency data when served over http/https; animated fallback when opened as a file)
- Playback speed: 0.75x, 1x, 1.25x, 1.5x
- Sleep timer: 15 / 30 / 60 minutes with a gentle fade-out
- Favorites (heart) with a Favorites filter
- Queue management: drag the handle to reorder (or Alt+Up/Down on a focused row), remove songs, restore removed songs
- Resume: remembers the last song, position, shuffle, repeat and speed
- Add local audio files with the picker or by dragging them anywhere onto the page (never uploaded; re-add them after a page reload)
- Reads title, artist and cover art from MP3 (ID3) tags of local files
- Page background tints to match the current song's artwork
- Light / dark theme toggle (remembered)
- Mini player that appears on phones when the main player scrolls out of view
- Keyboard shortcuts: Space play/pause, Left/Right seek 5s, N next, P previous, M mute
- Media-key / lock-screen controls where the browser supports them
- Missing song files are detected and skipped automatically

## Your songs
The playlist is defined in the `library` array at the top of `js/script.js`. Songs currently expected in `assets/music/`:

| Song | File name |
|---|---|
| Buttabomma | `Buttabomma.mp3` |
| Ramma Ramma | `Raamma Raamma.mp3` |
| Ruku Ruku Rukumini | `Ruku-Ruku-Rukmini-Alias-Rukmini.mp3` |
| The Rose | `The Rose.mp3` |

To add or change a song, copy the MP3 into `assets/music/` and add or edit a line in `library` (`artist` and `color` are optional).

## Publishing (GitHub Pages etc.)
Only use music you own or are licensed to use. The included `.gitignore` keeps audio files in `assets/music/` out of Git, so pushing the project will not publish your songs. Visitors can use "Add local music" with their own files.

## Run
Serve the folder over http (for example VS Code Live Server, or `python -m http.server`) and open it in a modern browser. Opening `index.html` directly also works, but the visualizer uses its animated fallback.


## Local-file identity and privacy
Local-file duplicate detection uses SHA-256 over the complete file when Web Crypto is available. The browser reads the file into memory to calculate this hash, so very large audio files can temporarily increase memory use. If Web Crypto is unavailable, the player falls back to filename, size, and modification time; that fallback is not collision-proof.

Local audio files are not uploaded or persisted by this static player. Re-add them after reloading the page.
