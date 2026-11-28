import { Splitter } from "./splitter.js";
import { baseName, formatSize, formatTime, planParts, WHATSAPP_STATUS_MAX } from "./plan.js";

const $ = (id) => document.getElementById(id);
const splitter = new Splitter();
const state = { file: null, duration: 0, results: [], urls: [] };

// Charger ffmpeg dès l'ouverture : ~30 Mo, mis en cache par le navigateur ensuite.
const ready = splitter.load().catch((e) => {
  showFileError("Impossible de charger le moteur vidéo. Vérifiez votre connexion puis rechargez la page.");
  throw e;
});

// ---------- 1. Fichier ----------
$("file").addEventListener("change", (e) => {
  const f = e.target.files?.[0];
  if (f) pickFile(f);
});
const drop = $("drop");
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  drop.classList.remove("over");
  const f = e.dataTransfer?.files?.[0];
  if (f) pickFile(f);
});
$("change").addEventListener("click", () => $("file").click());

async function pickFile(file) {
  hideFileError();
  if (file.type && !file.type.startsWith("video/")) {
    showFileError("Ce fichier n'est pas une vidéo. Choisissez un fichier MP4, MOV ou WebM.");
    return;
  }
  setSettingsEnabled(false);
  $("plan-text").textContent = "Lecture de la vidéo…";
  try {
    await ready;
    const duration = await splitter.open(file);
    state.file = file;
    state.duration = duration;
    const v = $("source-video");
    if (v.dataset.url) URL.revokeObjectURL(v.dataset.url);
    v.dataset.url = URL.createObjectURL(file);
    v.src = v.dataset.url + "#t=0.5";
    $("source-name").textContent = file.name;
    $("source-meta").textContent = `${formatTime(duration)} · ${formatSize(file.size)}`;
    $("source").hidden = false;
    drop.hidden = true;
    setSettingsEnabled(true);
    updatePlan();
  } catch (e) {
    console.error(e);
    showFileError(e.message || "Impossible de lire cette vidéo.");
    $("plan-text").textContent = "Choisissez une vidéo pour voir les parties.";
  }
}

function showFileError(msg) { $("file-error").textContent = msg; $("file-error").hidden = false; }
function hideFileError() { $("file-error").hidden = true; }
function setSettingsEnabled(on) {
  $("step-settings").setAttribute("aria-disabled", String(!on));
  $("go").disabled = !on;
}

// ---------- 2. Réglages ----------
function maxLen() {
  const v = document.querySelector('input[name="len"]:checked').value;
  if (v !== "custom") return Number(v);
  const n = Math.round(Number($("custom-len").value));
  return Number.isFinite(n) && n >= 3 ? n : null;
}
const mode = () => document.querySelector('input[name="mode"]:checked').value;

document.querySelectorAll('input[name="len"]').forEach((r) =>
  r.addEventListener("change", () => {
    $("custom-wrap").hidden = r.value !== "custom" || !r.checked;
    if (r.value === "custom" && r.checked) $("custom-len").focus();
    updatePlan();
  }),
);
$("custom-len").addEventListener("input", updatePlan);
$("equal").addEventListener("change", updatePlan);
document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener("change", updatePlan));

function updatePlan() {
  const bar = $("statusbar");
  bar.replaceChildren();
  const len = maxLen();
  const equal = $("equal").checked;
  $("equal-hint").textContent = equal
    ? "Exemple : 2 min 30 → 3 parties de 50 s."
    : "Exemple : 2 min 30 → 60 s + 60 s + 30 s.";
  if (!state.duration) return;
  if (!len) {
    $("plan-text").textContent = "Indiquez une durée d'au moins 3 secondes.";
    $("go").disabled = true;
    return;
  }
  $("go").disabled = false;
  // En mode rapide, on vise 2 s sous la limite (voir splitter.js).
  const target = mode() === "rapide" ? Math.max(1, len - 2) : len;
  const parts = planParts(state.duration, target, equal);
  for (const p of parts) {
    const i = document.createElement("i");
    i.style.flex = String(p.duration);
    bar.append(i);
  }
  const lens = [...new Set(parts.map((p) => formatTime(p.duration)))];
  const n = parts.length;
  let text = n === 1
    ? `La vidéo tient en un seul statut (${formatTime(state.duration)}).`
    : `${n} statuts : ${equal || lens.length === 1 ? `${n} × ${lens[0]}` : parts.map((p) => formatTime(p.duration)).join(" + ")}`;
  if (mode() === "rapide" && n > 1) text += " environ";
  if (len > WHATSAPP_STATUS_MAX) text += ` · au-delà de ${WHATSAPP_STATUS_MAX} s, WhatsApp coupera la fin de chaque partie.`;
  $("plan-text").textContent = text;
}
updatePlan();

