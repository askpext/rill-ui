import { z } from "zod/v4";
export function makeLibrary(
  { createLibrary, defineComponent },
  renderers = {},
) {
  const schemas = {
    Stack: z.object({ children: z.array(z.any()) }),
    Row: z.object({ children: z.array(z.any()) }),
    Card: z.object({ label: z.string(), children: z.array(z.any()) }),
    Text: z.object({ text: z.string() }),
    Input: z.object({ label: z.string(), value: z.string() }),
    Button: z.object({ label: z.string(), action: z.string() }),
    Progress: z.object({ label: z.string(), value: z.number() }),
  };
  return createLibrary({
    root: undefined,
    components: Object.entries(schemas).map(([name, props]) =>
      defineComponent({
        name,
        props,
        description: name,
        component: renderers[name] ?? (() => null),
      }),
    ),
  });
}
