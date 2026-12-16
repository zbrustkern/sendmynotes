"use client";
import {validUsZip} from "@/lib/wedding/recipient-review";
import { validateMailingAddress } from "@/lib/mailing-destinations";
import { AddressFields } from "./AddressFields";
import { SaveStatus, useWeddingDraft } from "./useWeddingDraft";
import { blankAddress, type PanelProps, type Project, type Sender } from "./client";

export function useReturnAddress(p: Project, mutate: PanelProps["mutate"], latest?: { current: Project }) {
  const draft = useWeddingDraft<Sender>(
    p.returnAddress || {
      ...blankAddress,
      country: "US",
      firstName: "",
      lastName: "",
    },
    p.revision,
    async (value, revision) => {
      const r = await mutate("saveProject", {
        revision,
        patch: { returnAddress: { ...value, country: "US" } },
      });
      const saved = r.project as Project;
      if (latest) latest.current = saved;
      return saved.revision;
    },
  );
  return {
    ...draft,
    update: (value: Sender) => draft.update({ ...value, country: "US" }),
  };
}

// Match the US sender requirements used by checkout before requesting a quote.
export function returnAddressIssue(a: Sender) {
  if (!a.firstName.trim()) return "Enter the sender’s name as it should appear on the envelope.";
  if ([...a.firstName].length > 80 || [...a.lastName].length > 80) return "Use up to 80 characters in each name field.";
  if (a.country !== "US") return "Add a US return address.";
  if (!validUsZip(a.zip)) return "Enter a five-digit ZIP or ZIP+4.";
  return validateMailingAddress({ ...a, street1: a.address1, street2: a.address2 }).errors[0] || "";
}

export function ReturnAddress({senderDraft, font, showIssue = false}: {
  senderDraft: ReturnType<typeof useReturnAddress>;
  font: string;
  showIssue?: boolean;
}) {
  const returnName = [senderDraft.value.firstName, senderDraft.value.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
  const issue = returnAddressIssue(senderDraft.value);
  const returnReady = !issue;
  const returnPreviewText = [
    returnName,
    senderDraft.value.address1?.trim(),
    senderDraft.value.address2?.trim(),
    [
      senderDraft.value.city?.trim(),
      senderDraft.value.state?.trim(),
      senderDraft.value.zip?.trim(),
    ]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <details id="wed-return-address">
      <summary>
        <span>Your return address</span>
        <span
          className={
            returnReady
              ? "wed-pill wed-pill-ready"
              : "wed-pill wed-pill-warn"
          }
        >
          {returnReady ? `${returnName} ✓` : "Required before checkout"}
        </span>
      </summary>
      <div
        className="wed-return-preview"
        style={{ fontFamily: font }}
        aria-label="Live return address preview"
      >
        {returnPreviewText || "Your return address will appear here."}
      </div>
      <div className="wed-mini-grid">
        <label>
          Names on your envelope
          <input
            placeholder="e.g., Alex Rivera or The Rivera Family"
            value={senderDraft.value.firstName}
            onChange={(e) =>
              senderDraft.update({
                ...senderDraft.value,
                firstName: e.target.value,
              })
            }
          />
        </label>
        <label>
          Last name (optional — skip if included above)
          <input
            value={senderDraft.value.lastName}
            onChange={(e) =>
              senderDraft.update({
                ...senderDraft.value,
                lastName: e.target.value,
              })
            }
          />
        </label>
      </div>
      <AddressFields
        domestic
        value={senderDraft.value}
        onChange={(a) => senderDraft.update({ ...senderDraft.value, ...a })}
      />
      {issue && showIssue && <p className="wed-meta">{issue}</p>}
      <SaveStatus
        draft={senderDraft} savedLabel={returnReady ? undefined : "Incomplete return address"}
        other={
          <p>
            {Object.values(senderDraft.server).filter(Boolean).join(", ")}
          </p>
        }
      />
    </details>
  );
}
