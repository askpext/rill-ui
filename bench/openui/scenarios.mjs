const node = (type, props = {}, children = []) => ({ type, props, children });
const text = (value) => node("text", { text: value });
export const scenarios = [
  {
    name: "small-form",
    tree: node("card", { label: "Contact" }, [
      node("input", { label: "Name", value: "" }),
      node("button", { label: "Send", action: "send" }),
    ]),
  },
  {
    name: "dashboard-100",
    tree: node(
      "stack",
      {},
      Array.from({ length: 100 }, (_, i) => text(`Reading ${i} · こんにちは`)),
    ),
  },
  {
    name: "dashboard-1000",
    tree: node(
      "stack",
      {},
      Array.from({ length: 1000 }, (_, i) => text(`Reading ${i} · こんにちは`)),
    ),
  },
];
const names = {
  stack: "Stack",
  row: "Row",
  card: "Card",
  text: "Text",
  input: "Input",
  button: "Button",
  progress: "Progress",
};
export const propOrder = {
  stack: ["children"],
  row: ["children"],
  card: ["label", "children"],
  text: ["text"],
  input: ["label", "value"],
  button: ["label", "action"],
  progress: ["label", "value"],
};
export function sources(tree) {
  const lines = [];
  let counter = 0;
  function rill(n, parent = null) {
    const id = "n" + counter++;
    lines.push(
      JSON.stringify({
        op: "upsert",
        id,
        type: n.type,
        parent,
        props: n.props,
      }),
    );
    n.children.forEach((c) => rill(c, id));
  }
  function openui(n) {
    return `${names[n.type]}(${propOrder[n.type].map((k) => (k === "children" ? "[\n" + n.children.map(openui).join(",\n") + "\n]" : JSON.stringify(n.props[k] ?? (k === "value" && n.type === "progress" ? 0 : "")))).join(", ")})`;
  }
  rill(tree);
  return {
    rill: lines.join("\n") + "\n",
    openui: "root = " + openui(tree) + "\n",
  };
}
export function canonical(tree) {
  return {
    type: tree.type,
    props: tree.props,
    children: tree.children.map(canonical),
  };
}
export function rillTree(nodes) {
  const root = nodes.find((n) => n.parent === null);
  if (!root) throw new Error("Missing Rill root");
  function visit(n) {
    return {
      type: n.type,
      props: n.props,
      children: nodes.filter((c) => c.parent === n.id).map(visit),
    };
  }
  return visit(root);
}
export function openuiTree(root) {
  if (!root || root.type !== "element")
    throw new Error("Missing OpenUI element");
  const type = Object.keys(names).find((k) => names[k] === root.typeName);
  if (!type) throw new Error("Unknown OpenUI type");
  const { children = [], ...props } = root.props;
  return { type, props, children: children.map(openuiTree) };
}
export function chunks(source, size) {
  const bytes = new TextEncoder().encode(source);
  return Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) =>
    bytes.subarray(i * size, (i + 1) * size),
  );
}
