// Calcul des parties, indépendant de ffmpeg (testé dans tests/plan.test.js).

/** Durée maximale d'une vidéo de statut WhatsApp, en secondes. */
export const WHATSAPP_STATUS_MAX = 60;

/**
 * Découpe [0, duration] en parties d'au plus `maxLen` secondes.
 * - equal = true : toutes les parties ont la même durée (150 s → 3 × 50 s).
 * - equal = false : parties pleines, la dernière reçoit le reste (150 s → 60 + 60 + 30).
 * Aucune partie ne dépasse maxLen. En parties pleines, un reste de moins d'une seconde est équilibré
 * avec l'avant-dernière partie (120,3 s → 60 + 59,3 + 1).
 * @returns {{index:number,start:number,duration:number}[]}
 */
export function planParts(duration, maxLen, equal = true) {
  if (!(duration > 0)) throw new Error("Durée de la vidéo inconnue.");
  if (!(maxLen > 0)) throw new Error("La durée par partie doit être positive.");
  const count = Math.max(1, Math.ceil(duration / maxLen - 1e-9));
  const parts = [];
  if (equal) {
    const len = duration / count;
    for (let i = 0; i < count; i++) {
      const start = i * len;
      parts.push({ index: i, start: round3(start), duration: round3(Math.min(len, duration - start)) });
    }
  } else {
    const starts = Array.from({ length: count }, (_, i) => i * maxLen);
    const tail = duration - starts[count - 1];
    if (count > 1 && tail < 1) starts[count - 1] = Math.max(starts[count - 2] + 1, duration - 1);
    starts.forEach((start, i) => {
      const end = i + 1 < count ? starts[i + 1] : duration;
      parts.push({ index: i, start: round3(start), duration: round3(end - start) });
    });
  }
  return parts;
}

/** Lit « Duration: 00:02:30.04 » dans la sortie de ffmpeg. */
export function parseDuration(log) {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** 75.4 → « 1:15 » */
export function formatTime(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** 1536000 → « 1,5 Mo » */
export function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} Mo`;
}

/** « Vacances été.mov » → « Vacances_ete » */
export function baseName(fileName) {
  const stem = fileName.replace(/\.[^.]+$/, "");
  const clean = stem
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return clean || "video";
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}
