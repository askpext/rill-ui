/** Trusted application renderers. Only their data comes from the stream. */
export const components = {
  Panel() {
    const element = document.createElement("section");
    element.className = "rill-card";
    const heading = document.createElement("h3"),
      content = document.createElement("div");
    content.className = "rill-stack";
    element.append(heading, content);
    return {
      element,
      content,
      update(node) {
        heading.textContent = node.props.label;
      },
    };
  },
  Metric(initial, context) {
    const element = document.createElement("button");
    element.type = "button";
    element.className = "rill-button";
    let current = initial;
    const click = () =>
      context.emit("metric.inspect", { value: current.props.value });
    element.addEventListener("click", click);
    return {
      element,
      update(node) {
        current = node;
        element.textContent = `${node.props.label} · ${node.props.value} / 100 ↗`;
      },
      dispose() {
        element.removeEventListener("click", click);
      },
    };
  },
};
