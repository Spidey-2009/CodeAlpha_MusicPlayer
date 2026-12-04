"use strict";

/* ------------------------------------------------------------------
   YOUR SONGS
   Put your own copies of the MP3 files in assets/music/ using the
   file names below (or change `src` to match your file names).
   `artist` is optional.
------------------------------------------------------------------- */
const library = [
  { id: "song-1", title: "Buttabomma", source: "library", src: "assets/music/Buttabomma.mp3", cover: "assets/images/cover-1.svg" },
  { id: "song-2", title: "Ramma Ramma", source: "library", src: "assets/music/Raamma Raamma.mp3", cover: "assets/images/cover-2.svg" },
  { id: "song-3", title: "Ruku Ruku Rukumini", source: "library", src: "assets/music/Ruku-Ruku-Rukmini-Alias-Rukmini.mp3", cover: "assets/images/cover-3.svg" },
  { id: "song-4", title: "The Rose", source: "library", src: "assets/music/The Rose.mp3", cover: "assets/images/cover-4.svg" }
];

const $ = id => document.getElementById(id);
const audio = $("audio"), playlist = $("playlist"), fileInput = $("file-input");
const title = $("title"), artist = $("artist"), source = $("source"), cover = $("cover");
const playBtn = $("play"), prevBtn = $("previous"), nextBtn = $("next");
const shuffleBtn = $("shuffle"), repeatBtn = $("repeat"), progress = $("progress");
const currentTime = $("current-time"), duration = $("duration"), volume = $("volume");
const muteBtn = $("mute"), search = $("search"), filter = $("filter"), count = $("count");
const clearLocalBtn = $("clear-local"), status = $("status"), stateBadge = $("state"), tip = $("setup-tip");

let tracks = library.map(t => ({ ...t })), current = -1, shuffle = false, repeat = "off", lastVolume = .8;
const localUrls = new Map();
const DEFAULT_TITLE = "Choose a track", DEFAULT_ARTIST = "Select a song from your playlist";

