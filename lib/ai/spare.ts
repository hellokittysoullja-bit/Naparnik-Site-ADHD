/**
 * Запасная нейросеть: настройки из Vercel (SPARE_AI_URL, SPARE_AI_KEY, SPARE_AI_MODEL, SPARE_AI_NAME). Отдельно от
 * lib/ai/models.ts: имя компании нужно странице политики, а библиотека нейросети ей не нужна
 */
export const spareEnv = () => {
  const { SPARE_AI_URL: url, SPARE_AI_KEY: key, SPARE_AI_MODEL: model } = process.env
  return url && key && model && /^https:\/\//.test(url) ? { url: url.replace(/\/+$/, ''), key, model } : null
}

/** как назвать компанию в политике; null — запасная не подключена */
export const spareName = () => (spareEnv() ? process.env.SPARE_AI_NAME || new URL(spareEnv()!.url).hostname : null)
