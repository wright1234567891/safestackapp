import React from "react";
import { Field } from "./HaccpUi";
import { EvidenceSourceFields } from "./HaccpEvidenceSetup";
import {
  HAZARD_TYPES,
  MONITORING_FREQUENCIES,
  SFBB_CATEGORIES,
} from "./sfbbSafeMethods";

export default function HaccpControlForm({ value, onChange, data }) {
  const set = (k, v) => onChange({ ...value, [k]: v });
  const input = (key, label, hint, type = "text") => (
    <Field key={key} label={label} hint={hint}>
      <input
        type={type}
        value={value[key] ?? ""}
        onChange={(e) => set(key, e.target.value)}
      />
    </Field>
  );
  const area = (key, label, hint) => (
    <Field key={key} label={label} hint={hint} wide>
      <textarea
        value={value[key] ?? ""}
        onChange={(e) => set(key, e.target.value)}
      />
    </Field>
  );
  const checks = value.safetyChecks || [];
  const changeCheck = (i, key, v) =>
    set(
      "safetyChecks",
      checks.map((c, n) => (n === i ? { ...c, [key]: v } : c)),
    );
  return (
    <>
      <fieldset>
        <legend>1. What are you controlling?</legend>
        <div className="hc-fields">
          {input("name", "Control name")}
          <Field label="Category">
            <select
              value={value.category}
              onChange={(e) => set("category", e.target.value)}
            >
              {SFBB_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field
            label="Control type"
            hint="Use your hazard analysis to decide which steps are CCPs."
          >
            <select
              value={value.isCCP ? "CCP" : value.controlType}
              onChange={(e) =>
                onChange({
                  ...value,
                  controlType: e.target.value,
                  isCCP: e.target.value === "CCP",
                })
              }
            >
              {["Safe method", "Operational control", "CCP"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          {input("step", "Process step")}
          <Field label="Applies at this venue">
            <select
              value={value.appliesToBusiness ? "yes" : "no"}
              onChange={(e) =>
                set("appliesToBusiness", e.target.value === "yes")
              }
            >
              <option value="yes">Yes</option>
              <option value="no">Not applicable</option>
            </select>
          </Field>
          {!value.appliesToBusiness &&
            area("exclusionReason", "Why is it not applicable?")}
          <Field label="Hazard types" wide>
            <span className="hc-checks">
              {HAZARD_TYPES.map((h) => (
                <label key={h}>
                  <input
                    type="checkbox"
                    checked={value.hazardTypes.includes(h)}
                    onChange={() =>
                      set(
                        "hazardTypes",
                        value.hazardTypes.includes(h)
                          ? value.hazardTypes.filter((x) => x !== h)
                          : [...value.hazardTypes, h],
                      )
                    }
                  />
                  {h}
                </label>
              ))}
            </span>
          </Field>
          {area(
            "hazardAnalysis",
            "Specific hazards and significance",
            "Identify the hazard, where it can arise and why it needs this control.",
          )}
          {value.isCCP &&
            area(
              "ccpRationale",
              "Why is this step a CCP?",
              "Record the determination and the consequence of losing control.",
            )}
        </div>
      </fieldset>
      <fieldset>
        <legend>2. How does your venue do it?</legend>
        <div className="hc-fields">
          {area(
            "businessProcedure",
            "Your site procedure",
            "Describe the actual sequence, food groups, equipment and people involved.",
          )}
          {area("safetyPoint", "Safety point")}
          {area("whyImportant", "Why this matters")}
          {area("checkMethod", "How you check that it works")}
        </div>
      </fieldset>
      <fieldset>
        <legend>3. Limits and monitoring</legend>
        <div className="hc-fields">
          {area(
            "limitText",
            value.isCCP ? "Full critical limit" : "Acceptable limit / standard",
            "Include all conditions, including time and temperature where relevant. A number alone does not verify the full procedure.",
          )}
          {input(
            "limitMin",
            "Numeric minimum (optional)",
            "Numbers only; leave blank when no numeric minimum applies.",
          )}
          {input("limitMax", "Numeric maximum (optional)")}
          {input(
            "limitUnit",
            "Numeric unit",
            "Examples: °C, pH, minutes. Set explicitly to enable comparisons.",
          )}
          {area(
            "limitBasis",
            "Validation / source for the limit",
            "Reference the applicable guidance, validated procedure or study. Do not assume a template suits your process.",
          )}
          {input("monitoringMethod", "What is checked and how?")}
          <Field label="How often?">
            <select
              value={value.monitoringFrequency}
              onChange={(e) => set("monitoringFrequency", e.target.value)}
            >
              {MONITORING_FREQUENCIES.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </Field>
          {input("monitoringResponsible", "Who is responsible?")}
        </div>
      </fieldset>
      <details open={value.isCCP || undefined}>
        <summary>Corrective action, verification and training</summary>
        <div className="hc-fields">
          {area(
            "correctiveAction",
            "Immediate action if control is lost",
            "Include what happens to affected food, who is told and how the result is recorded.",
          )}
          {area("preventionAction", "How recurrence is prevented")}
          {area(
            "verification",
            "Manager verification",
            "Describe what is reviewed, by whom, how often and the evidence retained.",
          )}
          {area("records", "Records retained")}
          {area("trainingRequired", "Training required")}
        </div>
      </details>
      <details>
        <summary>Site safety questions ({checks.length})</summary>
        {checks.map((c, i) => (
          <div className="hc-inset" key={i}>
            <div className="hc-fields">
              <Field label={`Safety point ${i + 1}`} wide>
                <textarea
                  value={c.safetyPoint || ""}
                  onChange={(e) =>
                    changeCheck(i, "safetyPoint", e.target.value)
                  }
                />
              </Field>
              <Field label="Why important?">
                <textarea
                  value={c.whyImportant || ""}
                  onChange={(e) =>
                    changeCheck(i, "whyImportant", e.target.value)
                  }
                />
              </Field>
              <Field label="Site question">
                <textarea
                  value={c.question || ""}
                  onChange={(e) => changeCheck(i, "question", e.target.value)}
                />
              </Field>
              <Field label="Answer format">
                <select
                  value={c.responseType || "YES_NO"}
                  onChange={(e) =>
                    changeCheck(i, "responseType", e.target.value)
                  }
                >
                  <option value="YES_NO">Yes / No / N/A</option>
                  <option value="TEXT">Written answer</option>
                </select>
              </Field>
              <Field label="Site answer">
                {c.responseType === "TEXT" ? (
                  <textarea
                    value={c.answer || ""}
                    onChange={(e) => changeCheck(i, "answer", e.target.value)}
                  />
                ) : (
                  <select
                    value={c.answer || ""}
                    onChange={(e) => changeCheck(i, "answer", e.target.value)}
                  >
                    <option value="">Not answered</option>
                    <option value="YES">Yes</option>
                    <option value="NO">No - action needed</option>
                    <option value="NA">Not applicable</option>
                  </select>
                )}
              </Field>
              <Field label="Evidence, action or reason for N/A" wide>
                <textarea
                  value={c.details || ""}
                  onChange={(e) => changeCheck(i, "details", e.target.value)}
                />
              </Field>
            </div>
            <button
              type="button"
              className="hc-button"
              onClick={() =>
                set(
                  "safetyChecks",
                  checks.filter((_, n) => n !== i),
                )
              }
            >
              Remove question {i + 1}
            </button>
          </div>
        ))}
        <button
          type="button"
          className="hc-button"
          onClick={() =>
            set("safetyChecks", [
              ...checks,
              {
                safetyPoint: "",
                whyImportant: "",
                question: "",
                responseType: "YES_NO",
                answer: "",
                details: "",
              },
            ])
          }
        >
          Add safety question
        </button>
      </details>
      <details>
        <summary>Link equipment, ingredients and recipes</summary>
        <div className="hc-fields">
          {[
            ["equipmentIds", "equipment", "Equipment"],
            ["stockItemIds", "stockItems", "Stock items"],
            ["dishIds", "dishes", "Dishes / recipes"],
          ].map(([key, source, label]) => (
            <Field
              key={key}
              label={label}
              hint="Choose any number of links. Existing missing links are retained until you remove them."
            >
              <span className="hc-checks">
                {[
                  ...(data[source] || []),
                  ...value[key]
                    .filter(
                      (id) => !(data[source] || []).some((x) => x.id === id),
                    )
                    .map((id) => ({ id, name: `Missing item (${id})` })),
                ].map((item) => (
                  <label key={item.id}>
                    <input
                      type="checkbox"
                      checked={value[key].includes(item.id)}
                      onChange={() =>
                        set(
                          key,
                          value[key].includes(item.id)
                            ? value[key].filter((x) => x !== item.id)
                            : [...value[key], item.id],
                        )
                      }
                    />
                    {item.name || item.type || item.id}
                  </label>
                ))}
              </span>
            </Field>
          ))}
        </div>
      </details>
      <details open>
        <summary>Where monitoring is recorded</summary>
        <EvidenceSourceFields value={value} onChange={onChange} data={data} />
      </details>
      <details open>
        <summary>Completion and review</summary>
        <div className="hc-fields">
          {input("completedBy", "Completed by")}
          {input("completedDate", "Completion date", null, "date")}
          {input("reviewDate", "Last review date", null, "date")}
          {input("reviewDueDate", "Next review due", null, "date")}
          {input("version", "Version")}
        </div>
      </details>
    </>
  );
}
