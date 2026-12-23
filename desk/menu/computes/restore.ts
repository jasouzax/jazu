/*
 * Restores saved computers one record at a time.
 *
 * Entities
 *   restore_each   runs the restore of every record; a record that fails is reported by name and the records after it still restore
 *
 * Limits
 *   A failed record keeps its entry in the catalog (nothing is deleted here), so it is restored on the next start once its cause is fixed.
 */
export async function restore_each<T extends { id: string, name: string }>(records: T[], restore: (record: T) => Promise<void> | void, report: (message: string, error: unknown) => void): Promise<string[]> {
    const failed: string[] = []
    for (const record of records) {
        try { await restore(record) }
        catch (error) { failed.push(record.id); report(`Could not restore computer ${record.name} (${record.id})`, error) }
    }
    return failed
}
