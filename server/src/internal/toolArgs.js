import { parseIsoDate } from "../services/transaction.validation.js";

/*
 * Tool arguments come from the LLM, so they're treated as untrusted input:
 * every field is checked, and unknown fields are rejected rather than ignored
 * (gpt-oss-120b was seen inventing a `category` argument for a tool without
 * one). The error goes back to the model, which can correct the call.
 *
 * One spec per tool gives both the checks and the JSON schema the model sees.
 *
 * Field spec: { type, description, required?, default?, values? (enum),
 *               min?, max?, maxLength? }
 * Types: "string", "number", "integer", "boolean", "enum", "date" (YYYY-MM-DD).
 */

export class ToolArgumentError extends Error {
  /** @param {Record<string, string>} fields - argument name -> problem */
  constructor(fields) {
    super("INVALID_ARGUMENTS");
    this.name = "ToolArgumentError";
    this.fields = fields;
  }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const checkField = (value, spec) => {
  switch (spec.type) {
    case "string": {
      if (typeof value !== "string") return { error: "must be text" };
      const trimmed = value.trim();
      if (!trimmed) return { error: "must not be empty" };
      if (spec.maxLength && trimmed.length > spec.maxLength) {
        return { error: `must be at most ${spec.maxLength} characters` };
      }
      return { value: trimmed };
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) return { error: "must be a number" };
      if (spec.type === "integer" && !Number.isInteger(value)) return { error: "must be a whole number" };
      if (spec.min !== undefined && value < spec.min) return { error: `must be at least ${spec.min}` };
      if (spec.max !== undefined && value > spec.max) return { error: `must be at most ${spec.max}` };
      return { value };
    }
    case "boolean":
      return typeof value === "boolean" ? { value } : { error: "must be true or false" };
    case "enum":
      return spec.values.includes(value)
        ? { value }
        : { error: `must be one of: ${spec.values.join(", ")}` };
    case "date":
      return typeof value === "string" && DATE_ONLY.test(value) && parseIsoDate(value)
        ? { value }
        : { error: "must be a real date in YYYY-MM-DD format" };
    default:
      throw new Error(`Unknown argument type ${spec.type}`);
  }
};

/** Checked arguments with defaults applied, or throws ToolArgumentError. */
export const parseToolArgs = (args, params) => {
  if (args === undefined || args === null) args = {};

  if (typeof args !== "object" || Array.isArray(args)) {
    throw new ToolArgumentError({ arguments: "must be an object" });
  }

  const errors = {};
  const result = {};

  for (const key of Object.keys(args)) {
    if (!Object.hasOwn(params, key)) {
      errors[key] = "is not an argument of this tool";
    }
  }

  for (const [name, spec] of Object.entries(params)) {
    const value = args[name];

    if (value === undefined || value === null) {
      if (spec.required) errors[name] = "is required";
      else if (spec.default !== undefined) result[name] = spec.default;
      continue;
    }

    const checked = checkField(value, spec);
    if (checked.error) errors[name] = checked.error;
    else result[name] = checked.value;
  }

  if (Object.keys(errors).length > 0) {
    throw new ToolArgumentError(errors);
  }

  return result;
};

/** JSON schema for the model, from the same spec. */
export const toJsonSchema = (params) => {
  const properties = {};
  const required = [];

  for (const [name, spec] of Object.entries(params)) {
    const property = { description: spec.description };

    switch (spec.type) {
      case "enum":
        property.type = "string";
        property.enum = spec.values;
        break;
      case "date":
        property.type = "string";
        property.format = "date";
        break;
      default:
        property.type = spec.type;
    }

    // gpt-oss sends null for optional arguments it isn't using, and Groq
    // refuses a call that doesn't match the schema, so optional arguments
    // accept null (parseToolArgs treats null as "not given").
    if (!spec.required) {
      property.type = [property.type, "null"];
      if (property.enum) property.enum = [...property.enum, null];
    }

    if (spec.min !== undefined) property.minimum = spec.min;
    if (spec.max !== undefined) property.maximum = spec.max;
    if (spec.maxLength !== undefined) property.maxLength = spec.maxLength;
    if (spec.default !== undefined) property.default = spec.default;

    properties[name] = property;
    if (spec.required) required.push(name);
  }

  return { type: "object", properties, required, additionalProperties: false };
};
