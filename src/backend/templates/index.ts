import type { GenreTemplate } from '../types.js';
import { GameError } from '../types.js';
import {
  BUILTIN_TEMPLATES,
  createCustomTemplate,
  FANTASY_TEMPLATE,
  SCIFI_TEMPLATE,
  SPY_TEMPLATE,
  validateTemplateShape,
  WWII_TEMPLATE,
} from './builtins.js';

const extraTemplates = new Map<string, GenreTemplate>();

export function listTemplates(): GenreTemplate[] {
  return [...BUILTIN_TEMPLATES, ...extraTemplates.values()].map(cloneTemplate);
}

export function getTemplate(id: string): GenreTemplate {
  const found =
    BUILTIN_TEMPLATES.find((t) => t.id === id) ?? extraTemplates.get(id);
  if (!found) {
    throw new GameError('ENTITY_NOT_FOUND', `Unknown genre template: ${id}`, {
      templateId: id,
    }, 404);
  }
  return cloneTemplate(found);
}

export function hasTemplate(id: string): boolean {
  return BUILTIN_TEMPLATES.some((t) => t.id === id) || extraTemplates.has(id);
}

/** Register a custom (or loaded-from-DB) template in the in-memory catalog. */
export function registerTemplate(template: GenreTemplate): GenreTemplate {
  validateTemplateShape(template);
  if (BUILTIN_TEMPLATES.some((t) => t.id === template.id)) {
    throw new GameError(
      'VALIDATION_FAILED',
      `Cannot overwrite built-in template '${template.id}'`,
    );
  }
  extraTemplates.set(template.id, cloneTemplate(template));
  return getTemplate(template.id);
}

export function unregisterTemplate(id: string): void {
  extraTemplates.delete(id);
}

export function clearCustomTemplates(): void {
  extraTemplates.clear();
}

export function cloneTemplate(template: GenreTemplate): GenreTemplate {
  return structuredClone(template);
}

export {
  BUILTIN_TEMPLATES,
  createCustomTemplate,
  FANTASY_TEMPLATE,
  SCIFI_TEMPLATE,
  SPY_TEMPLATE,
  validateTemplateShape,
  WWII_TEMPLATE,
};
