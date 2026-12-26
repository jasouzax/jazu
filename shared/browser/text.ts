/* Internal browser pages share their English/Japanese labels across native windows and the desk. */
export function browser_page_text(language: string) {
    return language.toLowerCase().startsWith("ja") ? {
        index: "ブラウザーページ", history: "履歴", downloads: "ダウンロード", extensions: "拡張機能",
        loading: "読み込み中…", unavailable: "このページには、このコンピューターのブラウザーへの接続が必要です。",
        forbidden: "このコンピューターのブラウザーページを表示する権限がありません。", failed: "記録を読み込めませんでした。",
        empty: "記録はありません。", search: "履歴を検索", open: "開く", remove: "削除", enabled: "有効",
        clear: "履歴をすべて削除", confirm_clear: "このコンピューターの閲覧履歴をすべて削除しますか？", install: "展開済み拡張機能を読み込む",
        extension_note: "Electron が対応する拡張機能 API のみ利用できます。Chrome のすべての拡張機能に対応するわけではありません。",
    } : {
        index: "Browser pages", history: "History", downloads: "Downloads", extensions: "Extensions",
        loading: "Loading…", unavailable: "This page needs a connection to the computer's browser.",
        forbidden: "You cannot see this computer's browser pages.", failed: "The records could not be loaded.",
        empty: "No records yet.", search: "Search history", open: "Open", remove: "Remove", enabled: "Enabled",
        clear: "Clear browsing history", confirm_clear: "Clear all browsing history for this computer?", install: "Load unpacked extension",
        extension_note: "Extensions can use the APIs supported by Electron. Some Chrome extensions are incompatible.",
    }
}
