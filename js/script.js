"use strict";

/* ------------------------------------------------------------------
   YOUR SONGS
   Put your own copies of the MP3 files in assets/music/ using the
   file names below (or change `src` to match your file names).
   `artist` is optional. `color` tints the page while the song plays.
------------------------------------------------------------------- */
const library = [
  { id: "song-1", title: "Buttabomma", source: "library", src: "assets/music/Buttabomma.mp3", cover: "assets/images/cover-1.svg", color: "#ff6b9a" },
  { id: "song-2", title: "Ramma Ramma", source: "library", src: "assets/music/Raamma Raamma.mp3", cover: "assets/images/cover-2.svg", color: "#a58cff" },
  { id: "song-3", title: "Ruku Ruku Rukumini", source: "library", src: "assets/music/Ruku-Ruku-Rukmini-Alias-Rukmini.mp3", cover: "assets/images/cover-3.svg", color: "#ffb36b" },
  { id: "song-4", title: "The Rose", source: "library", src: "assets/music/The Rose.mp3", cover: "assets/images/cover-4.svg", color: "#42d6c5" }
];

const $ = id => document.getElementById(id);
const audio = $("audio"), playlist = $("playlist"), fileInput = $("file-input");
const title = $("title"), artist = $("artist"), source = $("source"), cover = $("cover");
const playBtn = $("play"), prevBtn = $("previous"), nextBtn = $("next");
const shuffleBtn = $("shuffle"), repeatBtn = $("repeat"), progress = $("progress");
const currentTime = $("current-time"), duration = $("duration"), volume = $("volume");
const muteBtn = $("mute"), search = $("search"), filter = $("filter"), count = $("count");
const clearLocalBtn = $("clear-local"), status = $("status"), stateBadge = $("state"), tip = $("setup-tip");
const speedBtn = $("speed"), sleepBtn = $("sleep"), restoreBtn = $("restore");
const playerPanel = $("player"), mini = $("mini"), canvas = $("visualizer");
const root = document.documentElement;

const DEFAULT_TITLE = "Choose a track", DEFAULT_ARTIST = "Select a song from your playlist";
const DEFAULT_COVER = "assets/images/cover-default.svg";
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- storage helpers (all wrapped: storage may be blocked) ---------- */
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v) } catch { return fallback } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)) } catch { } }
};

let hidden = new Set(store.get("sonicwave-hidden", []));
let favorites = new Set(store.get("sonicwave-fav", []));
const savedOrder = store.get("sonicwave-order", []);

let tracks = library.filter(t => !hidden.has(t.id)).map(t => ({ ...t }));
tracks.sort((a, b) => {
  const ia = savedOrder.indexOf(a.id), ib = savedOrder.indexOf(b.id);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
});

let current = -1, shuffle = false, repeat = "off", lastVolume = .8, pendingSeek = null;
let dragId = null;
const localUrls = new Map();   // track id -> audio blob URL
const coverUrls = new Map();   // track id -> embedded cover blob URL

