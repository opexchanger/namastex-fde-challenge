export type LeadStatus =
  | "collecting"
  | "quoting"
  | "quoted"
  | "refused"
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
  refusedAt?: Date | null;
  refusedReason?: string;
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
    this.ensure("collecting");
    this.attrs.status = "quoting";
  }

  receiveQuote() {
    this.ensure("quoting");
    this.attrs.status = "quoted";
    this.attrs.quotedAt = new Date();
    // once we know the quote format we can store it here
  }

  refuse(reason: string) {
    this.ensure("quoting");
    this.attrs.status = "refused";
    this.attrs.refusedAt = new Date();
    this.attrs.refusedReason = reason;
  }

  returnToCollecting() {
    this.ensure("quoting");
    this.attrs.status = "collecting";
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

  isQuoting() {
    return this.attrs.status === "quoting";
  }

  isQuoted() {
    return this.attrs.status === "quoted";
  }

  isRefused() {
    return this.attrs.status === "refused";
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
}
