// Topics (sub-items) of each email, shared with the components that show mail items.
import { createContext, useContext } from "react";

export type SubItemView = {
  id: string;
  mailroom_item_id: string;
  position: number;
  topic:
    | "english_test"
    | "bank_statement"
    | "passport"
    | "offer_letter"
    | "visa"
    | "housing"
    | "fees"
    | "other";
  summary: string;
  concern_level: "none" | "low" | "medium" | "high";
  concern_reason: string | null;
  evidence_checked: boolean;
  status: string;
};

export const SUB_ITEM_COLUMNS =
  "id,mailroom_item_id,position,topic,summary,concern_level,concern_reason,evidence_checked,status";

export const SubItemsByMail = createContext<Map<string, SubItemView[]>>(new Map());

export function useSubItems(mailId: string | undefined): SubItemView[] {
  const byMail = useContext(SubItemsByMail);
  return mailId ? (byMail.get(mailId) ?? []) : [];
}

export function groupSubItems(subItems: SubItemView[]): Map<string, SubItemView[]> {
  const byMail = new Map<string, SubItemView[]>();
  for (const subItem of [...subItems].sort((a, b) => a.position - b.position)) {
    byMail.set(subItem.mailroom_item_id, [
      ...(byMail.get(subItem.mailroom_item_id) ?? []),
      subItem,
    ]);
  }
  return byMail;
}