/* ---------- helpers ---------- */
function say(message) { status.textContent = message }
function setState(text) { stateBadge.textContent = "● " + text; stateBadge.dataset.state = text.toLowerCase() }
function timeString(value) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}`;
}
function isPlayable(track) { return track.available !== false }
function savedVolume() {
  try { const v = parseFloat(localStorage.getItem("sonicwave-volume")); return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : .8 } catch { return .8 }
}
function saveVolume(v) { try { localStorage.setItem("sonicwave-volume", String(v)) } catch { } }

/* ---------- playlist ---------- */
function visibleTracks() {
  const query = search.value.trim().toLowerCase();
  return tracks.map((track, index) => ({ track, index })).filter(({ track }) => {
    const textMatch = track.title.toLowerCase().includes(query) || (track.artist || "").toLowerCase().includes(query);
    const sourceMatch = filter.value === "all" || track.source === filter.value;
    return textMatch && sourceMatch;
  });
}
function render() {
  playlist.replaceChildren();
  count.textContent = String(tracks.length);
  tip.hidden = !tracks.some(t => t.source === "library" && t.available === false);
  const list = visibleTracks();
  if (!list.length) {
    const empty = document.createElement("li"); empty.className = "empty";
    empty.textContent = tracks.length ? "No tracks match your search." : "No tracks. Add audio files from your device.";
    playlist.append(empty); return;
  }
  list.forEach(({ track, index }) => {
    const row = document.createElement("li"); row.className = "track"; row.tabIndex = 0; row.setAttribute("role", "button");
    const missing = !isPlayable(track);
    row.setAttribute("aria-label", missing ? `${track.title} - file missing` : `Play ${track.title}${track.artist ? " by " + track.artist : ""}`);
    if (index === current) row.classList.add("active");
    if (missing) row.classList.add("is-missing");
    const img = document.createElement("img"); img.className = "thumb"; img.src = track.cover; img.alt = "";
    const info = document.createElement("div"); info.className = "track-info";
    const name = document.createElement("strong"); name.textContent = track.title;
    const by = document.createElement("span"); by.textContent = (track.artist ? track.artist + " · " : "") + (track.source === "local" ? "Local" : "Library");
    info.append(name, by);
    const length = document.createElement("span"); length.className = "track-duration";
    length.textContent = missing ? "Add file" : (track.duration || "—:—");
    row.append(img, info, length);
    const choose = () => load(index, true);
    row.addEventListener("click", choose);
    row.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); choose(); } });
    playlist.append(row);
  });
}

/* Check which library files exist, and read their lengths up front */
function probeLibrary() {
  tracks.filter(t => t.source === "library").forEach(track => {
    const probe = new Audio(); probe.preload = "metadata";
    probe.addEventListener("loadedmetadata", () => {
      track.available = true; track.duration = timeString(probe.duration); render();
    }, { once: true });
    probe.addEventListener("error", () => { track.available = false; render(); }, { once: true });
    probe.src = track.src;
  });
}

/* ---------- player UI ---------- */
function details(track) {
  title.textContent = track.title; artist.textContent = track.artist || "Love song";
  source.textContent = track.source === "local" ? "LOCAL FILE" : "LOVE SONGS";
  cover.src = track.cover; cover.alt = `Artwork for ${track.title}`;
  document.title = `${track.title} | SonicWave`;
  if ("mediaSession" in navigator && window.MediaMetadata) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist || "SonicWave", artwork: [{ src: track.cover, sizes: "600x600", type: "image/svg+xml" }] });
  }
}
function resetPlayer() {
  audio.pause(); audio.removeAttribute("src"); audio.load(); current = -1;
  title.textContent = DEFAULT_TITLE; artist.textContent = DEFAULT_ARTIST;
  source.textContent = "LOVE SONGS"; cover.src = "assets/images/cover-default.svg"; cover.alt = "Track artwork";
  progress.value = "0"; progress.disabled = true; currentTime.textContent = "0:00"; duration.textContent = "0:00";
  document.title = "SonicWave | Music Player"; updatePlayButton();
}
function updatePlayButton() {
  const playing = !audio.paused && !audio.ended;
  playBtn.textContent = playing ? "Ⅱ" : "▶"; playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
  if (playing) setState("PLAYING");
  else if (stateBadge.dataset.state === "playing") setState("PAUSED");
}
function load(index, autoplay = false) {
  if (!Number.isInteger(index) || index < 0 || index >= tracks.length) return;
  current = index; const track = tracks[index];
  details(track); progress.value = "0"; progress.disabled = true; currentTime.textContent = "0:00";
  duration.textContent = track.duration || "0:00";
  if (!isPlayable(track)) {
    audio.pause(); audio.removeAttribute("src"); audio.load();
    render(); updatePlayButton(); setState("FILE MISSING");
    say(`"${track.title}" isn't available yet. Add your copy of the song as ${track.src} (or use "Add local music").`);
    return;
  }
  audio.pause(); audio.src = track.src; audio.load();
  render(); setState("READY"); say(`Selected: ${track.title}`);
  if (autoplay) play();
}
async function play() {
  if (current < 0) {
    const first = tracks.findIndex(isPlayable);
    if (first < 0) { say("No playable songs yet. Add your song files to assets/music/ or use \"Add local music\"."); return; }
    load(first);
  }
  if (!isPlayable(tracks[current])) return;
  try { await audio.play(); updatePlayButton(); say(`Playing: ${tracks[current].title}`); }
  catch (error) { updatePlayButton(); say("Playback failed. Check the audio file or format."); console.error(error); }
}
function pause() { audio.pause(); updatePlayButton(); if (current >= 0) say(`Paused: ${tracks[current].title}`); }

/* next / previous that skip missing files */
function step(direction) {
  const playable = tracks.map((t, i) => i).filter(i => isPlayable(tracks[i]));
  if (!playable.length) return -1;
  if (shuffle) {
    const others = playable.filter(i => i !== current);
    return others.length ? others[Math.floor(Math.random() * others.length)] : playable[0];
  }
  for (let k = 1; k <= tracks.length; k++) {
    let n = current + direction * k;
    if (n < 0 || n >= tracks.length) {
      if (repeat !== "all") return -1;
      n = (n + tracks.length) % tracks.length;
    }
    if (isPlayable(tracks[n])) return n;
  }
  return -1;
}
function next() {
  const n = step(1);
  if (n < 0) { audio.pause(); audio.currentTime = 0; updatePlayButton(); setState("READY"); say("Playlist ended. Enable repeat-all to restart."); return; }
  load(n, true);
}
function previous() {
  if (current < 0) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  const n = step(-1);
  if (n < 0) audio.currentTime = 0; else load(n, true);
}
function updateProgress() {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
  progress.disabled = false; progress.value = String(Math.round(audio.currentTime / audio.duration * 1000));
  currentTime.textContent = timeString(audio.currentTime); duration.textContent = timeString(audio.duration);
  progress.style.setProperty("--fill", (audio.currentTime / audio.duration * 100) + "%");
}
function seek() { if (Number.isFinite(audio.duration) && audio.duration > 0) audio.currentTime = Number(progress.value) / 1000 * audio.duration; }
function skip(seconds) {
  if (Number.isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + seconds));
}
function setVolume() {
  audio.volume = Number(volume.value); audio.muted = audio.volume === 0;
  muteBtn.textContent = audio.muted ? "Unmute" : "Mute"; saveVolume(audio.volume);
}
function toggleMute() {
  if (audio.muted || audio.volume === 0) { audio.muted = false; audio.volume = lastVolume || .8; volume.value = String(audio.volume); }
  else { lastVolume = audio.volume; audio.muted = true; }
  muteBtn.textContent = audio.muted ? "Unmute" : "Mute";
}

