import { Person } from "./types";

/**
 * Facilitators who are not app users (a guest artist, a therapist from outside).
 * They live in their own collection and join the staff list, so they can lead sessions, show on cards,
 * and raise clash warnings like anyone else. Their ids start with "ext_", which keeps them out of push
 * notifications and personal calendar feeds (they have no account to send to).
 */
export const EXT_PREFIX = "ext_";
export const isExternalId = (id: string) => id.startsWith(EXT_PREFIX);
/** The settings document that holds the external facilitators (see facilitators.ts). */
export const FACILITATORS_DOC = "facilitators";

export interface Facilitator {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  programIds?: string[];
  active: boolean;
}

export const newFacilitatorId = () => `${EXT_PREFIX}${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;

/** The staff-list shape of a facilitator. */
export const facilitatorAsPerson = (f: Pick<Facilitator, "id" | "name" | "programIds"> & { active?: boolean }): Person =>
  ({ id: f.id, name: f.name, roles: ["external"], programIds: f.programIds || [], groupIds: [], external: true, ...(f.active === false ? { archived: true } : {}) });

