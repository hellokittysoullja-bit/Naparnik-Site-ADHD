// Компактная база для сайта, бота и телефона: lib/ai/agents/base-pack.ts из читаемых исходников базы (31.12).
// Запуск: node scripts/build-base.mjs — после любой правки планов, минут, синонимов или форм глаголов (сам запускается в prebuild
// и pnpm check). Как лежит и зачем — lib/ai/agents/pack.ts; что собрано из нынешних исходников, сверяет tests/unit/base-pack.test.ts
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "rolldown";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** строки рамок: лежат в файле номерами слов, как и планы (frame-store.ts) */
const FRAMES = ["rows-f", "home", "life", "any", "more", "new", "rows-a", "rows-b", "rows-c", "rows-d", "rows-e"].map((f) => `frames-${f}`);
const SOURCES = ["breakdown-goblin", "breakdown-minutes", "breakdown-aliases", "breakdown-verb-forms", "pack", ...FRAMES].map((f) => `lib/ai/agents/${f}.ts`).concat("lib/templates.ts", "scripts/build-base.entry.ts");

export const sourcesHash = () => {
  const h = createHash("sha256");
  for (const f of SOURCES) h.update(fs.readFileSync(path.join(root, f)));
  return h.digest("hex").slice(0, 16);
};

export async function buildBase() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "base-"));
  try {
    const file = path.join(dir, "pack.mjs");
    await build({
      input: path.join(root, "scripts/build-base.entry.ts"),
      platform: "node",
      resolve: { alias: { "@": root } },
      logLevel: "silent",
      output: { file, format: "esm", codeSplitting: false },
    });
    const { pack, packFrames } = await import(pathToFileURL(file).href);
    return { "base-pack": pack().replace("'HASH'", `'${sourcesHash()}'`), "frames-pack": packFrames() };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const [name, text] of Object.entries(await buildBase())) {
    const out = path.join(root, `lib/ai/agents/${name}.ts`);
    if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== text) fs.writeFileSync(out, text);
    console.log(`${name} ok: ${Math.round(Buffer.byteLength(text) / 1024)} КБ`);
  }
}
