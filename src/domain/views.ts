import type { ProjectDocument } from './project'
import type { LayerId } from './scene'

export interface ViewPreset {
  id: string
  name: string
  layers: Partial<Record<LayerId, boolean>>
  groups: Record<string, boolean>
  objects: Record<string, boolean>
  annotations: Record<string, boolean>
  backdrop?: boolean
}

export function captureView(project: ProjectDocument, name: string): ViewPreset {
  return { id: crypto.randomUUID(), name: name.trim(),
    layers: Object.fromEntries(project.layers.map(l => [l.id, l.visible])),
    groups: Object.fromEntries(project.groups.map(g => [g.id, g.visible])),
    objects: Object.fromEntries(project.shapes.map(s => [s.id, s.visible !== false])),
    annotations: Object.fromEntries(project.annotations.map(a => [a.id, a.visible !== false])),
    ...(project.backdrop ? { backdrop: project.backdrop.visible } : {}),
  }
}

export function applyView(project: ProjectDocument, preset: ViewPreset): ProjectDocument {
  return { ...project,
    layers: project.layers.map(l => ({ ...l, visible: preset.layers[l.id] ?? l.visible })),
    groups: project.groups.map(g => ({ ...g, visible: preset.groups[g.id] ?? g.visible })),
    shapes: project.shapes.map(s => ({ ...s, visible: preset.objects[s.id] ?? s.visible })),
    annotations: project.annotations.map(a => ({ ...a, visible: preset.annotations[a.id] ?? a.visible })),
    ...(project.backdrop && preset.backdrop !== undefined ? { backdrop: { ...project.backdrop, visible: preset.backdrop } } : {}),
  }
}
