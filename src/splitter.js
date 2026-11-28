// Moteur de découpe : ffmpeg compilé en WebAssembly, exécuté dans un Web Worker.
// Aucune vidéo ne quitte l'appareil.
import { FFmpeg, FFFSType } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import { parseDuration, planParts } from "./plan.js";

const IN_DIR = "/entree";

export class Splitter {
  constructor() {
    this.ffmpeg = new FFmpeg();
    this.log = "";
    this.onProgress = null; // (fraction 0..1) => void
    this.ffmpeg.on("log", ({ message }) => {
      this.log += message + "\n";
    });
    this.ffmpeg.on("progress", ({ progress }) => {
      if (this.onProgress && progress >= 0 && progress <= 1) this.onProgress(progress);
    });
  }

  async load() {
    if (this.ffmpeg.loaded) return;
    await this.ffmpeg.load({ coreURL, wasmURL });
  }

  /** Monte le fichier sans le copier en mémoire (WORKERFS) et renvoie sa durée. */
  async open(file) {
    await this.load();
    await this.close();
    await this.ffmpeg.createDir(IN_DIR);
    await this.ffmpeg.mount(FFFSType.WORKERFS, { files: [file] }, IN_DIR);
    this.input = `${IN_DIR}/${file.name}`;
    this.log = "";
    await this.ffmpeg.exec(["-hide_banner", "-i", this.input]); // échoue (pas de sortie) mais affiche la durée
    const duration = parseDuration(this.log);
    if (!duration) throw new Error("Ce fichier n'est pas une vidéo lisible. Essayez un fichier MP4 ou MOV.");
    this.hasAudio = /Stream #.*Audio:/.test(this.log);
    return duration;
  }

  async close() {
    if (!this.input) return;
    try {
      await this.ffmpeg.unmount(IN_DIR);
      await this.ffmpeg.deleteDir(IN_DIR);
    } catch {
      /* déjà démonté */
    }
    this.input = null;
  }

  /**
   * Découpe la vidéo ouverte.
   * mode "precis" : réencode chaque partie (coupes exactes, ≤ maxLen garanti, plus lent).
   * mode "rapide" : copie sans réencodage (quelques secondes), coupes sur les images clés.
   * @param {(info:{done:number,total:number,fraction:number}) => void} onStep
   * @returns {Promise<{name:string,blob:Blob,duration:number}[]>}
   */
  async split({ duration, maxLen, equal, mode, baseName, onStep }) {
    if (mode === "rapide") return this.#splitCopy({ duration, maxLen, equal, baseName, onStep });
    return this.#splitEncode({ duration, maxLen, equal, baseName, onStep });
  }

  async #splitEncode({ duration, maxLen, equal, baseName, onStep }) {
    const parts = planParts(duration, maxLen, equal);
    const out = [];
    for (const p of parts) {
      const name = partName(baseName, p.index, parts.length);
      this.onProgress = (f) => onStep({ done: p.index, total: parts.length, fraction: (p.index + f) / parts.length });
      onStep({ done: p.index, total: parts.length, fraction: p.index / parts.length });
      const args = [
        "-hide_banner", "-ss", String(p.start), "-i", this.input, "-t", String(p.duration),
        "-map", "0:v:0", "-map", "0:a:0?",
        // Plus grand côté limité à 1280 px : WhatsApp réduit de toute façon, et l'encodage est bien plus rapide.
        "-vf", "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',setsar=1",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart", name,
      ];
      const code = await this.ffmpeg.exec(args);
      if (code !== 0) throw new Error(`L'encodage de la partie ${p.index + 1} a échoué.`);
      out.push(await this.#take(name, p.duration));
    }
    this.onProgress = null;
    onStep({ done: parts.length, total: parts.length, fraction: 1 });
    return out;
  }

  async #splitCopy({ duration, maxLen, equal, baseName, onStep }) {
    // Sans réencodage, ffmpeg ne peut couper que sur une image clé, souvent un peu après le point demandé.
    // On vise 2 s de moins que la limite pour rester dessous.
    const target = Math.max(1, maxLen - 2);
    const parts = planParts(duration, target, equal);
    const times = parts.slice(1).map((p) => p.start.toFixed(3)).join(",");
    const pattern = `${baseName}_partie_%02d.mp4`;
    this.onProgress = (f) => onStep({ done: 0, total: parts.length, fraction: f });
    onStep({ done: 0, total: parts.length, fraction: 0 });
    const args = [
      "-hide_banner", "-i", this.input, "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy",
      "-f", "segment", "-reset_timestamps", "1", "-segment_format", "mp4",
      "-segment_format_options", "movflags=+faststart", "-segment_start_number", "1",
    ];
    if (times) args.push("-segment_times", times);
    else args.push("-segment_time", String(duration + 1));
    args.push(pattern);
    const code = await this.ffmpeg.exec(args);
    this.onProgress = null;
    if (code !== 0) throw new Error("La découpe rapide a échoué. Essayez le mode précis.");

    const names = (await this.ffmpeg.listDir("/"))
      .filter((e) => !e.isDir && e.name.startsWith(`${baseName}_partie_`) && e.name.endsWith(".mp4"))
      .map((e) => e.name)
      .sort();
    const out = [];
    for (const name of names) {
      this.log = "";
      await this.ffmpeg.exec(["-hide_banner", "-i", name]);
      out.push(await this.#take(name, parseDuration(this.log) ?? 0));
    }
    // Renommer « _01 » en « _1sur3 » pour que l'ordre soit clair dans WhatsApp.
    out.forEach((p, i) => (p.name = partName(baseName, i, out.length)));
    onStep({ done: out.length, total: out.length, fraction: 1 });
    return out;
  }

  async #take(name, duration) {
    const data = await this.ffmpeg.readFile(name);
    await this.ffmpeg.deleteFile(name);
    return { name, blob: new Blob([data.buffer], { type: "video/mp4" }), duration };
  }
}

function partName(base, index, total) {
  return `${base}_${index + 1}sur${total}.mp4`;
}
