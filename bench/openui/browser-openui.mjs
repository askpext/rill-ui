import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import {
  Renderer,
  createLibrary,
  defineComponent,
  useRenderNode,
} from "@openuidev/react-lang";
import { makeLibrary } from "./library.mjs";
const h = React.createElement;
function Stack({ props }) {
  const render = useRenderNode();
  return h("div", { className: "rill-stack" }, render(props.children));
}
function Row({ props }) {
  const render = useRenderNode();
  return h("div", { className: "rill-row" }, render(props.children));
}
function Card({ props }) {
  const render = useRenderNode();
  return h(
    "section",
    { className: "rill-card" },
    h("h3", null, props.label),
    h("div", { className: "rill-stack" }, render(props.children)),
  );
}
const Text = ({ props }) => h("p", { className: "rill-text" }, props.text);
const Input = ({ props }) =>
  h(
    "label",
    { className: "rill-input" },
    h("span", null, props.label),
    h("input", { type: "text", defaultValue: props.value }),
  );
const Button = ({ props }) =>
  h("button", { className: "rill-button", type: "button" }, props.label);
const Progress = ({ props }) =>
  h(
    "label",
    { className: "rill-progress" },
    h("span", null, props.label),
    h("progress", { max: 100, value: props.value }),
  );
const library = makeLibrary(
  { createLibrary, defineComponent },
  { Stack, Row, Card, Text, Input, Button, Progress },
);
export function start(host) {
  const root = createRoot(host);
  let source = "",
    errors = [];
  const decoder = new TextDecoder();
  function render(isStreaming) {
    flushSync(() =>
      root.render(
        h(Renderer, {
          response: source,
          library,
          isStreaming,
          onError: (e) => {
            errors = e;
          },
        }),
      ),
    );
  }
  return {
    push(bytes) {
      source += decoder.decode(bytes, { stream: true });
      render(true);
    },
    finish() {
      source += decoder.decode();
      render(false);
      if (errors.length) throw new Error(JSON.stringify(errors));
    },
    dispose() {
      flushSync(() => root.unmount());
    },
  };
}
