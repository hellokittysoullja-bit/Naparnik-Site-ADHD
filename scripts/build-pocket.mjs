// База готовых планов для телефона: без сети дело разбивается так же, как с сетью (30.12, владелец).
// Собирает lib/pocket-base.worker.ts со всеми данными в один файл public/pocket/base.js (в git не лежит, запускается в
// prebuild). Версия — хэш содержимого, её подставляет next.config.ts: телефон качает файл один раз и снова — только когда
// изменилась база или код поиска.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "rolldown";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function buildPocket(file = path.join(root, "public/pocket/base.js")) {
  await build({
    input: path.join(root, "lib/pocket-base.worker.ts"),
    platform: "browser",
    resolve: { alias: { "@": root } },
    logLevel: "silent",
    output: { file, format: "iife", name: "pocket", minify: true, codeSplitting: false },
  });
  // серверу сюда нельзя: ключи и модели в телефон не едут
  const alien = fs.readFileSync(file, "utf8").match(/process\.env|API_KEY|["'`]node:/);
  if (alien) throw new Error(`в базе для телефона серверный код: ${alien[0]}`);
  return file;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = await buildPocket();
  console.log(`pocket base ok: ${Math.round(fs.statSync(file).size / 1024)} КБ`);
}
