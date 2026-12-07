import { refreshAnchors } from '../domain/annotations'
import type { ProjectDocument } from '../domain/project'

export interface ProjectHistory {
  readonly past: readonly ProjectDocument[]
  readonly present: ProjectDocument
  readonly future: readonly ProjectDocument[]
}

export function startHistory(present: ProjectDocument): ProjectHistory {
  return { past: [], present, future: [] }
}

export function commit(history: ProjectHistory, present: ProjectDocument): ProjectHistory {
  if (present === history.present) return history
  return { past: [...history.past, history.present], present: refreshAnchors(present), future: [] }
}

export function undo(history: ProjectHistory): ProjectHistory {
  const present = history.past.at(-1)
  if (!present) return history
  return {
    past: history.past.slice(0, -1), present, future: [history.present, ...history.future],
  }
}

export function redo(history: ProjectHistory): ProjectHistory {
  const present = history.future[0]
  if (!present) return history
  return {
    past: [...history.past, history.present], present, future: history.future.slice(1),
  }
}
