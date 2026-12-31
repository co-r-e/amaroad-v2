import { AsyncLocalStorage } from 'node:async_hooks'
import { z } from 'zod'
import { validation } from '../shared/schema.ts'

// Each browser chooses independently. Never change the global Zod locale.
export const requestLanguage = new AsyncLocalStorage<'ja' | 'en'>()
export const language = () => requestLanguage.getStore() ?? 'en'
const japanese = { error: z.locales.ja().localeError }
export const parseOptions = () => (language() === 'ja' ? japanese : undefined)

const translated: typeof validation = {
  color: '色は #RGB / #RRGGBB / #RRGGBBAA で指定してください',
  image: 'assets/ 内の画像を指定してください',
  motion: '登録済みの .motion 素材を指定してください',
  title: 'タイトルを入力してください',
  unicode: 'タイトルに不正なUnicodeが含まれています',
  slideId: 'スライドIDの重複',
  layerId: '要素IDの重複',
  final: '最後の段階ではスライド本来の配置と静止画を使います',
  intermediate: 'モーションの途中の段階には静止画が必要です',
  empty: 'この段階で表示する要素がありません',
  camera: '3Dの段階表示にはカメラ付きGLBが必要です',
  unknownLayer: '存在しないレイヤーです',
  duplicate: '段階表示の要素が重複しています',
}
const validationJa = new Map(
  Object.entries(validation).map(([key, value]) => [value, translated[key as keyof typeof translated]]),
)
export function validationMessage(text: string) {
  if (language() === 'en') return text
  // Custom checks take precedence over Zod's locale. Preserve any layer name.
  const [prefix] = text.split(' — ', 1)
  return (validationJa.get(prefix) ?? prefix) + text.slice(prefix.length)
}

const en = {
  invalidId: 'Use lowercase letters, numbers, hyphens and underscores for the ID.',
  symlink: 'Symbolic links are not allowed.',
  assetPath: 'Unsupported asset path',
  noAsset: 'Asset not found',
  regular: 'Expected a regular file',
  invalidJson: 'Check the JSON syntax.',
  noteConflict: 'Speaker notes were updated elsewhere. Copy your edits and reopen the note.',
  noNote: 'No note to add',
  wrongNote: 'The note does not match the one being edited.',
  conflict: 'The deck was updated elsewhere. Reload it and try again.',
  duplicate: 'A deck with this ID already exists.',
  linked: 'Cannot duplicate linked assets',
  restoreId: 'Invalid restore key',
  unlisted: 'Asset not referenced by this deck',
  changed: 'Asset changed during preparation. Try again.',
  forbidden: 'Invalid request',
  oversize: 'Request too large',
  sameOrigin: 'Use the same local app for this request.',
  fileMissing: 'File not found',
  unsupported: 'Unsupported asset',
  stale: 'The deck was updated. Reload it and try again.',
  printing: 'Another PDF export is in progress.',
  preparing: 'Preparing the presentation window',
  unknown: 'Unknown operation',
  ended: 'Presentation ended',
  cursor: 'Slide or step out of range',
  canceled: 'PDF export canceled',
  expired: 'This presentation has ended.',
  pageCount: 'PDF page count mismatch',
  chrome:
    'Could not start Chrome. Run pnpm exec playwright install chromium if no supported browser is installed.',
  fullscreen: 'Could not verify fullscreen presentation.',
  render: 'Could not open the export page.',
  noSlides: 'No slides to export',
  alreadySharing: 'Stop the current share first.',
  shareChanged: 'Sharing status changed. Check it again.',
  port: 'Could not determine the sharing port.',
  viewer: 'Could not build the shared viewer.',

  missingSlide: (n: number) => `Note ${n} references an unknown slide ID.`,
  invalidStep: (n: number, count: number) => `Note ${n} needs a step between 1 and ${count}.`,
  missingDeck: (id: string) => `Could not find ${id}/deck.json`,
  missingAsset: (n: number) => `Slide ${n} is missing an asset`,
  unreadable: (n: number) => `Cannot read asset on slide ${n}`,
}
const ja: typeof en = {
  invalidId: 'ID は半角小文字・数字・ハイフン・アンダースコアで指定してください',
  symlink: 'シンボリックリンクは使用できません',
  assetPath: '未対応の素材パスです',
  noAsset: '素材がありません',
  regular: '通常のファイルを指定してください',
  invalidJson: 'JSONの書式を確認してください',
  noteConflict: '別の場所で講師メモが更新されました。入力内容を控え、開き直してください。',
  noNote: '追加するメモがありません',
  wrongNote: '編集するメモが一致しません',
  conflict: '別の場所で更新されています。読み直してください',
  duplicate: '同じIDの資料が既にあります',
  linked: 'リンクされた素材は複製できません',
  restoreId: '復元用のIDが正しくありません',
  unlisted: '資料に含まれていない素材です',
  changed: '準備中に素材が変更されました。再度お試しください',
  forbidden: '不正なリクエストです',
  oversize: 'リクエストが大きすぎます',
  sameOrigin: '同じローカルアプリから操作してください',
  fileMissing: 'ファイルが見つかりません',
  unsupported: '未対応の素材です',
  stale: '資料が更新されました。読み直してください',
  printing: '別のPDFを書き出しています',
  preparing: '投影画面を準備しています',
  unknown: '不明な操作です',
  ended: '投影は終了しました',
  cursor: 'ページ番号または表示段階が範囲外です',
  canceled: 'PDF出力が中止されました',
  expired: 'この投影は終了しました',
  pageCount: 'PDF のページ数が一致しません',
  chrome:
    'Chrome を起動できません。未導入の場合は pnpm exec playwright install chromium を実行してください。',
  fullscreen: '投影ウィンドウの全画面表示を確認できません',
  render: '書き出し画面を開けません',
  noSlides: 'スライドがありません',
  alreadySharing: 'すでに共有中です。先に共有を停止してください。',
  shareChanged: '共有状態が変わりました。もう一度確認してください。',
  port: '共有用ポートを確認できません',
  viewer: '共有画面を作成できません',

  missingSlide: (n) => `${n}件目のスライドIDが見つかりません`,
  invalidStep: (n, count) => `${n}件目の段階は1〜${count}を指定してください`,
  missingDeck: (id) => `${id} の deck.json が見つかりません`,
  missingAsset: (n) => `${n} 枚目の素材が見つかりません`,
  unreadable: (n) => `${n} 枚目の素材を読み込めません`,
}
export const messages = () => (language() === 'ja' ? ja : en)
