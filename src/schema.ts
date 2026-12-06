import definitions from "./builtins.json" with { type: "json" };
export type JSONValue =
  string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue };
interface BaseSchema {
  description?: string;
}
export type PropSchema = BaseSchema &
  (
    | { type: "string"; enum?: readonly string[] }
    | {
        type: "number" | "integer";
        minimum?: number;
        maximum?: number;
        enum?: readonly number[];
      }
    | { type: "boolean"; enum?: readonly boolean[] }
    | { type: "null"; enum?: readonly null[] }
    | { type: "array"; items: PropSchema }
    | ObjectSchema
  );
export interface ObjectSchema extends BaseSchema {
  type: "object";
  properties: Record<string, PropSchema>;
  required?: readonly string[];
  additionalProperties?: false;
}
export interface ComponentDefinition {
  description?: string;
  container?: boolean;
  props: ObjectSchema;
}
export type Definitions = Readonly<Record<string, ComponentDefinition>>;
export interface Registry {
  readonly components: Definitions;
}
export function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    for (const child of Object.values(v)) freeze(child);
    Object.freeze(v);
  }
  return v;
}
export const builtins = freeze(definitions as Definitions);
export const identifier = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(v);
export const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
/** Closed schema subset shared with the Rust engine. No coercion or defaults. */
export function matches(schema: PropSchema, value: unknown): boolean {
  switch (schema.type) {
    case "object":
      return (
        object(value) &&
        (schema.required ?? []).every((k) => Object.hasOwn(value, k)) &&
        Object.entries(value).every(
          ([k, v]) =>
            Object.hasOwn(schema.properties, k) &&
            matches(schema.properties[k], v),
        )
      );
    case "array":
      return (
        Array.isArray(value) && value.every((v) => matches(schema.items, v))
      );
    case "null":
      return value === null;
    default:
      return (
        typeof value === (schema.type === "integer" ? "number" : schema.type) &&
        (typeof value !== "number" ||
          (Number.isFinite(value) &&
            (schema.type !== "integer" || Number.isSafeInteger(value)) &&
            (!("minimum" in schema) || value >= schema.minimum!) &&
            (!("maximum" in schema) || value <= schema.maximum!))) &&
        (!schema.enum || schema.enum.includes(value as never))
      );
  }
}

export function unicode(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}
