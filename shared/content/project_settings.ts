/** The owner-editable facts of one <project>. Name, description and date belong to one language;
 * visibility, collaborators and authors apply to every language, so a translation can never expose a private project. */
export const project_visibilities = ["public", "confidential", "private"] as const
export type Project_Visibility = typeof project_visibilities[number]
export type Project_Settings = { name: string, description: string, date: string, visibility: Project_Visibility, collaborators: string[], authors: string[] }
export type Project_Settings_State = Project_Settings & { project: string, revision: string, languages: string[] }