/* ---------- local files ---------- */
function addFiles(fileList) {
  const files = Array.from(fileList).filter(file => file.type.startsWith("audio/"));
  if (!files.length) { say("Choose supported audio files."); return; }
  files.forEach(file => {
    const id = `local-${Date.now()}-${Math.random()}`;
    const url = URL.createObjectURL(file); localUrls.set(id, url);
    const track = { id, title: file.name.replace(/\.[^.]+$/, ""), artist: "Your device", source: "local", src: url, cover: "assets/images/cover-local.svg", duration: "" };
    tracks.push(track);
    const probe = new Audio(); probe.preload = "metadata";
    probe.addEventListener("loadedmetadata", () => { track.duration = timeString(probe.duration); render(); }, { once: true });
    probe.src = url;
  });
  render(); say(`Added ${files.length} local file(s). They are not uploaded.`); fileInput.value = "";
}
function clearLocal() {
  const locals = tracks.filter(t => t.source === "local");
  if (!locals.length) { say("No local tracks to clear."); return; }
  if (current >= 0 && tracks[current].source === "local") resetPlayer();
  locals.forEach(t => { const url = localUrls.get(t.id); if (url) URL.revokeObjectURL(url); localUrls.delete(t.id); });
  const currentId = current >= 0 ? tracks[current].id : null;
  tracks = tracks.filter(t => t.source !== "local");
  current = currentId ? tracks.findIndex(t => t.id === currentId) : -1;
  render(); say("Local tracks cleared.");
}

/* ---------- events ---------- */
playBtn.addEventListener("click", () => audio.paused ? play() : pause());
prevBtn.addEventListener("click", previous); nextBtn.addEventListener("click", next);
progress.addEventListener("input", seek); volume.addEventListener("input", setVolume);
muteBtn.addEventListener("click", toggleMute);
shuffleBtn.addEventListener("click", () => {
  shuffle = !shuffle; shuffleBtn.setAttribute("aria-pressed", String(shuffle)); say(`Shuffle ${shuffle ? "on" : "off"}.`);
});
repeatBtn.addEventListener("click", () => {
  repeat = ({ off: "all", all: "one", one: "off" })[repeat];
  repeatBtn.setAttribute("aria-pressed", String(repeat !== "off"));
  repeatBtn.setAttribute("aria-label", `Repeat ${repeat}`);
  repeatBtn.textContent = repeat === "one" ? "↻¹" : "↻"; say(`Repeat ${repeat}.`);
});
fileInput.addEventListener("change", e => addFiles(e.target.files));
search.addEventListener("input", render); filter.addEventListener("change", render);
clearLocalBtn.addEventListener("click", clearLocal);
audio.addEventListener("timeupdate", updateProgress);
audio.addEventListener("loadedmetadata", () => {
  updateProgress();
  if (current >= 0 && Number.isFinite(audio.duration)) { tracks[current].duration = timeString(audio.duration); render(); }
});
audio.addEventListener("play", updatePlayButton); audio.addEventListener("pause", updatePlayButton);
audio.addEventListener("waiting", () => { if (current >= 0) setState("LOADING"); });
audio.addEventListener("playing", updatePlayButton);
audio.addEventListener("ended", () => { if (repeat === "one") { audio.currentTime = 0; play(); } else next(); });
audio.addEventListener("error", () => {
  if (current < 0 || !audio.getAttribute("src")) return;
  tracks[current].available = false; render(); updatePlayButton(); setState("ERROR");
  say(`Couldn't load "${tracks[current].title}". Check that ${tracks[current].src.startsWith("blob:") ? "the file is a valid audio file" : tracks[current].src + " exists"}.`);
});

/* keyboard shortcuts: Space = play/pause, ← → = seek 5s, M = mute */
document.addEventListener("keydown", event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const tag = event.target.tagName;
  if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(tag) || event.target.getAttribute("role") === "button") return;
  if (event.key === " ") { event.preventDefault(); audio.paused ? play() : pause(); }
  else if (event.key === "ArrowRight") { skip(5); }
  else if (event.key === "ArrowLeft") { skip(-5); }
  else if (event.key.toLowerCase() === "m") { toggleMute(); }
});

/* media keys / lock-screen controls */
if ("mediaSession" in navigator) {
  const handlers = { play: () => play(), pause: () => pause(), previoustrack: previous, nexttrack: next };
  Object.entries(handlers).forEach(([a, h]) => { try { navigator.mediaSession.setActionHandler(a, h) } catch { } });
}

/* ---------- start ---------- */
volume.value = String(savedVolume()); audio.volume = Number(volume.value); lastVolume = audio.volume || .8;
setState("READY"); render(); updatePlayButton(); probeLibrary();
