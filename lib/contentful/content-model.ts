import type { ContentFields } from "contentful-management";
import { PAGE_STATUSES } from "../schema/brand-page";

/**
 * The Contentful content model (SPEC §4.1). Pure data, shared by the seed
 * script (which creates the types) and the delivery client (which reads them).
 */
export const CONTENT_TYPE_IDS = {
  approvedClaim: "approvedClaim",
  contentSection: "contentSection",
  brandPage: "brandPage",
} as const;

type ContentTypeDefinition = {
  id: string;
  name: string;
  description: string;
  displayField: string;
  fields: ContentFields[];
};

const text = (id: string, name: string, required: boolean, extra: Partial<ContentFields> = {}) =>
  ({ id, name, type: "Symbol", required, localized: false, validations: [], ...extra }) satisfies ContentFields;

const longText = (id: string, name: string, required: boolean) =>
  ({ id, name, type: "Text", required, localized: false, validations: [] }) satisfies ContentFields;

const entryLinks = (id: string, name: string, linkContentType: string) =>
  ({
    id,
    name,
    type: "Array",
    required: false,
    localized: false,
    validations: [],
    items: { type: "Link", linkType: "Entry", validations: [{ linkContentType: [linkContentType] }] },
  }) satisfies ContentFields;

export const CONTENT_TYPES: ContentTypeDefinition[] = [
  {
    id: CONTENT_TYPE_IDS.approvedClaim,
    name: "Approved claim",
    description: "One MLR-approved claim. Fictional demo data.",
    displayField: "claimId",
    fields: [
      text("claimId", "Claim ID", true, {
        validations: [{ unique: true }, { regexp: { pattern: "^C\\d+$", flags: "" } }],
      }),
      longText("text", "Approved text", true),
      text("source", "Source", true),
      { id: "requiresSafetyInfo", name: "Requires safety info", type: "Boolean", required: true, localized: false, validations: [] },
    ],
  },
  {
    id: CONTENT_TYPE_IDS.contentSection,
    name: "Content section",
    description: "One section of a brand page. Body is plain text.",
    displayField: "heading",
    fields: [
      text("heading", "Heading", true),
      longText("body", "Body", true),
      entryLinks("claimIds", "Claims", CONTENT_TYPE_IDS.approvedClaim),
    ],
  },
  {
    id: CONTENT_TYPE_IDS.brandPage,
    name: "Brand page",
    description: "A public brand page, rendered by Next.js.",
    displayField: "title",
    fields: [
      text("title", "Title", true),
      text("slug", "Slug", true, { validations: [{ unique: true }] }),
      entryLinks("sections", "Sections", CONTENT_TYPE_IDS.contentSection),
      longText("safetyInfo", "Safety information", false),
      text("status", "Status", true, { validations: [{ in: [...PAGE_STATUSES] }] }),
    ],
  },
];
