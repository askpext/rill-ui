import {
  unicode,
  freeze,
  builtins,
  identifier,
  object,
  matches,
  type Registry,
  type Definitions,
  type ComponentDefinition,
  type PropSchema,
} from "./schema.js";
export type {
  ComponentDefinition,
  PropSchema,
  ObjectSchema,
  JSONValue,
} from "./schema.js";
export interface Manifest {
  version: 1;
  components: Record<string, ComponentDefinition>;
}
export interface Library extends Registry {
  toJSON(): Manifest;
}

/** Validates host definitions once; unsupported keywords fail rather than weakening validation. */
export function createLibrary(
  custom: Record<string, ComponentDefinition> = {},
): Library {
  let nodes = 0;
  const plain = (v: unknown): v is Record<string, unknown> =>
    object(v) &&
    (Object.getPrototypeOf(v) === Object.prototype ||
      Object.getPrototypeOf(v) === null);
  function schema(value: unknown, depth = 0): PropSchema {
    if (
      !plain(value) ||
      ++nodes > 512 ||
      depth > 8 ||
      typeof value.type !== "string"
    )
      throw new Error("Invalid or oversized schema");
    const allowed = ["type", "description"];
    const s = value as unknown as PropSchema;
    if (
      s.description !== undefined &&
      (typeof s.description !== "string" ||
        s.description.length > 1024 ||
        !unicode(s.description))
    )
      throw new Error("Invalid description");
    switch (s.type) {
      case "object": {
        allowed.push("properties", "required", "additionalProperties");
        if (
          !plain(s.properties) ||
          (s.additionalProperties !== undefined &&
            s.additionalProperties !== false)
        )
          throw new Error("Objects must be closed");
        for (const [key, prop] of Object.entries(s.properties)) {
          if (!identifier(key)) throw new Error("Invalid property name");
          schema(prop, depth + 1);
        }
        if (
          s.required !== undefined &&
          (!Array.isArray(s.required) ||
            new Set(s.required).size !== s.required.length ||
            s.required.some(
              (k) => typeof k !== "string" || !Object.hasOwn(s.properties, k),
            ))
        )
          throw new Error("Invalid required properties");
        break;
      }
      case "array":
        allowed.push("items");
        schema(s.items, depth + 1);
        break;
      case "number":
      case "integer":
        allowed.push("minimum", "maximum", "enum");
        for (const key of ["minimum", "maximum"] as const)
          if (
            s[key] !== undefined &&
            (typeof s[key] !== "number" ||
              !Number.isFinite(s[key]) ||
              (s.type === "integer" && !Number.isSafeInteger(s[key])))
          )
            throw new Error("Invalid numeric bound");
        if (
          s.minimum !== undefined &&
          s.maximum !== undefined &&
          s.minimum > s.maximum
        )
          throw new Error("Reversed numeric bounds");
        break;
      case "string":
      case "boolean":
      case "null":
        allowed.push("enum");
        break;
      default:
        throw new Error("Unsupported schema type");
    }
    if (Object.keys(value).some((k) => !allowed.includes(k)))
      throw new Error("Unsupported schema keyword");
    if (
      "enum" in s &&
      (s.enum === undefined ||
        !Array.isArray(s.enum) ||
        !s.enum.length ||
        s.enum.length > 256 ||
        new Set<unknown>(s.enum).size !== s.enum.length ||
        s.enum.some(
          (v) =>
            (typeof v === "string" && !unicode(v)) ||
            !matches({ ...s, enum: undefined } as PropSchema, v),
        ))
    )
      throw new Error("Invalid enum");
    return s;
  }
  if (!plain(custom) || Object.keys(custom).length > 128)
    throw new Error("Invalid component library");
  for (const [name, def] of Object.entries(custom)) {
    if (
      !identifier(name) ||
      Object.hasOwn(builtins, name) ||
      !plain(def) ||
      Object.keys(def).some(
        (k) => !["description", "container", "props"].includes(k),
      ) ||
      (def.description !== undefined &&
        (typeof def.description !== "string" ||
          def.description.length > 1024 ||
          !unicode(def.description))) ||
      (def.container !== undefined && typeof def.container !== "boolean") ||
      def.props?.type !== "object"
    )
      throw new Error("Invalid component definition: " + name);
    schema(def.props);
  }
  const encoded = JSON.stringify(custom);
  if (new TextEncoder().encode(encoded).length > 1048576)
    throw new Error("Library exceeds byte budget");
  const manifest: Manifest = { version: 1, components: JSON.parse(encoded) };

  // Normalize object schemas so the emitted JSON Schema explicitly states the closed-object contract.
  function close(s: PropSchema) {
    if (s.type === "object") {
      s.additionalProperties = false;
      Object.values(s.properties).forEach(close);
    } else if (s.type === "array") close(s.items);
  }
  Object.values(manifest.components).forEach((d) => close(d.props));
  if (new TextEncoder().encode(JSON.stringify(manifest)).length > 1048576)
    throw new Error("Library exceeds byte budget");
  freeze(manifest);
  const components = freeze({
    ...structuredClone(builtins),
    ...manifest.components,
  }) as Definitions;
  const library: Library = {
    components,
    toJSON: () => structuredClone(manifest),
  };
  return Object.freeze(library);
}
