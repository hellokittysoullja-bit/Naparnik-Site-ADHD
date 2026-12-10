/** Книга кота: текст из content/cat/library/*.md, нарезанный на отрывки scripts/build-cat.mjs */
export type Book = {
  /** имя файла без .md */
  readonly id: string
  readonly title: string
  readonly author: string
  /** отрывки по ~700 знаков, целыми абзацами */
  readonly chunks: readonly string[]
}

export type Passage = { readonly book: Book; readonly chunk: number; readonly text: string; readonly score: number }
