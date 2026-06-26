import type { QuoteFigures } from "../ports/quote-gateway";

export type LeadStatus =
  | "collecting"
  | "quoting"
  | "quoted"
  | "refused"
  | "invalid_data"
  | "escalated";

export type QuoteRequiredField = "age" | "cep" | "carModel" | "carYear";

type LeadAttrs = {
  id: string;
  status: LeadStatus;
  age?: string;
  cep?: string;
  carModel?: string;
  carYear?: string;
  quotedAt?: Date | null;
  /** Figures from the 200 /quote payload, persisted once quoted (R2.1 source of truth). */
  quoteFigures?: QuoteFigures | null;
  refusedAt?: Date | null;
  refusedReason?: string;
  invalidAt?: Date | null;
  /** Why the /quote service rejected the data (400 detalhe) — feeds the reconfirm turn. */
  invalidReason?: string;
  escalatedToHumanAt?: Date | null;
  escalatedToHumanReason?: string;
};

export class Lead {
  private attrs: LeadAttrs;

  private constructor(attrs: LeadAttrs) {
    this.attrs = attrs;
  }

  static create(input: { id: string } & Partial<LeadAttrs>) {
    return new Lead({ status: "collecting", ...input });
  }

  static reconstitute(attrs: LeadAttrs) {
    return new Lead({ ...attrs });
  }

  toAttrs(): LeadAttrs {
    return { ...this.attrs };
  }

  canReceiveQuote() {
    return !!(
      this.attrs.age &&
      this.attrs.carModel &&
      this.attrs.carYear &&
      this.attrs.cep
    );
  }

  missingFields(): QuoteRequiredField[] {
    const missing: QuoteRequiredField[] = [];
    if (!this.attrs.age) missing.push("age");
    if (!this.attrs.carModel) missing.push("carModel");
    if (!this.attrs.carYear) missing.push("carYear");
    if (!this.attrs.cep) missing.push("cep");
    return missing;
  }

  mergeData(data: {
    age?: string | null;
    cep?: string | null;
    carModel?: string | null;
    carYear?: string | null;
  }) {
    if (data.age && this.isValidAge(data.age)) this.attrs.age = data.age;
    if (data.cep) this.attrs.cep = data.cep;
    if (data.carModel) this.attrs.carModel = data.carModel;
    if (data.carYear && this.isValidYear(data.carYear))
      this.attrs.carYear = data.carYear;
  }

  // value-object candidates
  private isValidAge(v: string) {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 && n < 120;
  }

  private isValidYear(v: string) {
    const n = Number(v);
    return (
      Number.isInteger(n) && n >= 1950 && n <= new Date().getFullYear() + 1
    );
  }

  private ensure(expected: LeadStatus) {
    if (this.attrs.status !== expected) {
      throw new Error(
        `invalid transition: expected ${expected}, got ${this.attrs.status}`,
      );
    }
  }

  startQuoting() {
    // Re-quote after a bounce is legitimate: invalid_data is "collecting, last attempt rejected".
    if (
      this.attrs.status !== "collecting" &&
      this.attrs.status !== "invalid_data"
    ) {
      throw new Error(
        `invalid transition: expected collecting|invalid_data, got ${this.attrs.status}`,
      );
    }
    this.attrs.status = "quoting";
    this.attrs.invalidAt = null;
    this.attrs.invalidReason = undefined;
  }

  receiveQuote(figures: QuoteFigures) {
    this.ensure("quoting");
    this.attrs.status = "quoted";
    this.attrs.quotedAt = new Date();
    this.attrs.quoteFigures = figures;
  }

  refuse(reason: string) {
    this.ensure("quoting");
    this.attrs.status = "refused";
    this.attrs.refusedAt = new Date();
    this.attrs.refusedReason = reason;
  }

  /** /quote rejected the data (400). Becomes a real state carrying the reason — the agent reads it
   * and asks the lead to reconfirm, on its own. */
  markInvalidData(reason: string) {
    this.ensure("quoting");
    this.attrs.status = "invalid_data";
    this.attrs.invalidAt = new Date();
    this.attrs.invalidReason = reason;
  }

  escalateToHuman(reason: string) {
    this.attrs.status = "escalated";
    this.attrs.escalatedToHumanAt = new Date();
    this.attrs.escalatedToHumanReason = reason;
  }

  get status() {
    return this.attrs.status;
  }

  isCollecting() {
    return this.attrs.status === "collecting";
  }

  isQuoted() {
    return this.attrs.status === "quoted";
  }

  isRefused() {
    return this.attrs.status === "refused";
  }

  isInvalidData() {
    return this.attrs.status === "invalid_data";
  }

  isEscalatedToHuman() {
    return this.attrs.status === "escalated";
  }

  get id() {
    return this.attrs.id;
  }

  get age() {
    return this.attrs.age;
  }

  get cep() {
    return this.attrs.cep;
  }

  get carModel() {
    return this.attrs.carModel;
  }

  get carYear() {
    return this.attrs.carYear;
  }

  get figures() {
    return this.attrs.quoteFigures ?? null;
  }

  get refusedReason() {
    return this.attrs.refusedReason;
  }

  get invalidReason() {
    return this.attrs.invalidReason;
  }

  get escalatedReason() {
    return this.attrs.escalatedToHumanReason;
  }
}