// ---------- 3. Découpe ----------
$("go").addEventListener("click", async () => {
  const len = maxLen();
  if (!state.file || !len) return;
  clearResults();
  $("step-settings").setAttribute("aria-disabled", "true");
  $("step-file").setAttribute("aria-disabled", "true");
  $("step-progress").hidden = false;
  $("step-results").hidden = true;
  $("progress-title").textContent = "Découpe en cours…";
  $("bar").style.width = "0%";
  $("step-progress").scrollIntoView({ behavior: "smooth", block: "start" });
  let wakeLock = null;
  try {
    wakeLock = await navigator.wakeLock?.request("screen");
  } catch { /* facultatif */ }

  try {
    const results = await splitter.split({
      duration: state.duration,
      maxLen: len,
      equal: $("equal").checked,
      mode: mode(),
      baseName: baseName(state.file.name),
      onStep: ({ done, total, fraction }) => {
        $("bar").style.width = `${Math.round(fraction * 100)}%`;
        $("progress-title").textContent = mode() === "rapide"
          ? `Découpe rapide… ${Math.round(fraction * 100)} %`
          : `Partie ${Math.min(done + 1, total)} sur ${total}… ${Math.round(fraction * 100)} %`;
      },
    });
    showResults(results, len);
  } catch (e) {
    console.error(e);
    $("progress-title").textContent = "La découpe a échoué";
    $("progress-hint").textContent = e.message || "Erreur inconnue. Essayez l'autre méthode.";
  } finally {
    wakeLock?.release?.().catch(() => {});
    $("step-settings").setAttribute("aria-disabled", "false");
    $("step-file").setAttribute("aria-disabled", "false");
  }
});

function clearResults() {
  state.urls.forEach((u) => URL.revokeObjectURL(u));
  state.urls = [];
  state.results = [];
  $("parts").replaceChildren();
  $("progress-hint").textContent = "Gardez cette page ouverte pendant la découpe.";
}

function toFile(r) {
  return new File([r.blob], r.name, { type: "video/mp4" });
}
function canShare(files) {
  try {
    return !!navigator.canShare?.({ files });
  } catch {
    return false;
  }
}

function showResults(results, len) {
  state.results = results;
  $("step-progress").hidden = true;
  $("step-results").hidden = false;
  const list = $("parts");
  results.forEach((r, i) => {
    const url = URL.createObjectURL(r.blob);
    state.urls.push(url);
    const li = document.createElement("li");
    li.className = "part";
    li.innerHTML = `
      <video playsinline muted preload="metadata"></video>
      <div class="part-body">
        <span class="part-title">Partie ${i + 1} sur ${results.length}</span>
        <span class="part-meta"></span>
        <div class="part-actions"></div>
      </div>`;
    const video = li.querySelector("video");
    video.src = url + "#t=0.5";
    video.controls = false;
    video.addEventListener("click", () => (video.controls = true));
    const meta = li.querySelector(".part-meta");
    meta.textContent = `${formatTime(r.duration)} · ${formatSize(r.blob.size)} · ${r.name}`;
    if (r.duration > len + 0.05) {
      const w = document.createElement("span");
      w.className = "warn";
      w.textContent = ` · dépasse ${len} s : refaites en méthode précise`;
      meta.append(w);
    }
    const actions = li.querySelector(".part-actions");
    const file = toFile(r);
    if (canShare([file])) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "share";
      b.textContent = "Partager";
      b.addEventListener("click", () => share([file]));
      actions.append(b);
    }
    const a = document.createElement("a");
    a.href = url;
    a.download = r.name;
    a.textContent = "Télécharger";
    actions.append(a);
    list.append(li);
  });
  const all = results.map(toFile);
  $("share-all-wrap").hidden = !(results.length > 1 && canShare(all));
  $("step-results").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function share(files) {
  try {
    await navigator.share({ files, title: "Statut" });
  } catch (e) {
    if (e?.name !== "AbortError") alert("Le partage a échoué. Téléchargez les parties puis publiez-les depuis WhatsApp.");
  }
}
$("share-all").addEventListener("click", () => share(state.results.map(toFile)));

$("restart").addEventListener("click", async () => {
  clearResults();
  await splitter.close();
  state.file = null;
  state.duration = 0;
  $("file").value = "";
  $("source").hidden = true;
  drop.hidden = false;
  $("step-results").hidden = true;
  setSettingsEnabled(false);
  $("plan-text").textContent = "Choisissez une vidéo pour voir les parties.";
  updatePlan();
  window.scrollTo({ top: 0, behavior: "smooth" });
});