/* ---------- helpers ---------- */
function say(message) { status.textContent = message }
function setState(text) { stateBadge.textContent = "● " + text; stateBadge.dataset.state = text.toLowerCase() }
function timeString(value) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, "0")}`;
}
function isPlayable(track) { return track.available !== false }
function favKey(track) { return track.source === "local" ? track.key : track.src }
function isFav(track) { return favorites.has(favKey(track)) || !!(track.legacyKey && favorites.has(track.legacyKey)) }
function currentTrack() { return current >= 0 ? tracks[current] : null }
function indexOfId(id) { return tracks.findIndex(t => t.id === id) }
function setFill(input, pct) { input.style.setProperty("--fill", pct + "%") }

/* ---------- ID3 tag reader (title, artist, embedded cover) ---------- */
const synch = (b, o) => (b[o] & 127) << 21 | (b[o + 1] & 127) << 14 | (b[o + 2] & 127) << 7 | (b[o + 3] & 127);

function decodeText(data) {
  const enc = data[0], bytes = data.subarray(1);
  let label = "windows-1252", body = bytes;
  if (enc === 1) {
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) { label = "utf-16be"; body = bytes.subarray(2) }
    else if (bytes[0] === 0xFF && bytes[1] === 0xFE) { label = "utf-16le"; body = bytes.subarray(2) }
    else label = "utf-16le";
  } else if (enc === 2) label = "utf-16be";
  else if (enc === 3) label = "utf-8";
  return new TextDecoder(label).decode(body).split("\0")[0].trim();
}

function parsePicture(data, v2) {
  const enc = data[0]; let p = 1, mime;
  if (v2) { const f = String.fromCharCode(data[1], data[2], data[3]); mime = f === "PNG" ? "image/png" : "image/jpeg"; p = 4 }
  else { let e = p; while (e < data.length && data[e] !== 0) e++; mime = String.fromCharCode(...data.subarray(p, e)) || "image/jpeg"; p = e + 1 }
  p += 1; // picture type
  if (enc === 0 || enc === 3) { while (p < data.length && data[p] !== 0) p++; p += 1 }
  else { while (p + 1 < data.length && !(data[p] === 0 && data[p + 1] === 0)) p += 2; p += 2 }
  if (p >= data.length) return null;
  if (!/^image\//.test(mime)) mime = "image/jpeg";
  return { mime, bytes: data.subarray(p) };
}

async function readTags(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return {};
    const ver = head[3], size = Math.min(synch(head, 6), 8 * 1024 * 1024);
    const buf = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer());
    let p = 0;
    if ((head[5] & 0x40) && ver >= 3) p = ver === 4 ? synch(buf, 0) : ((buf[0] << 24 | buf[1] << 16 | buf[2] << 8 | buf[3]) >>> 0) + 4;
    const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10, out = {};
    while (p + hdr <= buf.length) {
      const id = String.fromCharCode(...buf.subarray(p, p + idLen));
      if (!/^[A-Z0-9]+$/.test(id)) break;
      const len = ver === 2 ? buf[p + 3] << 16 | buf[p + 4] << 8 | buf[p + 5]
        : ver === 4 ? synch(buf, p + 4)
          : (buf[p + 4] << 24 | buf[p + 5] << 16 | buf[p + 6] << 8 | buf[p + 7]) >>> 0;
      const start = p + hdr, end = start + len;
      if (len <= 0 || end > buf.length) break;
      const data = buf.subarray(start, end);
      if (id === "TIT2" || id === "TT2") out.title = decodeText(data);
      else if (id === "TPE1" || id === "TP1") out.artist = decodeText(data);
      else if ((id === "APIC" || id === "PIC") && !out.picture) out.picture = parsePicture(data, ver === 2);
      p = end;
    }
    return out;
  } catch { return {} }
}

/* ---------- page tint from album art ---------- */
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min; s = l > .5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60;
  }
  return [h, s, l];
}
function colorFromImage(url) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = c.height = 24;
        const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, 24, 24);
        const px = x.getImageData(0, 0, 24, 24).data; let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < px.length; i += 4) {
          const [, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
          const weight = s * (1 - Math.abs(l - .5) * 1.6) + .02;
          if (weight > 0) { r += px[i] * weight; g += px[i + 1] * weight; b += px[i + 2] * weight; w += weight }
        }
        if (!w) return resolve(null);
        const [h, s] = rgbToHsl(r / w, g / w, b / w);
        resolve(`hsl(${Math.round(h)} ${Math.round(Math.max(.55, s) * 100)}% 58%)`);
      } catch { resolve(null) }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
async function applyTint(track) {
  if (!track) { root.style.removeProperty("--tint"); return }
  if (!track.color) track.color = await colorFromImage(track.cover) || "";
  if (currentTrack() === track) {
    if (track.color) root.style.setProperty("--tint", track.color); else root.style.removeProperty("--tint");
  }
}

/* ---------- persistence ---------- */
let lastSave = 0;
function saveState(force) {
  const now = Date.now();
  if (!force && now - lastSave < 1500) return;
  lastSave = now;
  const t = currentTrack();
  store.set("sonicwave-state", {
    id: t && t.source === "library" ? t.id : null,
    time: t && Number.isFinite(audio.currentTime) ? Math.floor(audio.currentTime) : 0,
    shuffle, repeat, speed
  });
}
function saveOrder() { store.set("sonicwave-order", tracks.filter(t => t.source === "library").map(t => t.id)) }

/* ---------- playlist ---------- */
function canReorder() { return filter.value === "all" && !search.value.trim() }
function visibleTracks() {
  const query = search.value.trim().toLowerCase();
  return tracks.map((track, index) => ({ track, index })).filter(({ track }) => {
    const textMatch = track.title.toLowerCase().includes(query) || (track.artist || "").toLowerCase().includes(query);
    const f = filter.value;
    const sourceMatch = f === "all" || (f === "fav" ? isFav(track) : track.source === f);
    return textMatch && sourceMatch;
  });
}
function iconButton(cls, label, icon, pressed) {
  const b = document.createElement("button"); b.type = "button"; b.className = "mini-btn " + cls; b.setAttribute("aria-label", label);
  if (pressed !== undefined) b.setAttribute("aria-pressed", String(pressed));
  b.innerHTML = `<svg><use href="#${icon}"/></svg>`; return b;
}
function render() {
  playlist.replaceChildren();
  count.textContent = String(tracks.length);
  tip.hidden = !tracks.some(t => t.source === "library" && t.available === false);
  restoreBtn.hidden = hidden.size === 0;
  const list = visibleTracks();
  if (!list.length) {
    const empty = document.createElement("li"); empty.className = "empty";
    empty.textContent = !tracks.length ? "No tracks. Add audio files from your device."
      : filter.value === "fav" && !search.value.trim() ? "No favorites yet. Tap the heart on a song." : "No tracks match your search.";
    playlist.append(empty); return;
  }
  const reorder = canReorder();
  list.forEach(({ track, index }) => {
    const row = document.createElement("li"); row.className = "track";
    row.dataset.id = track.id;
    const playBtn = document.createElement("button"); playBtn.type = "button"; playBtn.className = "track-play";
    const missing = !isPlayable(track);
    playBtn.setAttribute("aria-label", missing ? `${track.title} - file missing` : `Play ${track.title}${track.artist ? " by " + track.artist : ""}`);
    if (index === current) { row.classList.add("active"); playBtn.setAttribute("aria-current", "true"); }
    if (missing) row.classList.add("is-missing");

    const grip = document.createElement("span"); grip.className = "grip"; grip.setAttribute("aria-hidden", "true");
    grip.innerHTML = '<svg><use href="#i-grip"/></svg>'; if (!reorder) grip.style.visibility = "hidden";
    const img = document.createElement("img"); img.className = "thumb"; img.src = track.cover; img.alt = "";
    const info = document.createElement("div"); info.className = "track-info";
    const name = document.createElement("strong"); name.textContent = track.title;
    const by = document.createElement("span"); by.textContent = (track.artist ? track.artist + " · " : "") + (track.source === "local" ? "Local" : "Library");
    info.append(name, by);
    const length = document.createElement("span"); length.className = "track-duration";
    length.textContent = missing ? "Add file" : (track.duration || "—:—");
    const fav = iconButton("fav", isFav(track) ? `Remove ${track.title} from favorites` : `Add ${track.title} to favorites`, "i-heart", isFav(track));
    const del = iconButton("del", `Remove ${track.title}`, "i-trash");
    playBtn.append(img, info, length); row.append(grip, playBtn, fav, del);

    fav.addEventListener("click", e => { e.stopPropagation(); toggleFav(track) });
    del.addEventListener("click", e => { e.stopPropagation(); removeTrack(track.id) });

    const choose = () => load(indexOfId(track.id), true);
    playBtn.addEventListener("click", choose);
    playBtn.addEventListener("keydown", event => {
      if (event.key === "Delete") { event.preventDefault(); removeTrack(track.id); }
      else if (event.altKey && reorder && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        event.preventDefault(); const i = indexOfId(track.id), j = i + (event.key === "ArrowUp" ? -1 : 1);
        if (moveTrack(i, j)) { const again = playlist.querySelector(`[data-id="${CSS.escape(track.id)}"]`); if (again) { const pb = again.querySelector(".track-play"); if (pb) pb.focus(); } }
      }
    });

    if (reorder) {
      row.draggable = true;
      row.addEventListener("dragstart", e => { dragId = track.id; row.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", track.id) });
      row.addEventListener("dragend", () => { dragId = null; playlist.querySelectorAll(".dragging,.drop-above,.drop-below").forEach(el => el.classList.remove("dragging", "drop-above", "drop-below")) });
      row.addEventListener("dragover", e => {
        if (!dragId || dragId === track.id) return;
        e.preventDefault(); const r = row.getBoundingClientRect(), above = e.clientY < r.top + r.height / 2;
        row.classList.toggle("drop-above", above); row.classList.toggle("drop-below", !above);
      });
      row.addEventListener("dragleave", () => row.classList.remove("drop-above", "drop-below"));
      row.addEventListener("drop", e => {
        if (!dragId || dragId === track.id) return;
        e.preventDefault(); const r = row.getBoundingClientRect(), above = e.clientY < r.top + r.height / 2;
        const from = indexOfId(dragId); let to = indexOfId(track.id) + (above ? 0 : 1); if (from < to) to--;
        moveTrack(from, to);
      });
    }
    playlist.append(row);
  });
}

function moveTrack(from, to) {
  if (from < 0 || to < 0 || from >= tracks.length || to >= tracks.length || from === to) return false;
  const currentId = current >= 0 ? tracks[current].id : null;
  const [item] = tracks.splice(from, 1); tracks.splice(to, 0, item);
  current = currentId ? indexOfId(currentId) : -1;
  saveOrder(); render(); return true;
}
function toggleFav(track) {
  const key = favKey(track);
  if (isFav(track)) { favorites.delete(key); if (track.legacyKey) favorites.delete(track.legacyKey); } else favorites.add(key);
  store.set("sonicwave-fav", [...favorites]); render();
  say(favorites.has(key) ? `Added "${track.title}" to favorites.` : `Removed "${track.title}" from favorites.`);
}
function revokeTrackUrls(track) {
  const a = localUrls.get(track.id); if (a) URL.revokeObjectURL(a); localUrls.delete(track.id);
  const c = coverUrls.get(track.id); if (c) URL.revokeObjectURL(c); coverUrls.delete(track.id);
}
function removeTrack(id) {
  const i = indexOfId(id); if (i < 0) return;
  const track = tracks[i];
  if (i === current) resetPlayer();
  const currentId = current >= 0 ? tracks[current].id : null;
  tracks.splice(i, 1);
  current = currentId ? indexOfId(currentId) : -1;
  if (track.source === "library") { hidden.add(track.id); store.set("sonicwave-hidden", [...hidden]); saveOrder() }
  else revokeTrackUrls(track);
  render(); say(`Removed "${track.title}".`);
}
function restoreRemoved() {
  library.filter(t => hidden.has(t.id)).forEach(t => { const copy = { ...t }; tracks.push(copy); probe(copy) });
  hidden = new Set(); store.set("sonicwave-hidden", []); saveOrder(); render(); say("Removed songs restored.");
}

/* Check which library files exist, and read their lengths up front */
function probe(track) {
  const p = new Audio(); p.preload = "metadata";
  p.addEventListener("loadedmetadata", () => { track.available = true; track.duration = timeString(p.duration); render() }, { once: true });
  p.addEventListener("error", () => { track.available = false; render() }, { once: true });
  p.src = track.src;
}
function probeLibrary() { tracks.filter(t => t.source === "library").forEach(probe) }

/* ---------- player UI ---------- */
function details(track) {
  title.textContent = track.title; artist.textContent = track.artist || "Love song";
  source.textContent = track.source === "local" ? "LOCAL FILE" : "LOVE SONGS";
  cover.src = track.cover; cover.alt = `Artwork for ${track.title}`;
  $("mini-title").textContent = track.title; $("mini-artist").textContent = track.artist || "";
  $("mini-cover").src = track.cover; updateMiniVisibility();
  document.title = `${track.title} | SonicWave`;
  applyTint(track);
  if ("mediaSession" in navigator && window.MediaMetadata) {
    const isSvg = /\.svg$/i.test(track.cover);
    navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist || "SonicWave", artwork: [{ src: track.cover, sizes: "512x512", type: isSvg ? "image/svg+xml" : "image/jpeg" }] });
  }
}
function resetPlayer() {
  audio.pause(); audio.removeAttribute("src"); audio.load(); current = -1;
  title.textContent = DEFAULT_TITLE; artist.textContent = DEFAULT_ARTIST;
  source.textContent = "LOVE SONGS"; cover.src = DEFAULT_COVER; cover.alt = "Track artwork";
  progress.value = "0"; setFill(progress, 0); progress.disabled = true; currentTime.textContent = "0:00"; duration.textContent = "0:00";
  document.title = "SonicWave | Music Player"; $("mini-fill").style.width = "0";
  applyTint(null); updateMiniVisibility(); updatePlayButton(); setState("READY");
}
function updatePlayButton() {
  const playing = !audio.paused && !audio.ended;
  [playBtn, $("mini-play")].forEach(b => { b.dataset.playing = String(playing); b.setAttribute("aria-label", playing ? "Pause" : "Play") });
  playerPanel.classList.toggle("is-playing", playing);
  if (playing) setState("PLAYING");
  else if (stateBadge.dataset.state === "playing") setState("PAUSED");
}
function load(index, autoplay = false) {
  if (!Number.isInteger(index) || index < 0 || index >= tracks.length) return;
  current = index; const track = tracks[index];
  details(track); progress.value = "0"; setFill(progress, 0); progress.disabled = true; currentTime.textContent = "0:00";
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
  ensureGraph();
  try { await audio.play(); updatePlayButton(); say(`Playing: ${tracks[current].title}`); }
  catch (error) { updatePlayButton(); say("Playback failed. Check the audio file or format."); console.error(error); }
}
function pause() { audio.pause(); updatePlayButton(); if (current >= 0) say(`Paused: ${tracks[current].title}`); }
function togglePlay() { audio.paused ? play() : pause() }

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
  const pct = audio.currentTime / audio.duration * 100;
  progress.disabled = false; progress.value = String(Math.round(pct * 10)); setFill(progress, pct);
  currentTime.textContent = timeString(audio.currentTime); duration.textContent = timeString(audio.duration);
  $("mini-fill").style.width = pct + "%";
}
function seek() {
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    audio.currentTime = Number(progress.value) / 1000 * audio.duration; setFill(progress, Number(progress.value) / 10);
  }
}
function skip(seconds) {
  if (Number.isFinite(audio.duration)) audio.currentTime = Math.min(audio.duration, Math.max(0, audio.currentTime + seconds));
}
function paintVolume() {
  const muted = audio.muted || audio.volume === 0;
  muteBtn.textContent = muted ? "Unmute" : "Mute";
  volume.previousElementSibling.querySelector("use").setAttribute("href", muted ? "#i-vol-mute" : "#i-vol-low");
  setFill(volume, muted ? 0 : Number(volume.value) * 100);
}
function setVolume() {
  audio.volume = Number(volume.value); audio.muted = audio.volume === 0;
  paintVolume(); store.set("sonicwave-volume", audio.volume);
}
function toggleMute() {
  if (audio.muted || audio.volume === 0) { audio.muted = false; audio.volume = lastVolume || .8; volume.value = String(audio.volume); }
  else { lastVolume = audio.volume; audio.muted = true; }
  paintVolume();
}

/* ---------- shuffle / repeat ---------- */
function setShuffle(on) { shuffle = on; shuffleBtn.setAttribute("aria-pressed", String(on)) }
function setRepeat(mode) {
  repeat = mode;
  repeatBtn.setAttribute("aria-pressed", String(mode !== "off"));
  repeatBtn.setAttribute("aria-label", `Repeat ${mode}`);
  repeatBtn.querySelector(".one").hidden = mode !== "one";
}

/* ---------- playback speed ---------- */
const speeds = [1, 1.25, 1.5, 0.75];
let speed = 1;
function setSpeed(value) {
  speed = speeds.includes(value) ? value : 1;
  audio.defaultPlaybackRate = speed; audio.playbackRate = speed;
  speedBtn.querySelector("span").textContent = speed + "x";
  speedBtn.setAttribute("aria-label", `Playback speed ${speed}x`);
  speedBtn.classList.toggle("on", speed !== 1);
}

/* ---------- sleep timer ---------- */
const sleepOptions = [0, 15, 30, 60];
let sleepIndex = 0, sleepEnd = 0, sleepTick = null;
function paintSleep() {
  const label = sleepBtn.querySelector("span");
  if (!sleepEnd) { label.textContent = "Sleep off"; sleepBtn.classList.remove("on"); sleepBtn.setAttribute("aria-label", "Sleep timer off"); return; }
  const left = Math.max(0, Math.ceil((sleepEnd - Date.now()) / 1000));
  label.textContent = `Sleep ${timeString(left)}`; sleepBtn.classList.add("on");
  sleepBtn.setAttribute("aria-label", `Sleep timer, ${timeString(left)} left`);
}
let fadeTimer = null, fadeTarget = 1;
function cancelFade() { if (fadeTimer) { clearInterval(fadeTimer); fadeTimer = null; audio.volume = fadeTarget; } }
function stopSleep() { cancelFade(); clearInterval(sleepTick); sleepTick = null; sleepEnd = 0; paintSleep() }
function fadeOutAndPause() {
  cancelFade();
  fadeTarget = audio.volume; let n = 20;
  fadeTimer = setInterval(() => {
    n--; audio.volume = Math.max(0, fadeTarget * n / 20);
    if (n <= 0) { clearInterval(fadeTimer); fadeTimer = null; audio.pause(); audio.volume = fadeTarget; updatePlayButton(); say("Sleep timer ended. Goodnight!"); }
  }, 150);
}
function cycleSleep() {
  sleepIndex = (sleepIndex + 1) % sleepOptions.length;
  const minutes = sleepOptions[sleepIndex];
  stopSleep();
  if (!minutes) { say("Sleep timer off."); return; }
  sleepEnd = Date.now() + minutes * 60000; paintSleep();
  say(`Music will stop in ${minutes} minutes.`);
  sleepTick = setInterval(() => {
    if (Date.now() >= sleepEnd) { stopSleep(); sleepIndex = 0; if (!audio.paused) fadeOutAndPause(); else say("Sleep timer ended."); }
    else paintSleep();
  }, 1000);
}

/* ---------- local files ---------- */
// Fingerprint = file size + full-file SHA-256.
// This avoids collisions caused by hashing only the first/last portions of a file.
async function fileKey(file) {
  const legacy = `local:${file.name}:${file.size}`;
  try {
    if (!(window.crypto && crypto.subtle)) throw new Error("Web Crypto unavailable");
    const bytes = await file.arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const digest = Array.from(hash, b => b.toString(16).padStart(2, "0")).join("");
    return { key: "local:" + file.size + ":" + digest, legacy };
  } catch (e) {
    // Metadata fallback is weaker than a content hash; duplicate detection is best-effort.
    return { key: legacy + ":" + file.lastModified, legacy };
  }
}
async function addFiles(fileList) {
  const files = Array.from(fileList).filter(file => file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name));
  if (!files.length) { say("Choose supported audio files."); return; }
  for (const file of files) {
    const fp = await fileKey(file);
    const id = `local-${Date.now()}-${Math.random()}`;
    const url = URL.createObjectURL(file); localUrls.set(id, url);
    const fallbackTitle = file.name.replace(/\.[^.]+$/, "");
    const track = { id, key: fp.key, legacyKey: fp.legacy, title: fallbackTitle, artist: "Your device", source: "local", src: url, cover: "assets/images/cover-local.svg", duration: "" };
    tracks.push(track);
    const p = new Audio(); p.preload = "metadata";
    p.addEventListener("loadedmetadata", () => { track.duration = timeString(p.duration); render() }, { once: true });
    p.src = url;
    readTags(file).then(tags => {
      if (!tracks.includes(track)) return;
      if (tags.title) track.title = tags.title;
      if (tags.artist) track.artist = tags.artist;
      if (tags.picture) {
        const coverUrl = URL.createObjectURL(new Blob([tags.picture.bytes], { type: tags.picture.mime }));
        coverUrls.set(id, coverUrl); track.cover = coverUrl; track.color = "";
      }
      render();
      if (currentTrack() === track) details(track);
    });
  }
  render(); say(`Added ${files.length} local file(s). They are not uploaded.`); fileInput.value = "";
}
function clearLocal() {
  const locals = tracks.filter(t => t.source === "local");
  if (!locals.length) { say("No local tracks to clear."); return; }
  if (current >= 0 && tracks[current].source === "local") resetPlayer();
  locals.forEach(revokeTrackUrls);
  const currentId = current >= 0 ? tracks[current].id : null;
  tracks = tracks.filter(t => t.source !== "local");
  current = currentId ? indexOfId(currentId) : -1;
  render(); say("Local tracks cleared.");
}

/* drag & drop files anywhere on the page */
const overlay = $("drop-overlay"); let dragDepth = 0;
const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files");
window.addEventListener("dragenter", e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; overlay.hidden = false });
window.addEventListener("dragover", e => { if (hasFiles(e)) e.preventDefault() });
window.addEventListener("dragleave", e => { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) overlay.hidden = true });
window.addEventListener("drop", e => {
  if (!hasFiles(e)) return; e.preventDefault(); dragDepth = 0; overlay.hidden = true; addFiles(e.dataTransfer.files);
});

/* ---------- visualizer ---------- */
const canAnalyse = location.protocol === "http:" || location.protocol === "https:";
let audioCtx = null, analyser = null, freq = null;
function ensureGraph() {
  if (!canAnalyse || audioCtx) { if (audioCtx && audioCtx.state === "suspended") audioCtx.resume(); return; }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext; if (!Ctx) return;
    audioCtx = new Ctx(); const src = audioCtx.createMediaElementSource(audio);
    analyser = audioCtx.createAnalyser(); analyser.fftSize = 128; analyser.smoothingTimeConstant = .78;
    src.connect(analyser); analyser.connect(audioCtx.destination); freq = new Uint8Array(analyser.frequencyBinCount);
  } catch (e) { audioCtx = null; analyser = null; }
}
const BARS = 32, levels = new Array(BARS).fill(0);
let colorA = "#8b7cff", colorB = "#42d6c5";
function readColors() {
  const cs = getComputedStyle(root); colorA = cs.getPropertyValue("--accent").trim() || colorA; colorB = cs.getPropertyValue("--mint").trim() || colorB;
}
function sizeCanvas() {
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (w && (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr))) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) }
}
let vizRaf = 0;
function drawVisualizer(t) {
  if (document.hidden) { vizRaf = 0; return; }
  vizRaf = requestAnimationFrame(drawVisualizer);
  if (!canvas.clientWidth) return;
  sizeCanvas();
  const playing = !audio.paused && !audio.ended, ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
  if (playing && analyser) analyser.getByteFrequencyData(freq);
  for (let i = 0; i < BARS; i++) {
    let target = .04;
    if (playing && analyser) target = Math.max(.04, (freq[Math.floor(i * freq.length * .75 / BARS)] || 0) / 255);
    else if (playing && !reduceMotion) target = .18 + .5 * Math.abs(Math.sin(t / 340 + i * .55) * Math.cos(t / 610 + i * .21));
    levels[i] += (target - levels[i]) * .25;
  }
  ctx.clearRect(0, 0, w, h);
  const gap = w / BARS * .32, bw = (w - gap * (BARS - 1)) / BARS;
  const grad = ctx.createLinearGradient(0, h, 0, 0); grad.addColorStop(0, colorB); grad.addColorStop(1, colorA);
  ctx.fillStyle = grad;
  for (let i = 0; i < BARS; i++) {
    const bh = Math.max(4, levels[i] * h), x = i * (bw + gap), y = (h - bh) / 2, r = Math.min(bw / 2, bh / 2);
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, bw, bh, r) : ctx.rect(x, y, bw, bh); ctx.fill();
  }
}

/* ---------- theme ---------- */
const themeToggle = $("theme-toggle"), themeMeta = document.querySelector('meta[name="theme-color"]');
function applyTheme(theme) {
  if (theme === "light") root.setAttribute("data-theme", "light"); else root.removeAttribute("data-theme");
  themeToggle.setAttribute("aria-label", theme === "light" ? "Switch to dark theme" : "Switch to light theme");
  if (themeMeta) themeMeta.setAttribute("content", theme === "light" ? "#f4f6fc" : "#0b1020");
  readColors();
}
themeToggle.addEventListener("click", () => {
  const next = root.getAttribute("data-theme") === "light" ? "dark" : "light";
  applyTheme(next); try { localStorage.setItem("sonicwave-theme", next) } catch { }
});

/* ---------- mini player ---------- */
let playerVisible = true;
function updateMiniVisibility() { mini.classList.toggle("show", current >= 0 && !playerVisible) }
if ("IntersectionObserver" in window) {
  new IntersectionObserver(entries => { playerVisible = entries[0].isIntersecting; updateMiniVisibility() }, { threshold: 0.05 }).observe(playerPanel);
}
$("mini-play").addEventListener("click", togglePlay);
$("mini-next").addEventListener("click", next);
document.querySelector(".mini-info").addEventListener("click", () => playerPanel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" }));

/* ---------- events ---------- */
playBtn.addEventListener("click", togglePlay);
prevBtn.addEventListener("click", previous); nextBtn.addEventListener("click", next);
progress.addEventListener("input", seek); volume.addEventListener("input", setVolume);
muteBtn.addEventListener("click", toggleMute);
shuffleBtn.addEventListener("click", () => { setShuffle(!shuffle); say(`Shuffle ${shuffle ? "on" : "off"}.`); saveState(true) });
repeatBtn.addEventListener("click", () => { setRepeat(({ off: "all", all: "one", one: "off" })[repeat]); say(`Repeat ${repeat}.`); saveState(true) });
speedBtn.addEventListener("click", () => { setSpeed(speeds[(speeds.indexOf(speed) + 1) % speeds.length]); say(`Speed ${speed}x.`); saveState(true) });
sleepBtn.addEventListener("click", cycleSleep);
restoreBtn.addEventListener("click", restoreRemoved);
fileInput.addEventListener("change", e => addFiles(e.target.files));
search.addEventListener("input", render); filter.addEventListener("change", render);
clearLocalBtn.addEventListener("click", clearLocal);

audio.addEventListener("timeupdate", () => {
  updateProgress(); saveState(false);
  if ("mediaSession" in navigator && navigator.mediaSession.setPositionState && Number.isFinite(audio.duration) && audio.duration > 0) {
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate || 1, position: Math.min(audio.currentTime, audio.duration) }) } catch { }
  }
});
audio.addEventListener("loadedmetadata", () => {
  if (pendingSeek !== null && Number.isFinite(audio.duration) && pendingSeek < audio.duration - 1) audio.currentTime = pendingSeek;
  pendingSeek = null;
  updateProgress();
  if (current >= 0 && Number.isFinite(audio.duration)) { tracks[current].duration = timeString(audio.duration); render(); }
});
audio.addEventListener("play", updatePlayButton); audio.addEventListener("pause", () => { updatePlayButton(); saveState(true) });
audio.addEventListener("waiting", () => { if (current >= 0) setState("LOADING") });
audio.addEventListener("playing", updatePlayButton);
audio.addEventListener("ended", () => { if (repeat === "one") { audio.currentTime = 0; play(); } else next(); });
audio.addEventListener("error", () => {
  if (current < 0 || !audio.getAttribute("src")) return;
  tracks[current].available = false; render(); updatePlayButton(); setState("ERROR");
  say(`Couldn't load "${tracks[current].title}". Check that ${tracks[current].src.startsWith("blob:") ? "the file is a valid audio file" : tracks[current].src + " exists"}.`);
});
window.addEventListener("pagehide", () => saveState(true));

