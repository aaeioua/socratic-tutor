// What a node is. Those of a frame, and those made without a browser, have classes of their own, so `instanceof` tells nothing.

export function isText(node: Node): node is Text {
  return node.nodeType === 3;
}

export function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

/** The name of an element in small letters, or "" for anything else. */
export function nameOf(node: Node) {
  return isElement(node) ? node.localName.toLowerCase() : "";
}
