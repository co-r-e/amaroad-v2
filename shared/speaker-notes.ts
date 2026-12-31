import { z } from 'zod'
import type { DocumentData } from './schema.ts'

// Private, optional sidecar. It is never part of a deck or an export job.
const note = z.strictObject({
  slideId: z.string().min(1).max(128),
  step: z.number().int().positive().optional(),
  title: z.string().trim().min(1).max(300).optional(),
  text: z.string().trim().min(1).max(20000),
})
export const speakerNotesSchema = z.array(note)
export const noteChangeSchema = z.strictObject({
  revision: z.string().min(1),
  notesRevision: z.string(),
  index: z.number().int().nonnegative().optional(),
  note: note.nullable(),
})
export type NoteChange = z.infer<typeof noteChangeSchema>
export type SpeakerNote = z.infer<typeof speakerNotesSchema>[number]
export type NoteState = { speakerNotes?: SpeakerNote[]; notesRevision?: string }
export type PlayerDocument = DocumentData & NoteState & { notesError?: string }
