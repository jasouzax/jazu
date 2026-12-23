/*
 * One history store and one download store per user data directory.
 *
 * Entities
 *   history_for / downloads_for   return the shared store of a directory, so every window of one computer writes the same file
 *
 * Limits
 *   Two stores on one file would overwrite each other's records, so a directory never gets a second instance.
 *   Keys are resolved paths: a relative and an absolute spelling of one directory share a store.
 */
import * as path from "node:path"
import { History_Store } from "./history.ts"
import { Download_Store } from "./downloads.ts"
import { Extension_Store } from "./extensions.ts"

const histories = new Map<string, History_Store>()
const downloads = new Map<string, Download_Store>()
const extensions = new Map<string, Extension_Store>()

export function history_for(user_data: string): History_Store {
    const key = path.resolve(user_data)
    let store = histories.get(key)
    if (!store) { store = new History_Store(key); histories.set(key, store) }
    return store
}

export function downloads_for(user_data: string): Download_Store {
    const key = path.resolve(user_data)
    let store = downloads.get(key)
    if (!store) { store = new Download_Store(key); downloads.set(key, store) }
    return store
}

export function extensions_for(user_data: string): Extension_Store {
    const key = path.resolve(user_data)
    let store = extensions.get(key)
    if (!store) { store = new Extension_Store(key); extensions.set(key, store) }
    return store
}

// Called after an extension of a directory is enabled, disabled or removed; open windows of that directory catch up
type Extensions_Listener = (user_data: string) => void
const extension_listeners = new Set<Extensions_Listener>()

export function on_extensions_changed(listener: Extensions_Listener): () => void {
    extension_listeners.add(listener)
    return () => { extension_listeners.delete(listener) }
}

export function extensions_changed(user_data: string): void {
    const directory = path.resolve(user_data)
    for (const listener of extension_listeners) listener(directory)
}
