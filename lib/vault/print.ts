import { fingerprint } from '../tg-cloud'

/** Отпечаток значения и его длина — одинаково на устройстве и в сейфе: по длине сейф считает свой размер */
export const vaultPrint = (value: string) => `${fingerprint(value)}.${value.length}`
