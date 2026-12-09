import type { UserSummary } from "./user.js";

/**
 * Where the viewer stands with another person. Telegram usernames are hidden
 * until contacts are "open": a request between the two was accepted.
 * A declined request still reads "sent" to the one who sent it.
 */
export type ContactStatus = "none" | "sent" | "incoming" | "open" | "declined";

export interface ContactRef {
  status: ContactStatus;
  requestId: string | null;
}

/** One request in the viewer's list (GET /contacts) */
export interface ContactRequest {
  id: string;
  direction: "in" | "out";
  status: ContactStatus;
  message: string;
  vacancy: { id: string; title: string } | null;
  /** The other side; tgUsername is set only when the status is "open" */
  user: UserSummary;
  createdAt: string;
}

export interface CreateContactPayload {
  userId: string;
  vacancyId?: string;
  message?: string;
}

/** Answer to POST /contacts and /contacts/:id/accept */
export interface ContactResult {
  status: ContactStatus;
  requestId: string;
  /** The other side's username once contacts are open */
  tgUsername: string | null;
}

export const CONTACT_MESSAGE_MAX = 500;
