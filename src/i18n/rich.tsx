import { Fragment, type ReactNode } from "react";

/**
 * Fills "{name}" marks in a sentence with elements (a bold order number, say), so the
 * sentence's word order can differ between languages. A mark with no value stays as text.
 */
export function fillRich(template: string, values: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{\w+\})/g).map((part, index) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    const known = name !== undefined && Object.prototype.hasOwnProperty.call(values, name);
    return <Fragment key={index}>{known ? values[name] : part}</Fragment>;
  });
}
