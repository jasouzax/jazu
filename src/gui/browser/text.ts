export function browser_text(language: string) {
    return language.toLowerCase().startsWith("ja") ? {
        workspace:"ワークスペース",new_window:"新しいブラウザーウィンドウ",media:"カメラまたはマイク",notifications:"通知",clipboard:"クリップボード",permission:(origin:string,label:string)=>`${origin} に${label}の使用を許可しますか？`
    } : {
        workspace:"Workspace",new_window:"New Browser Window",media:"the camera or microphone",notifications:"notifications",clipboard:"the clipboard",permission:(origin:string,label:string)=>`Allow ${origin} to use ${label}?`
    }
}