/* keyboard shortcuts: Space play/pause, ← → seek 5s, N next, P previous, M mute */
document.addEventListener("keydown", event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const tag = event.target.tagName;
  if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(tag) || event.target.getAttribute("role") === "button") return;
  const k = event.key.toLowerCase();
  if (event.key === " ") { event.preventDefault(); togglePlay(); }
  else if (event.key === "ArrowRight") skip(5);
  else if (event.key === "ArrowLeft") skip(-5);
  else if (k === "m") toggleMute();
  else if (k === "n") next();
  else if (k === "p") previous();
});

/* media keys / lock-screen controls */
if ("mediaSession" in navigator) {
  const handlers = {
    play: () => play(), pause: () => pause(), previoustrack: previous, nexttrack: next,
    seekbackward: () => skip(-10), seekforward: () => skip(10),
    seekto: d => { if (Number.isFinite(d.seekTime)) audio.currentTime = d.seekTime }
  };
  Object.entries(handlers).forEach(([a, h]) => { try { navigator.mediaSession.setActionHandler(a, h) } catch { } });
}

/* ---------- start ---------- */
const savedVol = Number(store.get("sonicwave-volume", .8));
volume.value = String(Number.isFinite(savedVol) ? Math.min(1, Math.max(0, savedVol)) : .8);
audio.volume = Number(volume.value); lastVolume = audio.volume || .8;
applyTheme(root.getAttribute("data-theme") === "light" ? "light" : "dark");
paintVolume();

const saved = store.get("sonicwave-state", null);
if (saved) {
  setShuffle(Boolean(saved.shuffle));
  setRepeat(["off", "all", "one"].includes(saved.repeat) ? saved.repeat : "off");
  setSpeed(Number(saved.speed));
}
setState("READY"); render(); updatePlayButton(); probeLibrary();
vizRaf = requestAnimationFrame(drawVisualizer);
document.addEventListener("visibilitychange", () => { if (!document.hidden && !vizRaf) vizRaf = requestAnimationFrame(drawVisualizer); });

if (saved && saved.id) {
  const i = indexOfId(saved.id);
  if (i >= 0) { pendingSeek = saved.time > 2 ? saved.time : null; load(i, false); say(`Welcome back. Press play to continue "${tracks[i].title}".`); }
}
