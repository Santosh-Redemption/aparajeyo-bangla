// What a guest is writing, and how it is sent.
import { checkContact, readContact } from "../contract/contact";
import { CreateCommunityPostInputSchema, CreateCommunityReplyInputSchema } from "../contract/schemas";
import type {
  CommunityErrorCode, CommunityPlaceCard, CreateCommunityPostInput, CreateCommunityReplyInput, UpdateCommunityPostInput,
  UpdateCommunityReplyInput,
} from "../types";
import { STRINGS } from "./i18n";
import { type Draft, readDraft, readName, writeDraft } from "./storage";

export type ItemShape = "post" | "reply";

/** Its `clientId` is sent with every try, so that trying again never makes a second item. */
export const newDraft = (fields: Partial<Draft> = {}): Draft =>
  ({ clientId: crypto.randomUUID(), type: "question", title: "", body: "", name: "", place: null, ...fields });

export const withNewId = (draft: Draft): Draft => ({ ...draft, clientId: crypto.randomUUID() });

/** Without text or a place. The type and the name alone are not worth keeping. */
export const isBlank = ({ title, body, place }: Draft) => !title.trim() && !body.trim() && place === null;

const isPrompt = (title: string, districtName: string) =>
  Object.values(STRINGS).some(({ prompts }) => Object.values(prompts).some((prompt) => prompt(districtName) === title));

/** Fills a new post in. A draft with the guest's own text stays as it is. */
export function startDraft(districtId: string, districtName: string, prompt: Pick<Draft, "type" | "title">): void {
  const draft = readDraft(districtId) ?? newDraft({ name: readName() });
  if (!draft.body.trim() && (!draft.title.trim() || isPrompt(draft.title, districtName))) writeDraft({ ...draft, ...prompt }, districtId);
}

/** The fields that a post and a reply share. Blank ones are left out. */
const sharedInput = ({ clientId, name, place }: Draft, isAcknowledged: boolean) => ({
  client_id: clientId,
  ...(name.trim() ? { author_name: name.trim() } : {}),
  ...(place ? { place_id: place.id } : {}),
  ...(isAcknowledged ? { contact_ack: true } : {}),
});

export const toPostInput = (draft: Draft, districtId: string, isAcknowledged: boolean): CreateCommunityPostInput => ({
  ...sharedInput(draft, isAcknowledged),
  district_id: districtId,
  type: draft.type,
  title: draft.title.trim(),
  ...(draft.body.trim() ? { body: draft.body.trim() } : {}),
});

export const toReplyInput = (draft: Draft, isAcknowledged: boolean): CreateCommunityReplyInput =>
  ({ ...sharedInput(draft, isAcknowledged), body: draft.body.trim() });

/**
 * An edit sends every text, and null for one that is now blank. The tag goes along only when it changed: a tag
 * on a place that is hidden now looks like none, and must not be removed by accident.
 */
const sharedEdit = ({ name, place }: Draft, before: CommunityPlaceCard | null, isAcknowledged: boolean) => ({
  author_name: name.trim() || null,
  ...(place?.id === before?.id ? {} : { place_id: place?.id ?? null }),
  ...(isAcknowledged ? { contact_ack: true } : {}),
});

export const toPostEdit = (draft: Draft, before: CommunityPlaceCard | null, isAcknowledged: boolean): UpdateCommunityPostInput =>
  ({ title: draft.title.trim(), body: draft.body.trim() || null, ...sharedEdit(draft, before, isAcknowledged) });

export const toReplyEdit = (draft: Draft, before: CommunityPlaceCard | null, isAcknowledged: boolean): UpdateCommunityReplyInput =>
  ({ body: draft.body.trim(), ...sharedEdit(draft, before, isAcknowledged) });

export type DraftField = "title" | "body" | "name";

export interface DraftCheck {
  /** Why the API would refuse this text, found before it is sent. Null: nothing to see here. */
  problem: CommunityErrorCode | null;
  /** The same, field by field. */
  fields: Partial<Record<DraftField, CommunityErrorCode>>;
  hasContactDetails: boolean;
}

/** The field with the link or the number. Else it is the text: a title and a name may hold neither. */
function contactField(problem: CommunityErrorCode, title: string, name: string): DraftField {
  const holds = (text: string) => {
    const { link, phone } = readContact(text);
    return problem === "COMMUNITY_LINK_NOT_ALLOWED" ? link !== "none" : phone;
  };
  return holds(title) ? "title" : holds(name) ? "name" : "body";
}

/** The API's own rules for lengths, links and phone numbers. */
export function checkDraft(shape: ItemShape, draft: Draft, districtId: string): DraftCheck {
  const isPost = shape === "post";
  const texts = { title: isPost ? draft.title : null, body: draft.body, authorName: draft.name };
  const contact = checkContact(isPost ? draft.type : "reply", texts, true);
  if (contact.problem !== null) {
    const field = contactField(contact.problem, texts.title ?? "", draft.name);
    return { problem: contact.problem, fields: { [field]: contact.problem }, hasContactDetails: false };
  }
  const { error } = isPost
    ? CreateCommunityPostInputSchema.safeParse(toPostInput(draft, districtId, false))
    : CreateCommunityReplyInputSchema.safeParse(toReplyInput(draft, false));
  const names: Partial<Record<PropertyKey, DraftField>> = { title: "title", body: "body", author_name: "name" };
  const fields: DraftCheck["fields"] = {};
  for (const issue of error?.issues ?? []) {
    const field = names[issue.path[0]!];
    if (field) fields[field] = "INVALID_COMMUNITY_INPUT";
  }
  return { problem: error ? "INVALID_COMMUNITY_INPUT" : null, fields, hasContactDetails: contact.hasContactDetails };
}
